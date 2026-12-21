import { Router } from "express";
import multer from "multer";
import { parse } from "csv-parse/sync";
import { z } from "zod";
import { prisma } from "../db";
import { obtenerIdsCategoriaYDescendientes } from "../lib/categorias";
import { verificarClaveConLimite } from "../lib/clave";
import { sincronizarCatalogoConWeb } from "../lib/syncWeb";
import { calcularProximoPlu } from "../lib/proximoPlu";
import { calcularMargen, calcularMargenReal } from "../lib/margen";
import { parsearTextoCombos } from "../lib/combosTexto";

export const productosRouter = Router();

// El costo "efectivo" para calcular margen: el real manda siempre que
// exista (el costo de referencia ingresado a mano es solo un respaldo
// para cuando todavía no hay ninguna compra real). Corregido a pedido del
// usuario — antes "el real" solo miraba las compras de "Cargar factura"
// (MovimientoInventario), nunca las de "Ingreso a cámara" (LoteCamara), así
// que un producto que solo entra por cámara (la mayoría de la carne
// fresca) se quedaba con un costo viejo o nunca actualizado aunque se le
// acabara de registrar una compra real. Ahora se usa la compra real MÁS
// RECIENTE entre ambas fuentes, comparando su fecha — no "factura siempre
// gana".
function resolverCostoEfectivo(opciones: {
  facturaCosto: number | null;
  facturaFecha: Date | null;
  camaraCostoKg: number | null;
  camaraFecha: Date | null;
  costoReferencia: number | null;
}) {
  const { facturaCosto, facturaFecha, camaraCostoKg, camaraFecha, costoReferencia } = opciones;
  let costoReal: number | null = null;
  if (facturaCosto != null && camaraCostoKg != null) {
    costoReal = camaraFecha && facturaFecha && camaraFecha.getTime() > facturaFecha.getTime() ? camaraCostoKg : facturaCosto;
  } else if (facturaCosto != null) {
    costoReal = facturaCosto;
  } else if (camaraCostoKg != null) {
    costoReal = camaraCostoKg;
  }
  const costoEfectivo = costoReal ?? costoReferencia ?? null;
  const costoEsEstimado = costoReal == null && costoReferencia != null;
  return { costoEfectivo, costoEsEstimado };
}
// Límite de tamaño explícito (antes no había ninguno, sin querer permitía
// subir un archivo de cualquier tamaño a memoria) — 10mb cubre con margen
// un CSV real de todo el catálogo.
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 10 * 1024 * 1024 } });

productosRouter.get("/", async (req, res) => {
  const buscar = typeof req.query.buscar === "string" ? req.query.buscar.trim() : "";
  const categoriaId = req.query.categoriaId ? Number(req.query.categoriaId) : undefined;
  const stockNegativo = req.query.stockNegativo === "true";
  // Opcional: agrega el último costo de compra de cada producto (para la
  // pantalla Productos, que quiere mostrar costo/precio/margen de un
  // vistazo) — no se calcula por defecto para no cargarle esta consulta
  // extra a los otros lugares que reusan este mismo endpoint solo como
  // buscador (Caja, Cámara, Registrar entrada/salida).
  const incluirCosto = req.query.incluirCosto === "true";
  // A pedido del usuario: el PLU es único incluso para productos ya
  // eliminados (soft-delete, activo: false) — si alguien intenta crear un
  // producto nuevo con un PLU que ya usó uno eliminado, el buscador normal
  // (que solo trae activos) no lo mostraba en ningún lado, así que no había
  // forma de encontrar ni reactivar ese producto. `incluirInactivos=true`
  // (checkbox "Mostrar eliminados" en Productos) también trae los inactivos.
  const incluirInactivos = req.query.incluirInactivos === "true";
  // Pestaña "Revisión rápida" en Productos: solo los creados al vuelo desde
  // Caja (ver POST /api/caja/ventas/:id/items/crear-rapido), pendientes de
  // completar.
  const creadoRapido = req.query.creadoRapido === "true";

  let categoriaIds: number[] | undefined;
  if (categoriaId) {
    categoriaIds = await obtenerIdsCategoriaYDescendientes(categoriaId);
  }

  const productos = await prisma.producto.findMany({
    where: {
      ...(incluirInactivos ? {} : { activo: true }),
      ...(creadoRapido ? { creadoRapido: true } : {}),
      ...(categoriaIds ? { categoriaId: { in: categoriaIds } } : {}),
      ...(stockNegativo ? { stockActual: { lt: 0 } } : {}),
      ...(buscar
        ? {
            OR: [
              { plu: { contains: buscar } },
              { descripcion: { contains: buscar } },
              { nombreCorto: { contains: buscar } },
            ],
          }
        : {}),
    },
    include: { categoria: true },
    orderBy: stockNegativo ? { stockActual: "asc" } : { descripcion: "asc" },
  });

  if (!incluirCosto) {
    return res.json(productos);
  }

  const compras = await prisma.movimientoInventario.findMany({
    where: { tipo: "entrada", motivo: "compra", costoUnitario: { not: null } },
    orderBy: { fecha: "desc" },
    select: { productoId: true, costoUnitario: true, fecha: true },
  });
  // Último valor de compra (ítem 7 del pedido del usuario, Control de
  // precios) — a diferencia de costoEfectivo (que puede caer al costo de
  // referencia estimado si no hay ninguna compra), esto es específicamente
  // la última compra REAL con su fecha, o null si nunca hubo una.
  const ultimaCompraPorProducto = new Map<number, { costoUnitario: number; fecha: Date }>();
  for (const c of compras) {
    if (!ultimaCompraPorProducto.has(c.productoId)) {
      ultimaCompraPorProducto.set(c.productoId, { costoUnitario: c.costoUnitario!, fecha: c.fecha });
    }
  }

  // Costo de la última entrada a Cámara (LoteCamara.costoNetoKg) — un costo
  // APARTE del de compras de Inventario (mismo criterio que GET /:id más
  // abajo, ver su comentario). Muchos productos que se venden por mayor
  // salen de Cámara y nunca pasan por "Cargar factura" de Inventario, así
  // que sin esto su "último costo" quedaba vacío aunque se le acabara de
  // registrar una entrada a Cámara con costo conocido.
  const lotesCamara = await prisma.loteCamara.findMany({
    orderBy: { fechaIngreso: "desc" },
    select: { productoId: true, costoNetoKg: true, fechaIngreso: true },
  });
  const ultimoLoteCamaraPorProducto = new Map<number, { costoNetoKg: number; fechaIngreso: Date }>();
  for (const l of lotesCamara) {
    if (!ultimoLoteCamaraPorProducto.has(l.productoId)) {
      ultimoLoteCamaraPorProducto.set(l.productoId, l);
    }
  }

  res.json(
    productos.map((p) => {
      const ultimaCompra = ultimaCompraPorProducto.get(p.id) ?? null;
      const ultimoCosto = ultimaCompra?.costoUnitario ?? null;
      const ultimoLoteCamara = ultimoLoteCamaraPorProducto.get(p.id) ?? null;
      return {
        ...p,
        ultimoCosto,
        ultimoCostoFecha: ultimaCompra?.fecha ?? null,
        ultimoCostoCamaraKg: ultimoLoteCamara?.costoNetoKg ?? null,
        ultimoCostoCamaraFecha: ultimoLoteCamara?.fechaIngreso ?? null,
        ...resolverCostoEfectivo({
          facturaCosto: ultimoCosto,
          facturaFecha: ultimaCompra?.fecha ?? null,
          camaraCostoKg: ultimoLoteCamara?.costoNetoKg ?? null,
          camaraFecha: ultimoLoteCamara?.fechaIngreso ?? null,
          costoReferencia: p.costoReferencia,
        }),
      };
    })
  );
});

