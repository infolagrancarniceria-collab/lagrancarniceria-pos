import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { obtenerCategoriaRaiz, obtenerIdsCategoriaYDescendientes } from "../lib/categorias";
import { verificarClaveConLimite } from "../lib/clave";
import { parsearFechaSoloDia } from "./reportes";

export const inventarioRouter = Router();

async function validarUsuario(usuarioId: number) {
  const usuario = await prisma.usuario.findUnique({ where: { id: usuarioId } });
  if (!usuario || !usuario.activo) return null;
  return usuario;
}

// Mismo criterio que camara.ts (ver su propia copia de este helper): límite
// de intentos fallidos por IP antes de bloquear la clave de supervisor.
async function verificarClaveSupervisor(
  req: { ip?: string },
  clave: string
): Promise<{ status: number; error: string } | null> {
  const claveSupervisor = await prisma.claveSupervisor.findFirst();
  if (!claveSupervisor) return { status: 403, error: "Clave de supervisor incorrecta" };
  const resultado = verificarClaveConLimite(req.ip ?? "desconocido", clave, claveSupervisor.hashClave);
  if (resultado.bloqueado) {
    return { status: 429, error: `Demasiados intentos fallidos — espera ${resultado.segundosRestantes} segundos e intenta de nuevo` };
  }
  if (!resultado.valida) return { status: 403, error: "Clave de supervisor incorrecta" };
  return null;
}

// --- Stock actual ---

inventarioRouter.get("/stock", async (req, res) => {
  const soloBajoStock = req.query.bajo === "true";
  const categoriaId = req.query.categoriaId ? Number(req.query.categoriaId) : undefined;
  const categoriaIds = categoriaId ? await obtenerIdsCategoriaYDescendientes(categoriaId) : undefined;
  const buscar = typeof req.query.buscar === "string" ? req.query.buscar.trim() : "";

  const productos = await prisma.producto.findMany({
    where: {
      activo: true,
      ...(categoriaIds ? { categoriaId: { in: categoriaIds } } : {}),
      ...(buscar
        ? { OR: [{ plu: { contains: buscar } }, { descripcion: { contains: buscar } }] }
        : {}),
    },
    include: { categoria: true },
    orderBy: { descripcion: "asc" },
  });

  const conBandera = productos.map((p) => ({
    ...p,
    bajoStock: p.umbralStockBajo != null && p.stockActual <= p.umbralStockBajo,
  }));

  res.json(soloBajoStock ? conBandera.filter((p) => p.bajoStock) : conBandera);
});

// --- Reinicio de stock (auditado) ---
//
// A pedido del usuario, para empezar una cuadratura física de inventario
// desde 0: lleva a 0 el stock de todos los productos activos ("global") o
// solo los de una categoría raíz y sus subcategorías ("categoria"), con
// motivo + clave de supervisor. Cada producto afectado queda con un
// MovimientoInventario motivo "ajuste" (como un ajuste manual normal) para
// no perder rastro de por qué cambió — un producto con stock ya en 0 no
// genera movimiento (no hay nada que ajustar).

inventarioRouter.get("/reiniciar/preview", async (req, res) => {
  const alcance = req.query.alcance === "categoria" ? "categoria" : "global";
  const categoriaId = req.query.categoriaId ? Number(req.query.categoriaId) : undefined;
  if (alcance === "categoria" && !categoriaId) {
    return res.status(400).json({ error: "Falta la categoría a reiniciar" });
  }
  const categoriaIds = alcance === "categoria" ? await obtenerIdsCategoriaYDescendientes(categoriaId!) : undefined;
  const cantidadProductos = await prisma.producto.count({
    where: {
      activo: true,
      stockActual: { not: 0 },
      ...(categoriaIds ? { categoriaId: { in: categoriaIds } } : {}),
    },
  });
  res.json({ cantidadProductos });
});

