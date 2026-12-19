import { Router } from "express";
import { prisma } from "../db";

export const reportesRouter = Router();

// Mapa productoId → categoría raíz (nivel 1), armado con una sola consulta
// a la tabla de categorías (chica) en vez de una consulta por producto —
// mismo patrón ya usado para el costo en "Mejor margen"/Productos. Se usa
// para agrupar ventas por categoría en el reporte completo (ver más abajo).
async function construirMapaCategoriaRaizPorProducto(): Promise<Map<number, { id: number; nombre: string }>> {
  const categorias = await prisma.categoria.findMany({ select: { id: true, nombre: true, padreId: true } });
  const porId = new Map(categorias.map((c) => [c.id, c]));

  function raizDe(categoriaId: number): { id: number; nombre: string } {
    let actual = porId.get(categoriaId)!;
    while (actual.padreId !== null) {
      actual = porId.get(actual.padreId)!;
    }
    return { id: actual.id, nombre: actual.nombre };
  }

  const productos = await prisma.producto.findMany({ select: { id: true, categoriaId: true } });
  const mapa = new Map<number, { id: number; nombre: string }>();
  for (const p of productos) {
    mapa.set(p.id, raizDe(p.categoriaId));
  }
  return mapa;
}

const TREINTA_DIAS_MS = 30 * 24 * 60 * 60 * 1000;

// Los inputs <input type="date"> del frontend mandan "YYYY-MM-DD" sin hora.
// new Date("YYYY-MM-DD") lo interpreta como medianoche UTC (no hora local),
// lo que desalinea el rango con el día real del usuario. Se arma la fecha
// en hora local explícitamente para evitar ese corrimiento.
function parseFechaLocal(valor: unknown, horas: [number, number, number, number]): Date | null {
  if (typeof valor !== "string" || !valor) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(valor);
  if (match) {
    const [, anio, mes, dia] = match;
    return new Date(Number(anio), Number(mes) - 1, Number(dia), ...horas);
  }
  const generica = new Date(valor);
  return Number.isNaN(generica.getTime()) ? null : generica;
}

export function rangoFechasDesdeTexto(desdeTexto?: unknown, hastaTexto?: unknown): { desde: Date; hasta: Date } {
  const ahora = new Date();
  const desde = parseFechaLocal(desdeTexto, [0, 0, 0, 0]) ?? new Date(ahora.getTime() - TREINTA_DIAS_MS);
  // "hasta" se extiende al final del día para incluir todo lo ocurrido ese día.
  const hasta = parseFechaLocal(hastaTexto, [23, 59, 59, 999]) ?? ahora;
  return { desde, hasta };
}

// Mismo arreglo que rangoFechasDesdeTexto, para los lugares que guardan UNA
// sola fecha elegida a mano (ej. "fecha de la factura" en Cargar factura de
// Inventario y en Entrada de cámara) — sin esto, `new Date("2026-08-22")` se
// interpreta como medianoche UTC y puede terminar mostrando el día anterior
// al convertirla a la hora local de Chile.
export function parsearFechaSoloDia(valor: unknown): Date | null {
  return parseFechaLocal(valor, [0, 0, 0, 0]);
}

function rangoFechas(query: Record<string, unknown>): { desde: Date; hasta: Date } {
  return rangoFechasDesdeTexto(query.desde, query.hasta);
}