// Sugerencia de PLU al crear un producto nuevo — el siguiente número libre
// (mayor PLU puramente numérico + 1, considerando también productos
// inactivos porque el PLU es único a nivel de toda la base de datos, no
// solo entre los activos). Solo una sugerencia: el campo sigue siendo
// editable en el formulario, para productos que necesiten calzar con un
// código específico ya conocido (ej. una lista de precios en papel).
productosRouter.get("/proximo-plu", async (_req, res) => {
  res.json({ plu: await calcularProximoPlu() });
});

// Compartido entre la pantalla "Mejor margen", el reporte de márgenes del
// Asistente (ver calcularReporteMargenes más abajo) y el reporte de
// utilidad aproximada (ver calcularReporteUtilidad en reportes.ts):
// productos activos (de una categoría o de todo el catálogo) con su costo
// efectivo resuelto — último costo real de compra (factura o cámara, el
// más reciente) si existe, o el costo de referencia manual como respaldo
// (ver resolverCostoEfectivo). Productos
// sin ningún costo conocido quedan en `total` pero no en `conCosto`, para
// no calcular un margen (ni una utilidad) inventada.
export async function productosConCostoEfectivo(categoriaId?: number) {
  let categoriaIds: number[] | undefined;
  if (categoriaId) {
    categoriaIds = await obtenerIdsCategoriaYDescendientes(categoriaId);
  }

  const productos = await prisma.producto.findMany({
    where: { activo: true, ...(categoriaIds ? { categoriaId: { in: categoriaIds } } : {}) },
    include: { categoria: true },
  });

  // Última compra de cada producto en una sola consulta (en vez de una por
  // producto): como ya viene ordenada por fecha descendente, la primera
  // aparición de cada productoId es su compra más reciente.
  const compras = await prisma.movimientoInventario.findMany({
    where: { tipo: "entrada", motivo: "compra", costoUnitario: { not: null } },
    orderBy: { fecha: "desc" },
    select: { productoId: true, costoUnitario: true, fecha: true },
  });
  const ultimaCompraPorProducto = new Map<number, { costoUnitario: number; fecha: Date }>();
  for (const c of compras) {
    if (!ultimaCompraPorProducto.has(c.productoId)) {
      ultimaCompraPorProducto.set(c.productoId, { costoUnitario: c.costoUnitario!, fecha: c.fecha });
    }
  }

  // Último lote de Cámara de cada producto — corrección del mismo bug que
  // GET /api/productos?incluirCosto=true (ver resolverCostoEfectivo):
  // muchos productos (la mayoría de la carne fresca, justo lo que esta
  // función alimenta a "Mejor margen") solo entran por cámara y nunca por
  // "Cargar factura" — sin esto quedaban SIN costo conocido y por lo tanto
  // afuera de "conCosto" por completo, aunque se les acabara de registrar
  // una compra real.
  const lotesCamara = await prisma.loteCamara.findMany({
    orderBy: { fechaIngreso: "desc" },
    select: { productoId: true, costoNetoKg: true, fechaIngreso: true },
  });
  const ultimoLoteCamaraPorProducto = new Map<number, { costoNetoKg: number; fechaIngreso: Date }>();
  for (const l of lotesCamara) {
    if (!ultimoLoteCamaraPorProducto.has(l.productoId)) {
      ultimoLoteCamaraPorProducto.set(l.productoId, l);
    }
  }

  const conCosto = productos
    .map((p) => {
      const ultima = ultimaCompraPorProducto.get(p.id);
      const ultimoCosto = ultima?.costoUnitario ?? null;
      const ultimoLoteCamara = ultimoLoteCamaraPorProducto.get(p.id) ?? null;
      return {
        ...p,
        ultimoCosto,
        ultimoCostoFecha: ultima?.fecha ?? null,
        ...resolverCostoEfectivo({
          facturaCosto: ultimoCosto,
          facturaFecha: ultima?.fecha ?? null,
          camaraCostoKg: ultimoLoteCamara?.costoNetoKg ?? null,
          camaraFecha: ultimoLoteCamara?.fechaIngreso ?? null,
          costoReferencia: p.costoReferencia,
        }),
      };
    })
    .filter((p): p is typeof p & { costoEfectivo: number } => p.costoEfectivo != null);

  return { total: productos.length, conCosto };
}