const reiniciarStockSchema = z.object({
  alcance: z.enum(["global", "categoria"]),
  categoriaId: z.number().int().positive().optional(),
  motivo: z.string().trim().min(1, "Falta el motivo del reinicio"),
  usuarioId: z.number().int().positive(),
  clave: z.string().trim().min(1, "Falta la clave de supervisor"),
});

inventarioRouter.post("/reiniciar", async (req, res) => {
  const parsed = reiniciarStockSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { alcance, categoriaId, motivo, usuarioId, clave } = parsed.data;

  if (alcance === "categoria" && !categoriaId) {
    return res.status(400).json({ error: "Falta la categoría a reiniciar" });
  }

  const usuario = await validarUsuario(usuarioId);
  if (!usuario) return res.status(400).json({ error: "Usuario inválido" });

  const claveSupervisor = await prisma.claveSupervisor.findFirst();
  if (!claveSupervisor) {
    return res.status(403).json({ error: "Clave de supervisor incorrecta" });
  }
  const resultadoClave = verificarClaveConLimite(req.ip ?? "desconocido", clave, claveSupervisor.hashClave);
  if (resultadoClave.bloqueado) {
    return res
      .status(429)
      .json({ error: `Demasiados intentos fallidos — espera ${resultadoClave.segundosRestantes} segundos e intenta de nuevo` });
  }
  if (!resultadoClave.valida) {
    return res.status(403).json({ error: "Clave de supervisor incorrecta" });
  }

  const categoriaIds = alcance === "categoria" ? await obtenerIdsCategoriaYDescendientes(categoriaId!) : undefined;

  const productos = await prisma.producto.findMany({
    where: {
      activo: true,
      stockActual: { not: 0 },
      ...(categoriaIds ? { categoriaId: { in: categoriaIds } } : {}),
    },
  });

  const reinicio = await prisma.$transaction(async (tx) => {
    for (const producto of productos) {
      await tx.producto.update({ where: { id: producto.id }, data: { stockActual: 0 } });
      await tx.movimientoInventario.create({
        data: {
          productoId: producto.id,
          usuarioId,
          tipo: producto.stockActual > 0 ? "salida" : "entrada",
          motivo: "ajuste",
          cantidad: Math.abs(producto.stockActual),
        },
      });
    }
    return tx.reinicioInventario.create({
      data: {
        alcance,
        categoriaId: alcance === "categoria" ? categoriaId : null,
        motivo: motivo.trim(),
        usuarioAutorizoId: usuarioId,
        cantidadProductosAfectados: productos.length,
      },
      include: { usuarioAutorizo: true, categoria: true },
    });
  });

  res.status(201).json(reinicio);
});

// --- Entrada de mercadería ---

const entradaSchema = z.object({
  productoId: z.number().int().positive(),
  cantidad: z.number().positive("La cantidad debe ser mayor a 0"),
  motivo: z.enum(["compra", "ajuste"]),
  proveedorId: z.number().int().positive().optional().nullable(),
  costoUnitario: z.number().positive().optional().nullable(),
  numeroFactura: z.string().trim().optional().nullable(),
  usuarioId: z.number().int().positive(),
});

inventarioRouter.post("/entrada", async (req, res) => {
  const parsed = entradaSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { productoId, cantidad, motivo, proveedorId, costoUnitario, numeroFactura, usuarioId } = parsed.data;

  const usuario = await validarUsuario(usuarioId);
  if (!usuario) return res.status(400).json({ error: "Usuario inválido" });

  const producto = await prisma.producto.findUnique({ where: { id: productoId } });
  if (!producto) return res.status(404).json({ error: "Producto no encontrado" });

  if (proveedorId) {
    const proveedor = await prisma.proveedor.findUnique({ where: { id: proveedorId } });
    if (!proveedor) return res.status(400).json({ error: "El proveedor indicado no existe" });
  }

  const [productoActualizado] = await prisma.$transaction([
    prisma.producto.update({
      where: { id: productoId },
      data: { stockActual: { increment: cantidad } },
    }),
    prisma.movimientoInventario.create({
      data: {
        productoId,
        usuarioId,
        tipo: "entrada",
        motivo,
        cantidad,
        proveedorId: proveedorId || null,
        costoUnitario: costoUnitario || null,
        numeroFactura: numeroFactura || null,
      },
    }),
  ]);

  res.json(productoActualizado);
});