export async function calcularReporteVentas(desdeTexto?: unknown, hastaTexto?: unknown) {
  const { desde, hasta } = rangoFechasDesdeTexto(desdeTexto, hastaTexto);

  const items = await prisma.itemVenta.findMany({
    where: { anulado: false, venta: { estado: "pagada", fecha: { gte: desde, lte: hasta } } },
    include: { producto: true },
  });
  const ventasEnRango = await prisma.venta.findMany({
    where: { estado: "pagada", fecha: { gte: desde, lte: hasta } },
  });

  const totalVentas = ventasEnRango.reduce((s, v) => s + v.total, 0);

  const porProducto = new Map<
    number,
    { productoId: number; plu: string; descripcion: string; cantidad: number; ingreso: number }
  >();
  for (const i of items) {
    const actual = porProducto.get(i.productoId) ?? {
      productoId: i.productoId,
      plu: i.producto.plu,
      descripcion: i.producto.descripcion,
      cantidad: 0,
      ingreso: 0,
    };
    actual.cantidad += i.cantidad;
    actual.ingreso += i.subtotal;
    porProducto.set(i.productoId, actual);
  }
  const masVendidosPorCantidad = Array.from(porProducto.values())
    .sort((a, b) => b.cantidad - a.cantidad)
    .slice(0, 10);
  const masVendidosPorIngreso = Array.from(porProducto.values())
    .sort((a, b) => b.ingreso - a.ingreso)
    .slice(0, 10);

  // Desglose COMPLETO por categoría — a pedido del usuario, que necesita
  // ver el % de venta de TODOS los productos agrupados por categoría (ej.
  // "qué cortes se venden más"), no solo un top 5/10 como los de arriba.
  const categoriaPorProducto = await construirMapaCategoriaRaizPorProducto();
  const totalCantidad = Array.from(porProducto.values()).reduce((s, p) => s + p.cantidad, 0);
  const totalIngresoItems = Array.from(porProducto.values()).reduce((s, p) => s + p.ingreso, 0);

  const porCategoriaMapa = new Map<
    number,
    {
      categoriaId: number;
      categoriaNombre: string;
      cantidad: number;
      ingreso: number;
      productos: { productoId: number; plu: string; descripcion: string; cantidad: number; ingreso: number }[];
    }
  >();
  for (const p of porProducto.values()) {
    const raiz = categoriaPorProducto.get(p.productoId) ?? { id: 0, nombre: "Sin categorizar" };
    const actual = porCategoriaMapa.get(raiz.id) ?? {
      categoriaId: raiz.id,
      categoriaNombre: raiz.nombre,
      cantidad: 0,
      ingreso: 0,
      productos: [],
    };
    actual.cantidad += p.cantidad;
    actual.ingreso += p.ingreso;
    actual.productos.push({
      productoId: p.productoId,
      plu: p.plu,
      descripcion: p.descripcion,
      cantidad: p.cantidad,
      ingreso: p.ingreso,
    });
    porCategoriaMapa.set(raiz.id, actual);
  }

  const ventasPorCategoria = Array.from(porCategoriaMapa.values())
    .map((c) => ({
      categoriaId: c.categoriaId,
      categoriaNombre: c.categoriaNombre,
      cantidad: c.cantidad,
      ingreso: c.ingreso,
      porcentajeCantidadTotal: totalCantidad > 0 ? (c.cantidad / totalCantidad) * 100 : 0,
      porcentajeIngresoTotal: totalIngresoItems > 0 ? (c.ingreso / totalIngresoItems) * 100 : 0,
      productos: c.productos
        .map((p) => ({
          ...p,
          porcentajeCantidadCategoria: c.cantidad > 0 ? (p.cantidad / c.cantidad) * 100 : 0,
          porcentajeIngresoCategoria: c.ingreso > 0 ? (p.ingreso / c.ingreso) * 100 : 0,
          porcentajeCantidadTotal: totalCantidad > 0 ? (p.cantidad / totalCantidad) * 100 : 0,
          porcentajeIngresoTotal: totalIngresoItems > 0 ? (p.ingreso / totalIngresoItems) * 100 : 0,
        }))
        .sort((a, b) => b.ingreso - a.ingreso),
    }))
    .sort((a, b) => b.ingreso - a.ingreso);

  return {
    desde: desde.toISOString(),
    hasta: hasta.toISOString(),
    cantidadVentas: ventasEnRango.length,
    totalVentas,
    masVendidosPorCantidad,
    masVendidosPorIngreso,
    ventasPorCategoria,
  };
}