// Para la pantalla "Mejor margen" (filtrar rápido qué productos convienen
// más para armar combos): trae, para cada producto activo con al menos una
// compra registrada, su último costo — el margen (%) en sí se calcula en el
// frontend con calcularMargen() (misma fórmula ya usada en la ficha de
// producto), para no duplicar la cuenta en dos lugares.
productosRouter.get("/margenes", async (req, res) => {
  const categoriaId = req.query.categoriaId ? Number(req.query.categoriaId) : undefined;
  const { total, conCosto } = await productosConCostoEfectivo(categoriaId);
  // Se manda "total" además de la lista — antes se perdía acá, así que la
  // pantalla nunca pudo avisar cuántos productos quedan fuera por no tener
  // ningún costo conocido (ver comentario de MejorMargen.tsx, que ya
  // documentaba esta intención sin que el dato llegara desde el servidor).
  res.json({ total, conCosto });
});

// Para el Asistente (herramienta "reporte_margenes", ver asistenteIA.ts): a
// diferencia de "Mejor margen" (que le deja el cálculo al frontend), acá SÍ
// se calcula el margen en el servidor, porque el Asistente no tiene
// frontend — y se resume a lo que sirve para un análisis de negocio:
// promedios, y los productos que más urgen revisar (margen negativo,
// vendiendo bajo el costo; o margen bajo, con poco colchón). 20% de recargo
// como umbral de "margen bajo" es un valor de referencia razonable para una
// carnicería, no una regla de negocio estricta — solo para priorizar qué
// mostrarle a la persona en el análisis.
const UMBRAL_MARGEN_BAJO = 20;

export async function calcularReporteMargenes(categoriaId?: number) {
  const { total, conCosto } = await productosConCostoEfectivo(categoriaId);

  const filas = conCosto.map((p) => ({
    productoId: p.id,
    plu: p.plu,
    descripcion: p.descripcion,
    categoria: p.categoria.nombre,
    costo: p.costoEfectivo,
    costoEsEstimado: p.costoEsEstimado,
    precio: p.precio,
    recargo: calcularMargen(p.precio, p.costoEfectivo),
    margenReal: calcularMargenReal(p.precio, p.costoEfectivo),
  }));

  const conRecargo = filas.filter(
    (f): f is typeof f & { recargo: number; margenReal: number } => f.recargo != null && f.margenReal != null
  );
  const recargoPromedio = conRecargo.length ? conRecargo.reduce((s, f) => s + f.recargo, 0) / conRecargo.length : null;
  const margenRealPromedio = conRecargo.length
    ? conRecargo.reduce((s, f) => s + f.margenReal, 0) / conRecargo.length
    : null;

  const resumenFila = ({ productoId, plu, descripcion, categoria, costo, precio, recargo }: (typeof conRecargo)[number]) => ({
    productoId,
    plu,
    descripcion,
    categoria,
    costo,
    precio,
    recargo: Number(recargo.toFixed(1)),
  });

  const productosConMargenNegativo = conRecargo
    .filter((f) => f.recargo < 0)
    .sort((a, b) => a.recargo - b.recargo)
    .slice(0, 15)
    .map(resumenFila);

  const productosConMargenBajo = conRecargo
    .filter((f) => f.recargo >= 0 && f.recargo < UMBRAL_MARGEN_BAJO)
    .sort((a, b) => a.recargo - b.recargo)
    .slice(0, 15)
    .map(resumenFila);

  return {
    cantidadProductosActivos: total,
    cantidadConCostoConocido: filas.length,
    cantidadSinCostoConocido: total - filas.length,
    recargoPromedio: recargoPromedio != null ? Number(recargoPromedio.toFixed(1)) : null,
    margenRealPromedio: margenRealPromedio != null ? Number(margenRealPromedio.toFixed(1)) : null,
    productosConMargenNegativo,
    productosConMargenBajo,
  };
}

productosRouter.get("/:id", async (req, res) => {
  const producto = await prisma.producto.findUnique({
    where: { id: Number(req.params.id) },
    include: {
      categoria: true,
      componentesDelCombo: { include: { componenteProducto: { include: { categoria: true } } }, orderBy: { id: "asc" } },
    },
  });
  if (!producto) return res.status(404).json({ error: "Producto no encontrado" });

  // Para mostrar el margen (%) al cambiar el precio, y para el aviso de
  // "precio de compra actual / anterior" al registrar una entrada nueva: las
  // 2 compras más recientes de este producto (no hay un campo "costo" fijo
  // en la ficha — el costo real viene del inventario). Incluye proveedor y
  // N° de factura — a pedido del usuario, para poder ver (y corregir, ver
  // PUT /inventario/movimientos/:id/costo) de un vistazo cuándo y en qué
  // factura se registró ese costo, sin tener que ir a buscarlo en Historial.
  const ultimasCompras = await prisma.movimientoInventario.findMany({
    where: { productoId: producto.id, tipo: "entrada", motivo: "compra", costoUnitario: { not: null } },
    orderBy: { fecha: "desc" },
    take: 2,
    include: { proveedor: true },
  });

  // Igual, pero para el último costo neto/kg registrado en Cámara (lotes),
  // que es un costo aparte del de compras de Inventario — se usa al armar
  // una factura de cámara, para comparar contra la compra anterior de ese
  // mismo producto en cámara específicamente. También con proveedor/N° de
  // factura — se corrige desde PUT /camara/lotes/:id, con el lote completo.
  const ultimoLoteCamara = await prisma.loteCamara.findFirst({
    where: { productoId: producto.id },
    orderBy: { fechaIngreso: "desc" },
    include: { proveedor: true },
  });

  const ultimoCosto = ultimasCompras[0]?.costoUnitario ?? null;

  res.json({
    ...producto,
    ultimoCosto,
    ultimoCostoFecha: ultimasCompras[0]?.fecha ?? null,
    ultimoCostoMovimientoId: ultimasCompras[0]?.id ?? null,
    ultimoCostoNumeroFactura: ultimasCompras[0]?.numeroFactura ?? null,
    ultimoCostoProveedor: ultimasCompras[0]?.proveedor?.nombre ?? null,
    penultimoCosto: ultimasCompras[1]?.costoUnitario ?? null,
    penultimoCostoFecha: ultimasCompras[1]?.fecha ?? null,
    ultimoCostoCamaraKg: ultimoLoteCamara?.costoNetoKg ?? null,
    ultimoCostoCamaraFecha: ultimoLoteCamara?.fechaIngreso ?? null,
    ultimoCostoCamaraLoteId: ultimoLoteCamara?.id ?? null,
    ultimoCostoCamaraNumeroFactura: ultimoLoteCamara?.numeroFactura ?? null,
    ultimoCostoCamaraProveedor: ultimoLoteCamara?.proveedor?.nombre ?? null,
    ...resolverCostoEfectivo({
      facturaCosto: ultimoCosto,
      facturaFecha: ultimasCompras[0]?.fecha ?? null,
      camaraCostoKg: ultimoLoteCamara?.costoNetoKg ?? null,
      camaraFecha: ultimoLoteCamara?.fechaIngreso ?? null,
      costoReferencia: producto.costoReferencia,
    }),
  });
});