// --- Salida / merma ---

const salidaSchema = z.object({
  productoId: z.number().int().positive(),
  cantidad: z.number().positive("La cantidad debe ser mayor a 0"),
  motivo: z.enum(["venta", "descarte", "ajuste"]),
  usuarioId: z.number().int().positive(),
});

inventarioRouter.post("/salida", async (req, res) => {
  const parsed = salidaSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { productoId, cantidad, motivo, usuarioId } = parsed.data;

  const usuario = await validarUsuario(usuarioId);
  if (!usuario) return res.status(400).json({ error: "Usuario inválido" });

  const producto = await prisma.producto.findUnique({ where: { id: productoId } });
  if (!producto) return res.status(404).json({ error: "Producto no encontrado" });

  if (producto.stockActual < cantidad) {
    return res.status(400).json({
      error: `Stock insuficiente: quedan ${producto.stockActual}, se intentó sacar ${cantidad}`,
    });
  }

  const [productoActualizado] = await prisma.$transaction([
    prisma.producto.update({
      where: { id: productoId },
      data: { stockActual: { decrement: cantidad } },
    }),
    prisma.movimientoInventario.create({
      data: { productoId, usuarioId, tipo: "salida", motivo, cantidad },
    }),
  ]);

  res.json(productoActualizado);
});

// --- Cargar una factura completa (varias líneas de una vez) ---
//
// A pedido del usuario, como alternativa manual a pedirle al asistente de
// IA que lea el texto de una factura — mismo resultado final (una entrada
// de inventario por línea, motivo "compra", mismo proveedor y N° de
// factura), pero en una sola transacción atómica en vez de N llamadas
// sueltas al endpoint /entrada.
//
// Restringido a productos que NO se venden pesados (flagBalanza !==
// "PESABLE", ej. productos con código de barras que vienen por unidad) o
// que son de la categoría raíz "Congelados" — la carne fresca por peso
// sigue entrando exclusivamente por Ingreso a cámara (ver
// server/routes/camara.ts), que maneja lotes y vencimiento FEFO.
//
// También permite, por línea, actualizar de una vez el umbral de stock
// bajo del producto — para dejarlo configurado mientras se carga la
// mercadería, en vez de tener que ir aparte a la ficha del producto.

const lineaFacturaSchema = z.object({
  productoId: z.number().int().positive(),
  cantidad: z.number().positive("La cantidad debe ser mayor a 0"),
  costoUnitario: z.number().positive("El costo debe ser mayor a 0"),
  umbralStockBajo: z.number().int().nonnegative().optional().nullable(),
});

const facturaSchema = z.object({
  proveedorId: z.number().int().positive(),
  numeroFactura: z.string().trim().min(1, "Falta el N° de factura"),
  fecha: z.string().trim().optional(),
  usuarioId: z.number().int().positive(),
  lineas: z.array(lineaFacturaSchema).min(1, "Agrega al menos una línea"),
});

async function puedeCargarsePorFactura(producto: { flagBalanza: string; categoriaId: number }): Promise<boolean> {
  if (producto.flagBalanza !== "PESABLE") return true;
  const raiz = await obtenerCategoriaRaiz(producto.categoriaId);
  return raiz.nombre === "Congelados";
}

