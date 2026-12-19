import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../index";
import { prisma } from "../db";
import { crearFixturesBasicas } from "./fixtures";

const api = request(app);

// POST /entrada-factura solo acepta productos NO pesables (flagBalanza !==
// "PESABLE") o de categoría raíz "Congelados" — ver puedeCargarsePorFactura
// en server/routes/inventario.ts. crearFixturesBasicas() da un producto
// PESABLE de otra categoría, así que estos tests arman uno propio por unidad.
async function crearProductoPorUnidad() {
  const categoria = await prisma.categoria.create({
    data: { codigo: `CONG-${Date.now()}-${Math.random()}`, nombre: "Congelados", nivel: 1 },
  });
  return prisma.producto.create({
    data: {
      plu: `PLU-U-${Date.now()}-${Math.random()}`,
      descripcion: "Papas congeladas test",
      categoriaId: categoria.id,
      precio: 2990,
      flagBalanza: "NORMAL",
      stockActual: 10,
    },
  });
}

// A pedido del usuario ("llevar un registro más riguroso"): el costo
// unitario de una compra por unidad/congelados ya registrada se puede
// corregir sin anular y recrear el movimiento completo (lo que movería el
// stock de nuevo) — ver PUT /inventario/movimientos/:id/costo.
describe("PUT /inventario/movimientos/:id/costo — corregir costo de una compra ya registrada", () => {
  it("con clave y motivo válidos, corrige costoUnitario y deja un registro de auditoría", async () => {
    const { usuario } = await crearFixturesBasicas();
    const productoCarniceria = await crearProductoPorUnidad();
    const proveedor = await prisma.proveedor.create({ data: { nombre: "Proveedor Test Costo" } });
    const factura = await api.post("/api/inventario/entrada-factura").send({
      proveedorId: proveedor.id,
      numeroFactura: "F-001",
      usuarioId: usuario.id,
      lineas: [{ productoId: productoCarniceria.id, cantidad: 10, costoUnitario: 1000 }],
    });
    expect(factura.status).toBe(201);
    const movimientoId = factura.body.movimientos[0].id;

    const res = await api
      .put(`/api/inventario/movimientos/${movimientoId}/costo`)
      .send({ costoNuevo: 1200, usuarioId: usuario.id, motivo: "Precio mal tipeado", clave: "1234" });
    expect(res.status).toBe(200);
    expect(res.body.costoAnterior).toBe(1000);
    expect(res.body.costoNuevo).toBe(1200);

    const movimiento = await prisma.movimientoInventario.findUnique({ where: { id: movimientoId } });
    expect(movimiento?.costoUnitario).toBe(1200);
    // La cantidad no se toca — solo el costo.
    expect(movimiento?.cantidad).toBe(10);

    const correccion = await prisma.correccionCostoInventario.findFirst({ where: { movimientoId } });
    expect(correccion?.costoAnterior).toBe(1000);
    expect(correccion?.costoNuevo).toBe(1200);
    expect(correccion?.motivo).toBe("Precio mal tipeado");
    expect(correccion?.usuarioId).toBe(usuario.id);
  });

  it("rechaza con clave de supervisor incorrecta, sin cambiar el costo", async () => {
    const { usuario } = await crearFixturesBasicas();
    const productoCarniceria = await crearProductoPorUnidad();
    const proveedor = await prisma.proveedor.create({ data: { nombre: "Proveedor Test Costo 2" } });
    const factura = await api.post("/api/inventario/entrada-factura").send({
      proveedorId: proveedor.id,
      numeroFactura: "F-002",
      usuarioId: usuario.id,
      lineas: [{ productoId: productoCarniceria.id, cantidad: 5, costoUnitario: 2000 }],
    });
    const movimientoId = factura.body.movimientos[0].id;

    const res = await api
      .put(`/api/inventario/movimientos/${movimientoId}/costo`)
      .send({ costoNuevo: 2500, usuarioId: usuario.id, motivo: "Prueba", clave: "clave-mala" });
    expect(res.status).toBe(403);

    const movimiento = await prisma.movimientoInventario.findUnique({ where: { id: movimientoId } });
    expect(movimiento?.costoUnitario).toBe(2000);
  });

  it("rechaza corregir un movimiento que no es una compra (ej. una salida)", async () => {
    const { usuario } = await crearFixturesBasicas();
    const productoCarniceria = await crearProductoPorUnidad();
    const salida = await api
      .post("/api/inventario/salida")
      .send({ productoId: productoCarniceria.id, cantidad: 1, motivo: "descarte", usuarioId: usuario.id });
    expect(salida.status).toBe(200);
    const movimiento = await prisma.movimientoInventario.findFirst({
      where: { productoId: productoCarniceria.id, tipo: "salida" },
      orderBy: { id: "desc" },
    });

    const res = await api
      .put(`/api/inventario/movimientos/${movimiento!.id}/costo`)
      .send({ costoNuevo: 999, usuarioId: usuario.id, motivo: "Prueba", clave: "1234" });
    expect(res.status).toBe(400);
  });
});

describe("GET /api/productos/:id — datos de la última compra para la vista rápida", () => {
  it("incluye fecha, N° de factura, proveedor e id del movimiento de la última compra", async () => {
    const { usuario } = await crearFixturesBasicas();
    const productoCarniceria = await crearProductoPorUnidad();
    const proveedor = await prisma.proveedor.create({ data: { nombre: "Proveedor Vista Rápida" } });
    const factura = await api.post("/api/inventario/entrada-factura").send({
      proveedorId: proveedor.id,
      numeroFactura: "F-003",
      usuarioId: usuario.id,
      lineas: [{ productoId: productoCarniceria.id, cantidad: 3, costoUnitario: 3000 }],
    });
    const movimientoId = factura.body.movimientos[0].id;

    const res = await api.get(`/api/productos/${productoCarniceria.id}`);
    expect(res.status).toBe(200);
    expect(res.body.ultimoCosto).toBe(3000);
    expect(res.body.ultimoCostoMovimientoId).toBe(movimientoId);
    expect(res.body.ultimoCostoNumeroFactura).toBe("F-003");
    expect(res.body.ultimoCostoProveedor).toBe("Proveedor Vista Rápida");
  });
});