const flagBalanzaEnum = z.enum(["NORMAL", "PESABLE", "IMPORTE"]);

const productoBaseSchema = z.object({
  plu: z.string().trim().min(1, "El PLU no puede estar vacío"),
  descripcion: z.string().trim().min(1, "La descripción no puede estar vacía"),
  nombreCorto: z.string().trim().optional().nullable(),
  marca: z.string().trim().optional().nullable(),
  categoriaId: z.number().int().positive("Falta la categoría"),
  precio: z.number().positive("El precio debe ser mayor a 0"),
  flagBalanza: flagBalanzaEnum,
  codigoBarras: z.string().trim().optional().nullable(),
  contenido: z.string().trim().optional().nullable(),
  capacidadPorCaja: z.string().trim().optional().nullable(),
  envase: z.string().trim().optional().nullable(),
  impuestoAdicional: z.number().min(0).optional().nullable(),
  duracion: z.string().trim().optional().nullable(),
  codigoProveedor: z.string().trim().optional().nullable(),
  umbralStockBajo: z.number().min(0).optional().nullable(),
  precioMayor: z.number().positive().optional().nullable(),
  aplicaIvaCarne: z.boolean().optional(),
  costoReferencia: z.number().positive().optional().nullable(),
  // Familia para el selector de corte en la web (ej. "Vacuno", "Cerdo") —
  // null si el producto no debe mostrar selector de corte.
  familiaCorte: z.string().trim().optional().nullable(),
  // Texto corto para la tarjeta de producto en la web (opcional).
  descripcionCorta: z.string().trim().optional().nullable(),
  // Promoción por volumen en la web — los tres van juntos: si se llena uno
  // hay que llenar los tres (se valida en el frontend, ver ProductoForm).
  promoPrecioUnitario: z.number().positive().optional().nullable(),
  promoGramosMinimos: z.number().int().positive().optional().nullable(),
  promoEtiqueta: z.string().trim().optional().nullable(),
  // Peso promedio de un trozo/presa (g) — solo tiene sentido para pesables
  // (ver comentario en schema.prisma). No se valida contra flagBalanza acá:
  // si se deja en un producto Normal simplemente no se usa en la web.
  pesoPromedioTrozoGramos: z.number().int().positive().optional().nullable(),
  // Opciones de preparación por unidad, separadas por coma (ej.
  // "Entero,Trozado,Para la parrilla") — solo tiene sentido para
  // flagBalanza NORMAL, no se valida contra eso acá por el mismo motivo
  // que pesoPromedioTrozoGramos arriba.
  opcionesUnidad: z.string().trim().optional().nullable(),
  esCombo: z.boolean().optional(),
});

function validarCodigoBarrasVsFlag(data: {
  flagBalanza: string;
  codigoBarras?: string | null;
}): string | null {
  if (data.flagBalanza !== "NORMAL" && data.codigoBarras) {
    return "El código de barras (EAN) solo aplica a productos con Flag Balanza = Normal; los productos pesables/importe usan el código que imprime la balanza";
  }
  return null;
}

function validarCombo(data: { flagBalanza: string; esCombo?: boolean }): string | null {
  if (data.esCombo && data.flagBalanza !== "NORMAL") {
    return "Un combo siempre se cotiza como unidad — Flag Balanza debe ser Normal";
  }
  return null;
}

productosRouter.post("/", async (req, res) => {
  const parsed = productoBaseSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const data = parsed.data;

  const errorFlag = validarCodigoBarrasVsFlag(data);
  if (errorFlag) return res.status(400).json({ error: errorFlag });
  const errorCombo = validarCombo(data);
  if (errorCombo) return res.status(400).json({ error: errorCombo });

  const categoria = await prisma.categoria.findUnique({ where: { id: data.categoriaId } });
  if (!categoria) return res.status(400).json({ error: "La categoría indicada no existe" });

  const pluExistente = await prisma.producto.findUnique({ where: { plu: data.plu } });
  if (pluExistente) {
    return res.status(409).json({
      error: pluExistente.activo
        ? "Ya existe un producto con ese PLU"
        : `Ese PLU ya lo usó "${pluExistente.descripcion}", un producto eliminado — actívalo "Mostrar eliminados" en Productos para reactivarlo en vez de crear uno nuevo`,
    });
  }

  if (data.codigoBarras) {
    const eanExistente = await prisma.producto.findUnique({ where: { codigoBarras: data.codigoBarras } });
    if (eanExistente) return res.status(409).json({ error: "Ya existe un producto con ese código de barras" });
  }

  // La descripción corta es siempre manual (también para un combo, ver
  // "Descripción manual en combos" — el botón "Generar automática" la
  // rellena como punto de partida, pero no se fuerza acá).
  const producto = await prisma.producto.create({
    data: { ...data, codigoBarras: data.codigoBarras || null },
    include: { categoria: true },
  });
  void sincronizarCatalogoConWeb();
  res.status(201).json(producto);
});