inventarioRouter.post("/entrada-factura", async (req, res) => {
  const parsed = facturaSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { proveedorId, numeroFactura, fecha, usuarioId, lineas } = parsed.data;

  const usuario = await validarUsuario(usuarioId);
  if (!usuario) return res.status(400).json({ error: "Usuario inválido" });

  const proveedor = await prisma.proveedor.findUnique({ where: { id: proveedorId } });
  if (!proveedor) return res.status(400).json({ error: "El proveedor indicado no existe" });

  const productos = await prisma.producto.findMany({ where: { id: { in: lineas.map((l) => l.productoId) } } });
  if (productos.length !== new Set(lineas.map((l) => l.productoId)).size) {
    return res.status(404).json({ error: "Uno de los productos indicados no existe" });
  }
  const productoPorId = new Map(productos.map((p) => [p.id, p]));

  for (const linea of lineas) {
    const producto = productoPorId.get(linea.productoId)!;
    if (!(await puedeCargarsePorFactura(producto))) {
      return res.status(400).json({
        error: `"${producto.descripcion}" se vende por peso y no es de la categoría Congelados — esos productos se cargan por Ingreso a cámara`,
      });
    }
  }

  const fechaMovimientos = parsearFechaSoloDia(fecha) ?? new Date();

  const movimientos = await prisma.$transaction(async (tx) => {
    const creados = [];
    for (const linea of lineas) {
      await tx.producto.update({
        where: { id: linea.productoId },
        data: {
          stockActual: { increment: linea.cantidad },
          ...(linea.umbralStockBajo != null ? { umbralStockBajo: linea.umbralStockBajo } : {}),
        },
      });
      const movimiento = await tx.movimientoInventario.create({
        data: {
          productoId: linea.productoId,
          usuarioId,
          tipo: "entrada",
          motivo: "compra",
          cantidad: linea.cantidad,
          costoUnitario: linea.costoUnitario,
          proveedorId,
          numeroFactura,
          fecha: fechaMovimientos,
        },
        include: { producto: true },
      });
      creados.push(movimiento);
    }
    return creados;
  });

  res.status(201).json({ movimientos });
});

// --- Reporte de facturas (movimientos de compra agrupados por proveedor + N° factura) ---
//
// Incluye lo cargado por "Cargar factura" (arriba) y, antes de que esa
// pantalla quedara restringida a productos congelados/por unidad, también
// lo que entraba ahí para carne fresca — esa carne fresca ahora entra por
// Ingreso a cámara (ver server/routes/camara.ts) y se ve en el reporte de
// compras junto a lo de factura (ver server/routes/reportes.ts).

inventarioRouter.get("/facturas", async (req, res) => {
  const desde = typeof req.query.desde === "string" && req.query.desde ? new Date(req.query.desde) : undefined;
  const hasta = typeof req.query.hasta === "string" && req.query.hasta ? new Date(`${req.query.hasta}T23:59:59`) : undefined;

  const movimientos = await prisma.movimientoInventario.findMany({
    where: {
      tipo: "entrada",
      motivo: "compra",
      numeroFactura: { not: null },
      proveedorId: { not: null },
      ...(desde || hasta ? { fecha: { ...(desde ? { gte: desde } : {}), ...(hasta ? { lte: hasta } : {}) } } : {}),
    },
    include: { producto: true, proveedor: true, usuario: true },
    orderBy: { fecha: "desc" },
  });

  const grupos = new Map<
    string,
    {
      proveedorId: number;
      proveedor: string;
      numeroFactura: string;
      fecha: Date;
      usuario: string;
      totalNeto: number;
      lineas: { producto: string; plu: string; cantidad: number; costoUnitario: number | null; subtotal: number }[];
    }
  >();
  for (const m of movimientos) {
    const clave = `${m.proveedorId}|${m.numeroFactura}`;
    const subtotal = (m.costoUnitario ?? 0) * m.cantidad;
    if (!grupos.has(clave)) {
      grupos.set(clave, {
        proveedorId: m.proveedorId!,
        proveedor: m.proveedor!.nombre,
        numeroFactura: m.numeroFactura!,
        fecha: m.fecha,
        usuario: m.usuario.nombre,
        totalNeto: 0,
        lineas: [],
      });
    }
    const grupo = grupos.get(clave)!;
    grupo.totalNeto += subtotal;
    if (m.fecha < grupo.fecha) grupo.fecha = m.fecha;
    grupo.lineas.push({
      producto: m.producto.descripcion,
      plu: m.producto.plu,
      cantidad: m.cantidad,
      costoUnitario: m.costoUnitario,
      subtotal,
    });
  }

  const facturas = Array.from(grupos.values()).sort((a, b) => b.fecha.getTime() - a.fecha.getTime());
  res.json(facturas);
});

