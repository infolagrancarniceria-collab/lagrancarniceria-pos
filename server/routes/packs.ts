// Packs: combos de varios productos a un precio fijo. Un pack ES un
// Producto más (ver Producto.esPack, PackComponente en el schema) — así se
// reutiliza el buscador/carrito de Caja y la sincronización con la web sin
// tocarlos. Este router es solo para crear/editar/listar la "receta" del
// pack (qué productos lleva y cuánto de cada uno); vender un pack ya
// confirmado pasa por las rutas normales de Caja, que expanden el stock de
// los componentes (ver server/lib/packs.ts).
import { Router } from "express";
import { z } from "zod";
import { prisma } from "../db";
import { armarDescripcionCortaPack, parsearTextoPacks } from "../lib/packs";
import { sincronizarCatalogoConWeb } from "../lib/syncWeb";

export const packsRouter = Router();

const CODIGO_CATEGORIA_PACKS = "90";

// Mismo criterio que GET /api/productos/proximo-plu — el mayor PLU
// puramente numérico de toda la base (incluyendo inactivos, porque el PLU
// es único a nivel de toda la base) más 1. Se recalcula por cada pack
// dentro de la misma corrida de importación masiva, para no repetir el
// mismo PLU en dos packs del mismo lote.
async function siguientePlu(): Promise<string> {
  const productos = await prisma.producto.findMany({ select: { plu: true } });
  const maxNumerico = productos.reduce((max, p) => (/^\d+$/.test(p.plu) ? Math.max(max, Number(p.plu)) : max), 0);
  return String(maxNumerico + 1);
}

async function categoriaPacks() {
  let categoria = await prisma.categoria.findUnique({ where: { codigo: CODIGO_CATEGORIA_PACKS } });
  if (!categoria) {
    categoria = await prisma.categoria.create({
      data: { codigo: CODIGO_CATEGORIA_PACKS, nombre: "Packs", nivel: 1 },
    });
  }
  return categoria;
}

function incluirComponentes() {
  return { categoria: true, componentesPack: { include: { componente: true } } } as const;
}

packsRouter.get("/", async (req, res) => {
  const incluirInactivos = req.query.incluirInactivos === "true";
  const packs = await prisma.producto.findMany({
    where: { esPack: true, ...(incluirInactivos ? {} : { activo: true }) },
    include: incluirComponentes(),
    orderBy: { descripcion: "asc" },
  });
  res.json(packs);
});

packsRouter.get("/:id", async (req, res) => {
  const id = Number(req.params.id);
  const pack = await prisma.producto.findUnique({ where: { id }, include: incluirComponentes() });
  if (!pack || !pack.esPack) return res.status(404).json({ error: "Pack no encontrado" });
  res.json(pack);
});

const componenteSchema = z.object({
  productoId: z.number().int().positive(),
  cantidad: z.number().positive("La cantidad debe ser mayor a 0"),
});

const packSchema = z.object({
  plu: z.string().trim().optional(),
  descripcion: z.string().trim().min(1, "Falta el nombre del pack"),
  descripcionCorta: z.string().trim().optional().nullable(),
  precio: z.number().positive("El precio debe ser mayor a 0"),
  componentes: z.array(componenteSchema).min(1, "El pack necesita al menos un producto"),
});

// Valida que los componentes existan, estén activos, no sean packs (no se
// permite un pack dentro de otro pack, para no complicar la expansión de
// stock con recursividad) y no estén repetidos — nunca se arma un pack a
// medias con un componente inválido.
async function validarComponentes(
  componentes: { productoId: number; cantidad: number }[]
): Promise<{ error: string } | { productos: Map<number, { descripcion: string; flagBalanza: string }> }> {
  const ids = componentes.map((c) => c.productoId);
  if (new Set(ids).size !== ids.length) {
    return { error: "Hay un producto repetido en la lista de componentes — súmalo en una sola línea" };
  }
  const productos = await prisma.producto.findMany({ where: { id: { in: ids } } });
  const porId = new Map(productos.map((p) => [p.id, p]));
  for (const id of ids) {
    const producto = porId.get(id);
    if (!producto) return { error: `Uno de los productos del pack ya no existe (id ${id})` };
    if (!producto.activo) return { error: `"${producto.descripcion}" está eliminado — reactívalo o sácalo del pack` };
    if (producto.esPack) return { error: `"${producto.descripcion}" es otro pack — un pack no puede llevar otro pack adentro` };
  }
  return { productos: new Map(productos.map((p) => [p.id, { descripcion: p.descripcion, flagBalanza: p.flagBalanza }])) };
}