// El precio NO se edita por esta vía a propósito: todo cambio de precio debe
// pasar por /:id/precio para quedar registrado en el historial.
const productoUpdateSchema = productoBaseSchema.omit({ precio: true });

productosRouter.put("/:id", async (req, res) => {
  const id = Number(req.params.id);
  const existente = await prisma.producto.findUnique({ where: { id } });
  if (!existente) return res.status(404).json({ error: "Producto no encontrado" });

  const parsed = productoUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const data = parsed.data;

  const errorFlag = validarCodigoBarrasVsFlag(data);
  if (errorFlag) return res.status(400).json({ error: errorFlag });
  const errorCombo = validarCombo(data);
  if (errorCombo) return res.status(400).json({ error: errorCombo });

  const categoria = await prisma.categoria.findUnique({ where: { id: data.categoriaId } });
  if (!categoria) return res.status(400).json({ error: "La categoría indicada no existe" });

  if (data.plu !== existente.plu) {
    const pluExistente = await prisma.producto.findUnique({ where: { plu: data.plu } });
    if (pluExistente) return res.status(409).json({ error: "Ya existe un producto con ese PLU" });
  }
  if (data.codigoBarras && data.codigoBarras !== existente.codigoBarras) {
    const eanExistente = await prisma.producto.findUnique({ where: { codigoBarras: data.codigoBarras } });
    if (eanExistente) return res.status(409).json({ error: "Ya existe un producto con ese código de barras" });
  }

  const producto = await prisma.producto.update({
    where: { id },
    data: {
      ...data,
      codigoBarras: data.codigoBarras || null,
      // Cualquier edición y guardado desde el formulario normal cuenta como
      // "revisado" — saca al producto de la pestaña "Revisión rápida" de
      // Productos sin necesidad de un botón aparte.
      creadoRapido: false,
    },
    include: { categoria: true },
  });
  void sincronizarCatalogoConWeb();
  res.json(producto);
});

productosRouter.delete("/:id", async (req, res) => {
  const id = Number(req.params.id);
  const existente = await prisma.producto.findUnique({ where: { id } });
  if (!existente) return res.status(404).json({ error: "Producto no encontrado" });

  await prisma.producto.update({ where: { id }, data: { activo: false } });
  void sincronizarCatalogoConWeb();
  res.status(204).send();
});

// Vuelve a activar un producto eliminado — para cuando alguien quiere
// reusar su PLU en vez de crear uno nuevo (ver el mensaje de error en
// POST /, que apunta acá).
productosRouter.post("/:id/reactivar", async (req, res) => {
  const id = Number(req.params.id);
  const existente = await prisma.producto.findUnique({ where: { id } });
  if (!existente) return res.status(404).json({ error: "Producto no encontrado" });
  if (existente.activo) return res.status(400).json({ error: "Este producto ya está activo" });

  const producto = await prisma.producto.update({
    where: { id },
    data: { activo: true },
    include: { categoria: true },
  });
  void sincronizarCatalogoConWeb();
  res.json(producto);
});

// Toggle rápido de visibilidad en la web (pantalla "Productos" — casillas
// "Oculto", "Destacado", "Pocas unidades" + selector de disponibilidad).
// Separado del PUT normal a propósito, para no obligar a mandar todos los
// demás campos del producto solo para tildar una casilla.
const webVisibilidadSchema = z.object({
  visibleEnWeb: z.boolean().optional(),
  disponibilidadWeb: z.enum(["disponible", "agotado", "proximamente"]).optional(),
  featured: z.boolean().optional(),
  lowStock: z.boolean().optional(),
});

productosRouter.put("/:id/web", async (req, res) => {
  const id = Number(req.params.id);
  const existente = await prisma.producto.findUnique({ where: { id } });
  if (!existente) return res.status(404).json({ error: "Producto no encontrado" });

  const parsed = webVisibilidadSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const producto = await prisma.producto.update({
    where: { id },
    data: parsed.data,
    include: { categoria: true },
  });
  void sincronizarCatalogoConWeb();
  res.json(producto);
});

// --- Combos: qué productos reales trae adentro un producto "combo" ---
//
// La descripción corta (lo que ve el cliente en la web bajo el nombre) es un
// campo manual como en cualquier producto — útil para combos de piezas
// enteras (ej. "pollo entero"), donde el peso varía y no tiene sentido una
// lista de cantidades fijas. "Generar automática" (endpoint de abajo) sigue
// ofreciendo armarla sola a partir de los componentes como punto de partida,
// pero ya no se fuerza en cada cambio de receta.
function formatoCantidadComponente(cantidad: number, flagBalanza: string): string {
  return flagBalanza === "NORMAL" ? `${cantidad} un.` : `${cantidad} kg`;
}

async function regenerarDescripcionCombo(comboProductoId: number): Promise<void> {
  const componentes = await prisma.comboComponente.findMany({
    where: { comboProductoId },
    include: { componenteProducto: true },
    orderBy: { id: "asc" },
  });
  const descripcionCorta =
    componentes.length === 0
      ? null
      : "Incluye: " +
        componentes
          .map((c) => `${formatoCantidadComponente(c.cantidad, c.componenteProducto.flagBalanza)} ${c.componenteProducto.descripcion}`)
          .join(", ");
  await prisma.producto.update({ where: { id: comboProductoId }, data: { descripcionCorta } });
}

const agregarComponenteSchema = z.object({
  componenteProductoId: z.number().int().positive(),
  cantidad: z.number().positive("La cantidad debe ser mayor a 0"),
});

