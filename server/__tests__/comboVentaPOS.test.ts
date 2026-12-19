import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../index";
import { prisma } from "../db";
import { crearFixturesBasicas } from "./fixtures";

const api = request(app);

// A pedido del usuario (ver CLAUDE.md, "Combos: venta en Punto de Venta +
// carga rápida pegando texto"): el Combo ya funcionaba para pedidos web
// (ver cajaOnline.test.ts), pero nadie había probado que una venta normal
// de mesón (canal "local", vía POST /ventas igual que hace Punto de
// Venta) también lo acepte. Este test confirma que sí, sin necesitar
// ningún cambio de código — agregarItemAVenta y expandirCombos son
// genéricos, no distinguen canal.
describe("Combo vendible directo en Punto de Venta (canal local)", () => {
  it("se puede agregar, pagar y confirmar un combo en una venta de mesón, descontando el stock del componente", async () => {
    const { usuario } = await crearFixturesBasicas();

    const categoria = await prisma.categoria.create({
      data: { codigo: `CAT-COMBO-POS-${Date.now()}`, nombre: "Combos POS test", nivel: 1 },
    });
    const componente = await prisma.producto.create({
      data: {
        plu: `PLU-COMP-POS-${Date.now()}`,
        descripcion: "Longaniza test POS",
        categoriaId: categoria.id,
        precio: 3000,
        flagBalanza: "NORMAL",
        stockActual: 20,
      },
    });
    const combo = await prisma.producto.create({
      data: {
        plu: `PLU-COMBO-POS-${Date.now()}`,
        descripcion: "Combo Parrillero POS test",
        categoriaId: categoria.id,
        precio: 10000,
        flagBalanza: "NORMAL",
        esCombo: true,
        stockActual: 0,
      },
    });
    await prisma.comboComponente.create({
      data: { comboProductoId: combo.id, componenteProductoId: componente.id, cantidad: 2 },
    });

    // El buscador de Caja/Punto de Venta usa este mismo endpoint — confirma
    // que un combo aparece en los resultados igual que cualquier producto.
    const buscar = await api.get(`/api/productos?busqueda=${encodeURIComponent(combo.descripcion)}`);
    expect(buscar.body.some((p: { id: number }) => p.id === combo.id)).toBe(true);

    const venta = await api.post("/api/caja/ventas").send({ usuarioId: usuario.id });
    expect(venta.body.canal).toBe("local");

    const conItem = await api.post(`/api/caja/ventas/${venta.body.id}/items`).send({ productoId: combo.id, cantidad: 1 });
    expect(conItem.status).toBe(201);

    await api.post(`/api/caja/ventas/${venta.body.id}/pagos`).send({ medio: "efectivo", monto: conItem.body.total });
    const confirmar = await api.post(`/api/caja/ventas/${venta.body.id}/confirmar`).send({ usuarioId: usuario.id });
    expect(confirmar.status).toBe(200);

    const componenteActualizado = await prisma.producto.findUnique({ where: { id: componente.id } });
    expect(componenteActualizado?.stockActual).toBe(18); // 20 - (2 por combo * 1 combo)
    const comboActualizado = await prisma.producto.findUnique({ where: { id: combo.id } });
    expect(comboActualizado?.stockActual).toBe(0); // el combo mismo nunca se mueve
  });
});