reportesRouter.get("/inventario", async (req, res) => {
  const { desde, hasta } = rangoFechas(req.query as Record<string, unknown>);

  const movimientos = await prisma.movimientoInventario.findMany({
    where: { fecha: { gte: desde, lte: hasta } },
    include: { producto: true },
  });

  const entradasTotal = movimientos
    .filter((m) => m.tipo === "entrada")
    .reduce((suma, m) => suma + m.cantidad, 0);

  const salidasPorMotivo: Record<string, number> = { venta: 0, descarte: 0, ajuste: 0 };
  for (const m of movimientos) {
    if (m.tipo === "salida") {
      salidasPorMotivo[m.motivo] = (salidasPorMotivo[m.motivo] ?? 0) + m.cantidad;
    }
  }

  const mermaPorProducto = new Map<number, { productoId: number; plu: string; descripcion: string; cantidad: number }>();
  for (const m of movimientos) {
    if (m.tipo === "salida" && m.motivo === "descarte") {
      const actual = mermaPorProducto.get(m.productoId) ?? {
        productoId: m.productoId,
        plu: m.producto.plu,
        descripcion: m.producto.descripcion,
        cantidad: 0,
      };
      actual.cantidad += m.cantidad;
      mermaPorProducto.set(m.productoId, actual);
    }
  }
  const topMerma = Array.from(mermaPorProducto.values())
    .sort((a, b) => b.cantidad - a.cantidad)
    .slice(0, 10);

  res.json({
    desde: desde.toISOString(),
    hasta: hasta.toISOString(),
    entradasTotal,
    salidasPorMotivo,
    topMerma,
  });
});

reportesRouter.get("/precios", async (req, res) => {
  const { desde, hasta } = rangoFechas(req.query as Record<string, unknown>);

  const cambios = await prisma.historialPrecio.findMany({
    where: { fecha: { gte: desde, lte: hasta } },
    include: { producto: true },
  });

  const porTipo: Record<string, number> = {};
  for (const c of cambios) {
    porTipo[c.tipoCambio] = (porTipo[c.tipoCambio] ?? 0) + 1;
  }

  const mayoresCambios = cambios
    .map((c) => ({
      productoId: c.productoId,
      plu: c.producto.plu,
      descripcion: c.producto.descripcion,
      precioAnterior: c.precioAnterior,
      precioNuevo: c.precioNuevo,
      variacionPorcentual:
        c.precioAnterior > 0 ? ((c.precioNuevo - c.precioAnterior) / c.precioAnterior) * 100 : 0,
      fecha: c.fecha,
    }))
    .sort((a, b) => Math.abs(b.variacionPorcentual) - Math.abs(a.variacionPorcentual))
    .slice(0, 10);

  res.json({
    desde: desde.toISOString(),
    hasta: hasta.toISOString(),
    totalCambios: cambios.length,
    porTipo,
    mayoresCambios,
  });
});

reportesRouter.get("/ventas", async (req, res) => {
  const query = req.query as Record<string, unknown>;
  res.json(await calcularReporteVentas(query.desde, query.hasta));
});

export async function calcularReporteDespachos(desdeTexto?: unknown, hastaTexto?: unknown) {
  const { desde, hasta } = rangoFechasDesdeTexto(desdeTexto, hastaTexto);

  const ventas = await prisma.venta.findMany({
    where: { estado: "pagada", esDespacho: true, fecha: { gte: desde, lte: hasta } },
    include: { comuna: true },
  });

  const porComuna = new Map<
    string,
    { comuna: string; cantidadDespachos: number; totalCostoEnvio: number; totalVentas: number }
  >();
  for (const v of ventas) {
    const nombre = v.comuna?.nombre ?? "Sin comuna";
    const actual = porComuna.get(nombre) ?? {
      comuna: nombre,
      cantidadDespachos: 0,
      totalCostoEnvio: 0,
      totalVentas: 0,
    };
    actual.cantidadDespachos += 1;
    actual.totalCostoEnvio += v.costoEnvio ?? 0;
    actual.totalVentas += v.total;
    porComuna.set(nombre, actual);
  }
  const porComunaOrdenado = Array.from(porComuna.values()).sort(
    (a, b) => b.cantidadDespachos - a.cantidadDespachos
  );

  return {
    desde: desde.toISOString(),
    hasta: hasta.toISOString(),
    cantidadDespachos: ventas.length,
    totalCostoEnvio: ventas.reduce((s, v) => s + (v.costoEnvio ?? 0), 0),
    porComuna: porComunaOrdenado,
  };
}

reportesRouter.get("/despachos", async (req, res) => {
  const query = req.query as Record<string, unknown>;
  res.json(await calcularReporteDespachos(query.desde, query.hasta));
});