productosRouter.post("/:id/combo-componentes", async (req, res) => {
  const id = Number(req.params.id);
  const parsed = agregarComponenteSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { componenteProductoId, cantidad } = parsed.data;

  const combo = await prisma.producto.findUnique({ where: { id } });
  if (!combo) return res.status(404).json({ error: "Producto no encontrado" });
  if (!combo.esCombo) return res.status(400).json({ error: "Este producto no está marcado como combo" });

  if (componenteProductoId === id) {
    return res.status(400).json({ error: "Un combo no puede incluirse a sí mismo como componente" });
  }
  const componente = await prisma.producto.findUnique({ where: { id: componenteProductoId } });
  if (!componente) return res.status(404).json({ error: "El producto componente no existe" });
  if (componente.esCombo) {
    return res.status(400).json({ error: "Un combo no puede llevar otro combo como componente" });
  }

  await prisma.comboComponente.create({ data: { comboProductoId: id, componenteProductoId, cantidad } });
  void sincronizarCatalogoConWeb();

  const actualizado = await prisma.producto.findUnique({
    where: { id },
    include: { categoria: true, componentesDelCombo: { include: { componenteProducto: { include: { categoria: true } } }, orderBy: { id: "asc" } } },
  });
  res.status(201).json(actualizado);
});

productosRouter.delete("/:id/combo-componentes/:componenteId", async (req, res) => {
  const id = Number(req.params.id);
  const componenteId = Number(req.params.componenteId);

  const fila = await prisma.comboComponente.findUnique({ where: { id: componenteId } });
  if (!fila || fila.comboProductoId !== id) return res.status(404).json({ error: "Componente no encontrado" });

  await prisma.comboComponente.delete({ where: { id: componenteId } });
  void sincronizarCatalogoConWeb();

  const actualizado = await prisma.producto.findUnique({
    where: { id },
    include: { categoria: true, componentesDelCombo: { include: { componenteProducto: { include: { categoria: true } } }, orderBy: { id: "asc" } } },
  });
  res.json(actualizado);
});

// Botón "Generar automática" en la ficha del combo: arma la descripción a
// partir de los componentes como punto de partida (igual que antes se hacía
// solo, en cada cambio de receta) — ahora es una acción explícita, para no
// pisar una descripción escrita a mano (ej. "Pollo entero, peso variable").
productosRouter.post("/:id/generar-descripcion-combo", async (req, res) => {
  const id = Number(req.params.id);
  const combo = await prisma.producto.findUnique({ where: { id } });
  if (!combo) return res.status(404).json({ error: "Producto no encontrado" });
  if (!combo.esCombo) return res.status(400).json({ error: "Este producto no está marcado como combo" });

  await regenerarDescripcionCombo(id);
  void sincronizarCatalogoConWeb();

  const actualizado = await prisma.producto.findUnique({ where: { id }, include: { categoria: true } });
  res.json(actualizado);
});

// Cambio rápido del precio de venta al por mayor — a diferencia de "precio"
// (venta normal), este campo no pasa por el historial de cambios: es solo
// un valor de referencia editable directo, pensado para ajustarlo al vuelo
// mientras se carga una factura de cámara.
const precioMayorSchema = z.object({ precioMayor: z.number().positive("El precio debe ser mayor a 0") });

productosRouter.put("/:id/precio-mayor", async (req, res) => {
  const id = Number(req.params.id);
  const parsed = precioMayorSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const existente = await prisma.producto.findUnique({ where: { id } });
  if (!existente) return res.status(404).json({ error: "Producto no encontrado" });

  const producto = await prisma.producto.update({
    where: { id },
    data: { precioMayor: parsed.data.precioMayor },
    include: { categoria: true },
  });
  res.json(producto);
});

// Cambio rápido de flag balanza desde Punto de venta (mesón) — a pedido del
// usuario, para no tener que ir hasta la ficha del producto en Productos
// cada vez que hace falta ajustar si algo se vende pesable/normal/importe.
// Como afecta cómo se calcula el precio de ahí en adelante, pide clave de
// supervisor igual que el cambio de precio individual desde Caja (ver
// POST /api/precios/individual) — a diferencia de ese endpoint acá la clave
// es siempre obligatoria, no hay otro llamador que edite este campo sin ella
// (el formulario de Productos usa el PUT normal, sin clave).
const cambioFlagBalanzaSchema = z.object({
  flagBalanza: flagBalanzaEnum,
  usuarioId: z.number().int().positive(),
  clave: z.string().min(1, "Falta la clave de supervisor"),
  motivoAutorizacion: z.string().trim().optional(),
});

productosRouter.put("/:id/flag-balanza", async (req, res) => {
  const id = Number(req.params.id);
  const parsed = cambioFlagBalanzaSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { flagBalanza, usuarioId, clave } = parsed.data;

  const usuario = await prisma.usuario.findUnique({ where: { id: usuarioId } });
  if (!usuario || !usuario.activo) return res.status(400).json({ error: "Usuario inválido" });

  const existente = await prisma.producto.findUnique({ where: { id } });
  if (!existente) return res.status(404).json({ error: "Producto no encontrado" });

  const errorCombo = validarCombo({ flagBalanza, esCombo: existente.esCombo });
  if (errorCombo) return res.status(400).json({ error: errorCombo });

  const claveSupervisor = await prisma.claveSupervisor.findFirst();
  if (!claveSupervisor) {
    return res.status(403).json({ error: "Clave de supervisor incorrecta" });
  }
  const resultadoClave = verificarClaveConLimite(req.ip ?? "desconocido", clave, claveSupervisor.hashClave);
  if (resultadoClave.bloqueado) {
    return res.status(429).json({
      error: `Demasiados intentos fallidos — espera ${resultadoClave.segundosRestantes} segundos e intenta de nuevo`,
    });
  }
  if (!resultadoClave.valida) {
    return res.status(403).json({ error: "Clave de supervisor incorrecta" });
  }

  // El código de barras (EAN) solo tiene sentido en productos Normal (ver
  // validarCodigoBarrasVsFlag) — si se cambia a Pesable/Importe y el
  // producto tenía uno cargado, se limpia solo en vez de dejarlo inválido.
  const producto = await prisma.producto.update({
    where: { id },
    data: {
      flagBalanza,
      codigoBarras: flagBalanza !== "NORMAL" ? null : existente.codigoBarras,
    },
    include: { categoria: true },
  });
  void sincronizarCatalogoConWeb();
  res.json(producto);
});