// --- Historial de movimientos ---

inventarioRouter.get("/movimientos", async (req, res) => {
  const productoId = req.query.productoId ? Number(req.query.productoId) : undefined;
  const tipo = typeof req.query.tipo === "string" ? req.query.tipo : undefined;
  const numeroFactura = typeof req.query.numeroFactura === "string" ? req.query.numeroFactura.trim() : undefined;

  const movimientos = await prisma.movimientoInventario.findMany({
    where: {
      ...(productoId ? { productoId } : {}),
      ...(tipo ? { tipo } : {}),
      ...(numeroFactura ? { numeroFactura: { contains: numeroFactura } } : {}),
    },
    include: { producto: true, usuario: true, proveedor: true },
    orderBy: { fecha: "desc" },
    take: 500,
  });
  res.json(movimientos);
});

// --- Corrección del costo de una compra ya registrada ---
//
// A pedido del usuario ("llevar un registro más riguroso"): antes, si el
// costo unitario de una compra por unidad/congelados (ver POST
// /entrada-factura) quedaba mal tipeado, no había forma de corregirlo sin
// anular y recrear el movimiento completo — lo que además movería el stock
// de nuevo. Acá solo se corrige costoUnitario; cantidad/fecha/proveedor/N°
// de factura quedan igual, porque son lo que de verdad entró ese día. Pide
// motivo + clave de supervisor y queda auditado en CorreccionCostoInventario
// — mismo criterio que corregir un lote de cámara (ver PUT
// /camara/lotes/:id en server/routes/camara.ts).
const corregirCostoSchema = z.object({
  costoNuevo: z.number().positive("El costo debe ser mayor a 0"),
  usuarioId: z.number().int().positive(),
  motivo: z.string().trim().min(1, "Indica el motivo de la corrección"),
  clave: z.string().trim().min(1, "Falta la clave de supervisor"),
});

inventarioRouter.put("/movimientos/:id/costo", async (req, res) => {
  const parsed = corregirCostoSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const { costoNuevo, usuarioId, motivo, clave } = parsed.data;

  const usuario = await validarUsuario(usuarioId);
  if (!usuario) return res.status(400).json({ error: "Usuario inválido" });

  const errorClave = await verificarClaveSupervisor(req, clave);
  if (errorClave) return res.status(errorClave.status).json({ error: errorClave.error });

  const movimientoId = Number(req.params.id);
  const movimiento = await prisma.movimientoInventario.findUnique({ where: { id: movimientoId } });
  if (!movimiento) return res.status(404).json({ error: "Movimiento no encontrado" });
  if (movimiento.tipo !== "entrada" || movimiento.motivo !== "compra" || movimiento.costoUnitario == null) {
    return res.status(400).json({ error: "Solo se puede corregir el costo de una compra registrada" });
  }

  const costoAnterior = movimiento.costoUnitario;
  const [, correccion] = await prisma.$transaction([
    prisma.movimientoInventario.update({ where: { id: movimientoId }, data: { costoUnitario: costoNuevo } }),
    prisma.correccionCostoInventario.create({
      data: { movimientoId, costoAnterior, costoNuevo, motivo: motivo.trim(), usuarioId },
      include: { usuario: true },
    }),
  ]);

  res.json(correccion);
});