packsRouter.post("/", async (req, res) => {
  const parsed = packSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const data = parsed.data;

  const validacion = await validarComponentes(data.componentes);
  if ("error" in validacion) return res.status(400).json({ error: validacion.error });

  const plu = data.plu || (await siguientePlu());
  const pluExistente = await prisma.producto.findUnique({ where: { plu } });
  if (pluExistente) {
    return res.status(409).json({ error: "Ya existe un producto con ese PLU" });
  }

  const categoria = await categoriaPacks();
  const descripcionCorta =
    data.descripcionCorta ||
    armarDescripcionCortaPack(
      data.componentes.map((c) => ({ cantidad: c.cantidad, descripcion: validacion.productos.get(c.productoId)!.descripcion }))
    );

  const pack = await prisma.producto.create({
    data: {
      plu,
      descripcion: data.descripcion,
      descripcionCorta,
      precio: data.precio,
      categoriaId: categoria.id,
      flagBalanza: "NORMAL",
      esPack: true,
      componentesPack: { create: data.componentes.map((c) => ({ componenteId: c.productoId, cantidad: c.cantidad })) },
    },
    include: incluirComponentes(),
  });
  void sincronizarCatalogoConWeb();
  res.status(201).json(pack);
});

const packUpdateSchema = packSchema.omit({ precio: true, plu: true });

packsRouter.put("/:id", async (req, res) => {
  const id = Number(req.params.id);
  const existente = await prisma.producto.findUnique({ where: { id } });
  if (!existente || !existente.esPack) return res.status(404).json({ error: "Pack no encontrado" });

  const parsed = packUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }
  const data = parsed.data;

  const validacion = await validarComponentes(data.componentes);
  if ("error" in validacion) return res.status(400).json({ error: validacion.error });

  const descripcionCorta =
    data.descripcionCorta ||
    armarDescripcionCortaPack(
      data.componentes.map((c) => ({ cantidad: c.cantidad, descripcion: validacion.productos.get(c.productoId)!.descripcion }))
    );

  await prisma.$transaction([
    prisma.packComponente.deleteMany({ where: { packId: id } }),
    prisma.producto.update({
      where: { id },
      data: {
        descripcion: data.descripcion,
        descripcionCorta,
        componentesPack: { create: data.componentes.map((c) => ({ componenteId: c.productoId, cantidad: c.cantidad })) },
      },
    }),
  ]);

  const pack = await prisma.producto.findUnique({ where: { id }, include: incluirComponentes() });
  void sincronizarCatalogoConWeb();
  res.json(pack);
});

packsRouter.delete("/:id", async (req, res) => {
  const id = Number(req.params.id);
  const existente = await prisma.producto.findUnique({ where: { id } });
  if (!existente || !existente.esPack) return res.status(404).json({ error: "Pack no encontrado" });

  await prisma.producto.update({ where: { id }, data: { activo: false } });
  void sincronizarCatalogoConWeb();
  res.status(204).send();
});

// --- Carga rápida: pegar texto con varios packs de una vez ---
// Mismo patrón "previsualizar → confirmar" ya usado en el resto del
// sistema (importar CSV de productos/costos, cargar factura) — nunca crea
// nada hasta que la persona confirma, y nunca adivina un producto que no
// calce exacto con el catálogo.
const importarTextoSchema = z.object({
  texto: z.string().trim().min(1, "Pega el texto con los packs a crear"),
  confirmar: z.boolean().optional(),
});

packsRouter.post("/importar-texto", async (req, res) => {
  const parsed = importarTextoSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.issues[0].message });
  }

  const lineas = await parsearTextoPacks(parsed.data.texto);

  if (!parsed.data.confirmar) {
    return res.json({ previsualizacion: true, lineas });
  }

  const lineasValidas = lineas.filter((l) => !l.error);
  const categoria = await categoriaPacks();

  let siguientePluNumerico = Number(await siguientePlu());
  const creados: { linea: number; nombre: string }[] = [];

  for (const linea of lineasValidas) {
    const plu = String(siguientePluNumerico);
    siguientePluNumerico += 1;
    const descripcionCorta = armarDescripcionCortaPack(
      linea.items.map((i) => ({ cantidad: i.cantidad, descripcion: i.productoDescripcion! }))
    );
    await prisma.producto.create({
      data: {
        plu,
        descripcion: linea.nombre!,
        descripcionCorta,
        precio: linea.precio!,
        categoriaId: categoria.id,
        flagBalanza: "NORMAL",
        esPack: true,
        componentesPack: {
          create: linea.items.map((i) => ({ componenteId: i.productoId!, cantidad: i.cantidad })),
        },
      },
    });
    creados.push({ linea: linea.linea, nombre: linea.nombre! });
  }

  void sincronizarCatalogoConWeb();
  res.json({ previsualizacion: false, lineas, creados: creados.length });
});