// --- Categorizar varios productos a la vez (ej. ordenar los que quedaron
// "Sin categorizar") — solo cambia la categoría, no toca ningún otro campo.

const categorizarMasivoSchema = z.object({
  productoIds: z.array(z.number().int().positive()).min(1, "Elige al menos un producto"),
  categoriaId: z.number().int().positive(),
});

productosRouter.post("/categorizar-masivo", async (req, res) => {
  const parsed = categorizarMasivoSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { productoIds, categoriaId } = parsed.data;

  const categoria = await prisma.categoria.findUnique({ where: { id: categoriaId } });
  if (!categoria) return res.status(400).json({ error: "La categoría indicada no existe" });

  const resultado = await prisma.producto.updateMany({
    where: { id: { in: productoIds } },
    data: { categoriaId },
  });
  void sincronizarCatalogoConWeb();
  res.json({ actualizados: resultado.count });
});

// --- Eliminar varios productos a la vez (ej. limpiar productos basura de
// una importación) — mismo borrado lógico (activo: false) que el DELETE de
// un solo producto, no borra filas de la base de datos.

const eliminarMasivoSchema = z.object({
  productoIds: z.array(z.number().int().positive()).min(1, "Elige al menos un producto"),
});

productosRouter.post("/eliminar-masivo", async (req, res) => {
  const parsed = eliminarMasivoSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const resultado = await prisma.producto.updateMany({
    where: { id: { in: parsed.data.productoIds } },
    data: { activo: false },
  });
  void sincronizarCatalogoConWeb();
  res.json({ eliminados: resultado.count });
});

// --- Importar catálogo desde CSV (crear productos nuevos, no cambia precios
// de productos existentes) — columnas: plu,descripcion,precio,flag_balanza,
// categoria_codigo (categoria_codigo es opcional: si se deja vacío, el
// producto queda en la categoría "Sin categorizar" para ordenar después). ---

const CODIGO_CATEGORIA_SIN_CATEGORIZAR = "00";

interface FilaImportacion {
  fila: number;
  plu: string;
  descripcion: string;
  precio: number | null;
  flagBalanza: string | null;
  categoriaCodigo: string | null;
  yaExiste: boolean;
  error: string | null;
}

async function procesarCsvImportacion(buffer: Buffer): Promise<FilaImportacion[]> {
  let registros: Record<string, string>[];
  try {
    registros = parse(buffer, { columns: true, skip_empty_lines: true, trim: true });
  } catch {
    throw new Error(
      "No se pudo leer el archivo. Debe ser un CSV con columnas: plu,descripcion,precio,flag_balanza,categoria_codigo"
    );
  }

  const resultado: FilaImportacion[] = [];
  for (let i = 0; i < registros.length; i++) {
    const fila = i + 2;
    const plu = (registros[i].plu ?? "").trim();
    const descripcion = (registros[i].descripcion ?? "").trim();
    const precioTexto = (registros[i].precio ?? "").trim();
    const flagBalanza = (registros[i].flag_balanza ?? "").trim().toUpperCase();
    const categoriaCodigo = (registros[i].categoria_codigo ?? "").trim() || null;

    const base = { fila, plu, descripcion, categoriaCodigo, yaExiste: false };

    if (!plu) {
      resultado.push({ ...base, precio: null, flagBalanza: null, error: "Falta el PLU" });
      continue;
    }
    if (!descripcion) {
      resultado.push({ ...base, precio: null, flagBalanza: null, error: "Falta la descripción" });
      continue;
    }
    const precio = Number(precioTexto);
    if (!precioTexto || Number.isNaN(precio) || precio <= 0) {
      resultado.push({ ...base, precio: null, flagBalanza: null, error: "precio inválido" });
      continue;
    }
    if (!flagBalanzaEnum.safeParse(flagBalanza).success) {
      resultado.push({ ...base, precio, flagBalanza: null, error: "flag_balanza debe ser NORMAL, PESABLE o IMPORTE" });
      continue;
    }

    const existente = await prisma.producto.findUnique({ where: { plu } });
    if (existente) {
      resultado.push({ ...base, precio, flagBalanza, yaExiste: true, error: "Ya existe un producto con ese PLU — se omite" });
      continue;
    }

    resultado.push({ ...base, precio, flagBalanza, error: null });
  }
  return resultado;
}

productosRouter.post("/importar-csv", upload.single("archivo"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Falta el archivo CSV" });
  const confirmar = req.body.confirmar === "true";

  let filas: FilaImportacion[];
  try {
    filas = await procesarCsvImportacion(req.file.buffer);
  } catch (err) {
    return res.status(400).json({ error: (err as Error).message });
  }

  if (!confirmar) {
    return res.json({ previsualizacion: true, filas });
  }

  const filasValidas = filas.filter((f) => !f.error && f.precio && f.flagBalanza);

  const codigosCategoria = new Set(
    filasValidas.map((f) => f.categoriaCodigo ?? CODIGO_CATEGORIA_SIN_CATEGORIZAR)
  );
  const categoriaIdPorCodigo = new Map<string, number>();
  for (const codigo of codigosCategoria) {
    let categoria = await prisma.categoria.findUnique({ where: { codigo } });
    if (!categoria && codigo === CODIGO_CATEGORIA_SIN_CATEGORIZAR) {
      categoria = await prisma.categoria.create({
        data: { codigo: CODIGO_CATEGORIA_SIN_CATEGORIZAR, nombre: "Sin categorizar", nivel: 1 },
      });
    }
    if (!categoria) {
      return res.status(400).json({ error: `No existe la categoría con código "${codigo}"` });
    }
    categoriaIdPorCodigo.set(codigo, categoria.id);
  }

  const creados = await prisma.$transaction(
    filasValidas.map((f) =>
      prisma.producto.create({
        data: {
          plu: f.plu,
          descripcion: f.descripcion,
          precio: f.precio!,
          flagBalanza: f.flagBalanza!,
          categoriaId: categoriaIdPorCodigo.get(f.categoriaCodigo ?? CODIGO_CATEGORIA_SIN_CATEGORIZAR)!,
        },
      })
    )
  );

  void sincronizarCatalogoConWeb();
  res.json({ previsualizacion: false, filas, creados: creados.length });
});

// --- Importar costos por CSV (plu,costo) — a diferencia del importador de
// arriba, este actualiza productos que YA existen (no crea ninguno) — a
// pedido del usuario, para poder cargar de una vez los costos del sistema
// anterior en productos de los que todavía no se tiene la factura real. ---

interface FilaImportacionCosto {
  fila: number;
  plu: string;
  costo: number | null;
  productoId: number | null;
  descripcion: string | null;
  error: string | null;
}

async function procesarCsvImportacionCostos(buffer: Buffer): Promise<FilaImportacionCosto[]> {
  let registros: Record<string, string>[];
  try {
    registros = parse(buffer, { columns: true, skip_empty_lines: true, trim: true });
  } catch {
    throw new Error("No se pudo leer el archivo. Debe ser un CSV con columnas: plu,costo");
  }

  const resultado: FilaImportacionCosto[] = [];
  for (let i = 0; i < registros.length; i++) {
    const fila = i + 2;
    const plu = (registros[i].plu ?? "").trim();
    const costoTexto = (registros[i].costo ?? "").trim();

    if (!plu) {
      resultado.push({ fila, plu, costo: null, productoId: null, descripcion: null, error: "Falta el PLU" });
      continue;
    }
    const costo = Number(costoTexto);
    if (!costoTexto || Number.isNaN(costo) || costo <= 0) {
      resultado.push({ fila, plu, costo: null, productoId: null, descripcion: null, error: "costo inválido" });
      continue;
    }

    const producto = await prisma.producto.findUnique({ where: { plu } });
    if (!producto) {
      resultado.push({ fila, plu, costo, productoId: null, descripcion: null, error: "No existe ningún producto con ese PLU" });
      continue;
    }

    resultado.push({ fila, plu, costo, productoId: producto.id, descripcion: producto.descripcion, error: null });
  }
  return resultado;
}

productosRouter.post("/importar-costos-csv", upload.single("archivo"), async (req, res) => {
  if (!req.file) return res.status(400).json({ error: "Falta el archivo CSV" });
  const confirmar = req.body.confirmar === "true";

  let filas: FilaImportacionCosto[];
  try {
    filas = await procesarCsvImportacionCostos(req.file.buffer);
  } catch (err) {
    return res.status(400).json({ error: (err as Error).message });
  }

  if (!confirmar) {
    return res.json({ previsualizacion: true, filas });
  }

  const filasValidas = filas.filter((f) => !f.error && f.productoId != null && f.costo != null);

  await prisma.$transaction(
    filasValidas.map((f) =>
      prisma.producto.update({ where: { id: f.productoId! }, data: { costoReferencia: f.costo! } })
    )
  );

  res.json({ previsualizacion: false, filas, actualizados: filasValidas.length });
});

// --- Combos: carga rápida pegando texto (ver server/lib/combosTexto.ts) ---
//
// A pedido del usuario, para crear varios combos de una vez en vez de
// repetir el formulario de ProductoForm uno por uno. Mismo patrón
// "previsualizar → confirmar" ya usado en el resto del sistema (CSV de
// productos, CSV de costos, importador de cámara): nunca adivina un
// producto que no calce exacto con el catálogo.
const CODIGO_CATEGORIA_COMBOS = "90";

productosRouter.post("/combos/importar-texto", async (req, res) => {
  const parsed = z.object({ texto: z.string(), confirmar: z.boolean().optional() }).safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { texto, confirmar } = parsed.data;

  const lineas = await parsearTextoCombos(texto);

  if (!confirmar) {
    return res.json({ previsualizacion: true, lineas });
  }

  const lineasValidas = lineas.filter((l) => !l.error && l.nombre && l.precio != null);
  if (lineasValidas.length === 0) {
    return res.json({ previsualizacion: false, lineas, creados: 0 });
  }

  let categoria = await prisma.categoria.findUnique({ where: { codigo: CODIGO_CATEGORIA_COMBOS } });
  if (!categoria) {
    categoria = await prisma.categoria.create({ data: { codigo: CODIGO_CATEGORIA_COMBOS, nombre: "Combos", nivel: 1 } });
  }

  // calcularProximoPlu mira la base de datos, así que para varios combos
  // del mismo lote se incrementa localmente a partir de ahí — si no, los
  // combos 2, 3, etc. del mismo pegado de texto chocarían con el mismo PLU
  // (ninguno todavía insertado cuando se calcula para el primero).
  let proximoPluNumerico = Number(await calcularProximoPlu());

  let creados = 0;
  for (const linea of lineasValidas) {
    const plu = String(proximoPluNumerico);
    const combo = await prisma.producto.create({
      data: {
        plu,
        descripcion: linea.nombre!,
        categoriaId: categoria.id,
        precio: linea.precio!,
        flagBalanza: "NORMAL",
        esCombo: true,
        stockActual: 0,
      },
    });
    for (const item of linea.items) {
      await prisma.comboComponente.create({
        data: { comboProductoId: combo.id, componenteProductoId: item.productoId!, cantidad: item.cantidad },
      });
    }
    await regenerarDescripcionCombo(combo.id);
    proximoPluNumerico += 1;
    creados += 1;
  }

  void sincronizarCatalogoConWeb();
  res.json({ previsualizacion: false, lineas, creados });
});
