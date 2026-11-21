import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../index";
import { prisma } from "../db";
import { crearFixturesBasicas } from "./fixtures";

const api = request(app);

// POST /creditos/:pagoId/cobrar y /condonar atribuyen el cobro a "la
// sesión abierta" (sin especificar cuál, ver findFirst en server/routes/
// caja.ts) — como los tests no cierran sus sesiones, puede quedar más de
// una "abierta" a la vez y el cobro terminar atribuido a la de OTRO test
// (ver mismo comentario en cuadratura.test.ts). Se cierran acá todas las
// demás antes de cobrar/condonar, para que quede garantizado que el cobro
// de este test cae en su propia sesión.
async function dejarSoloEstaSesionAbierta(sesionCajaId: number) {
  await prisma.sesionCaja.updateMany({
    where: { estado: "abierta", id: { not: sesionCajaId } },
    data: { estado: "cerrada" },
  });
}

// A pedido del usuario: "Total esperado" en Cerrar caja/Cuadratura no debe
// contar como plata real lo que todavía está pendiente de cobro en
// crédito simple, transferencia, pedido web o venta mayorista (antes solo
// se excluía crédito simple, lo que inflaba una pérdida falsa cuando
// había pedidos web pendientes del día). Estos tests cubren los datos de
// los que depende ese cálculo (hecho en el frontend, ver derivarCifras en
// CerrarCaja.tsx): que una transferencia nazca confirmada o pendiente
// según corresponda, y que los cobros de hoy no mezclen lo condonado.
describe("Transferencia: confirmada de inmediato salvo que se marque pendiente", () => {
  it("por defecto, una transferencia queda cobrada=true y entra a totalCobrosTransferencia de su propia sesión", async () => {
    const { usuario, productoCarniceria, sesionCaja } = await crearFixturesBasicas();
    const cliente = await prisma.cliente.create({ data: { nombre: "Cliente transferencia" } });

    const venta = await prisma.venta.create({
      data: { sesionCajaId: sesionCaja.id, usuarioId: usuario.id, esAuxiliar: true },
    });
    await api.post(`/api/caja/ventas/${venta.id}/items`).send({ productoId: productoCarniceria.id, cantidad: 1 });
    const conPago = await api
      .post(`/api/caja/ventas/${venta.id}/pagos`)
      .send({ medio: "transferencia", monto: 8990, clienteId: cliente.id });
    expect(conPago.status).toBe(201);
    const pago = conPago.body.pagos.find((p: { medio: string }) => p.medio === "transferencia");
    expect(pago.cobrado).toBe(true);
    expect(pago.medioCobro).toBe("transferencia");
    expect(pago.sesionCajaCobroId).toBe(sesionCaja.id);

    await api.post(`/api/caja/ventas/${venta.id}/confirmar`).send({ usuarioId: usuario.id });

    const resumen = await api.get(`/api/caja/sesiones/${sesionCaja.id}/resumen`);
    expect(resumen.body.ventasPorMedio.transferencia).toBe(8990);
    expect(resumen.body.totalCobrosTransferencia).toBe(8990);
  });

  it("marcada \"pendiente de confirmar\", queda cobrado=false y no aparece en totalCobrosTransferencia hasta cobrarse", async () => {
    const { usuario, productoCarniceria, sesionCaja } = await crearFixturesBasicas();
    const cliente = await prisma.cliente.create({ data: { nombre: "Cliente transferencia pendiente" } });

    const venta = await prisma.venta.create({
      data: { sesionCajaId: sesionCaja.id, usuarioId: usuario.id, esAuxiliar: true },
    });
    await api.post(`/api/caja/ventas/${venta.id}/items`).send({ productoId: productoCarniceria.id, cantidad: 1 });
    const conPago = await api
      .post(`/api/caja/ventas/${venta.id}/pagos`)
      .send({ medio: "transferencia", monto: 8990, clienteId: cliente.id, transferenciaPendiente: true });
    const pago = conPago.body.pagos.find((p: { medio: string }) => p.medio === "transferencia");
    expect(pago.cobrado).toBe(false);
    expect(pago.medioCobro).toBe(null);
    expect(pago.sesionCajaCobroId).toBe(null);

    await api.post(`/api/caja/ventas/${venta.id}/confirmar`).send({ usuarioId: usuario.id });

    const resumenAntes = await api.get(`/api/caja/sesiones/${sesionCaja.id}/resumen`);
    expect(resumenAntes.body.ventasPorMedio.transferencia).toBe(8990);
    expect(resumenAntes.body.totalCobrosTransferencia).toBe(0);

    // Aparece en "Créditos pendientes" filtrando por transferencia, igual
    // que un crédito simple sin cobrar.
    const pendientes = await api.get("/api/caja/creditos-pendientes?medio=transferencia");
    expect(pendientes.body.some((p: { id: number }) => p.id === pago.id)).toBe(true);

    await dejarSoloEstaSesionAbierta(sesionCaja.id);
    const cobro = await api
      .post(`/api/caja/creditos/${pago.id}/cobrar`)
      .send({ medioCobro: "efectivo", usuarioId: usuario.id });
    expect(cobro.status).toBe(200);

    const resumenDespues = await api.get(`/api/caja/sesiones/${cobro.body.sesionCajaCobroId}/resumen`);
    expect(resumenDespues.body.totalCobrosTransferencia).toBe(8990);
  });
});

// Lo condonado (perdonado, sin cobrar — ver POST /creditos/:pagoId/condonar)
// no es plata real. Hoy /condonar no le asigna ninguna sesión al pago
// (sesionCajaCobroId queda null, a diferencia de /cobrar) así que de hecho
// nunca puede aparecer en el resumen de ninguna sesión — pero por si eso
// cambiara más adelante, calcularResumenSesion igual excluye
// medioCobro="condonado" de los cuatro totalCobros* (antes solo se
// excluía para crédito simple). Se simula acá escribiendo directo con
// Prisma (saltándose la ruta) para probar esa exclusión.
describe("Condonado: no cuenta como cobrado real en ningún totalCobros*", () => {
  it("un pago condonado (medioCobro=condonado) atribuido a una sesión no suma a totalCobrosPedidoWeb/Mayorista/Transferencia", async () => {
    const { usuario, productoCarniceria, sesionCaja } = await crearFixturesBasicas();

    const venta = await prisma.venta.create({
      data: { sesionCajaId: sesionCaja.id, usuarioId: usuario.id, esAuxiliar: true },
    });
    await api.post(`/api/caja/ventas/${venta.id}/items`).send({ productoId: productoCarniceria.id, cantidad: 1 });
    const conPago = await api.post(`/api/caja/ventas/${venta.id}/pagos`).send({ medio: "pedido_web", monto: 8990 });
    const confirmar = await api.post(`/api/caja/ventas/${venta.id}/confirmar`).send({ usuarioId: usuario.id });
    const pago = confirmar.body.pagos.find((p: { medio: string }) => p.medio === "pedido_web");

    await dejarSoloEstaSesionAbierta(sesionCaja.id);
    const condonar = await api
      .post(`/api/caja/creditos/${pago.id}/condonar`)
      .send({ usuarioId: usuario.id, motivo: "Cliente no va a pagar", clave: "1234" });
    expect(condonar.status).toBe(200);
    expect(condonar.body.medioCobro).toBe("condonado");
    // /condonar no asigna sesión hoy (a diferencia de /cobrar) — se fuerza
    // acá para ejercitar la exclusión de "condonado" en calcularResumenSesion.
    expect(condonar.body.sesionCajaCobroId).toBe(null);
    await prisma.pagoVenta.update({ where: { id: pago.id }, data: { sesionCajaCobroId: sesionCaja.id } });

    const resumen = await api.get(`/api/caja/sesiones/${sesionCaja.id}/resumen`);
    expect(resumen.body.totalCobrosPedidoWeb).toBe(0);
  });
});

describe("/cuadratura — totalAbonosPendientes suma los cuatro tipos pendientes cobrados, sin contar condonados", () => {
  it("incluye cobros de crédito, transferencia y pedido web del mismo día", async () => {
    const { usuario, productoCarniceria, sesionCaja } = await crearFixturesBasicas();
    await dejarSoloEstaSesionAbierta(sesionCaja.id);
    const clienteCredito = await prisma.cliente.create({ data: { nombre: "Cliente crédito" } });
    const clienteTransferencia = await prisma.cliente.create({ data: { nombre: "Cliente transferencia cuadratura" } });

    const ventaCredito = await prisma.venta.create({
      data: { sesionCajaId: sesionCaja.id, usuarioId: usuario.id, esAuxiliar: true },
    });
    await api.post(`/api/caja/ventas/${ventaCredito.id}/items`).send({ productoId: productoCarniceria.id, cantidad: 1 });
    await api
      .post(`/api/caja/ventas/${ventaCredito.id}/pagos`)
      .send({ medio: "credito", monto: 8990, clienteId: clienteCredito.id });
    const confirmarCredito = await api
      .post(`/api/caja/ventas/${ventaCredito.id}/confirmar`)
      .send({ usuarioId: usuario.id });
    const pagoCredito = confirmarCredito.body.pagos.find((p: { medio: string }) => p.medio === "credito");
    await api.post(`/api/caja/creditos/${pagoCredito.id}/cobrar`).send({ medioCobro: "efectivo", usuarioId: usuario.id });

    const ventaTransferencia = await prisma.venta.create({
      data: { sesionCajaId: sesionCaja.id, usuarioId: usuario.id, esAuxiliar: true },
    });
    await api
      .post(`/api/caja/ventas/${ventaTransferencia.id}/items`)
      .send({ productoId: productoCarniceria.id, cantidad: 1 });
    // Transferencia confirmada de inmediato (comportamiento por defecto) —
    // ya cuenta como cobrada sin pasar por "Créditos pendientes".
    await api
      .post(`/api/caja/ventas/${ventaTransferencia.id}/pagos`)
      .send({ medio: "transferencia", monto: 8990, clienteId: clienteTransferencia.id });
    await api.post(`/api/caja/ventas/${ventaTransferencia.id}/confirmar`).send({ usuarioId: usuario.id });

    const ventaPedidoWeb = await prisma.venta.create({
      data: { sesionCajaId: sesionCaja.id, usuarioId: usuario.id, esAuxiliar: true },
    });
    await api.post(`/api/caja/ventas/${ventaPedidoWeb.id}/items`).send({ productoId: productoCarniceria.id, cantidad: 1 });
    await api.post(`/api/caja/ventas/${ventaPedidoWeb.id}/pagos`).send({ medio: "pedido_web", monto: 8990 });
    const confirmarPedidoWeb = await api
      .post(`/api/caja/ventas/${ventaPedidoWeb.id}/confirmar`)
      .send({ usuarioId: usuario.id });
    const pagoPedidoWeb = confirmarPedidoWeb.body.pagos.find((p: { medio: string }) => p.medio === "pedido_web");
    await api.post(`/api/caja/creditos/${pagoPedidoWeb.id}/cobrar`).send({ medioCobro: "efectivo", usuarioId: usuario.id });

    const hoy = new Date().toISOString().slice(0, 10);
    const cuadratura = await api.get(`/api/caja/cuadratura?desde=${hoy}&hasta=${hoy}`);
    // totalAbonosPendientes es del total general (acumulado de TODOS los
    // días/sesiones del rango, que puede incluir sesiones de otros tests
    // corridos "hoy") — se verifica la fórmula sobre el día de ESTA sesión
    // en particular (dentro de "dias"), no contra el total general, para no
    // depender de qué más haya corrido antes en la misma fecha.
    const dia = cuadratura.body.dias.find((d: { sesion: { id: number } }) => d.sesion.id === sesionCaja.id);
    const abonosDeEstaSesion =
      (dia.cobrosCreditoPorMedio.efectivo ?? 0) +
      (dia.cobrosCreditoPorMedio.tarjeta ?? 0) +
      (dia.cobrosCreditoPorMedio.transferencia ?? 0) +
      dia.totalCobrosTransferencia +
      dia.totalCobrosPedidoWeb +
      dia.totalCobrosMayorista;
    // 8990 (crédito cobrado) + 8990 (transferencia confirmada) + 8990 (pedido web cobrado)
    expect(abonosDeEstaSesion).toBe(8990 * 3);
    // El total general del rango también expone el campo (puede incluir
    // sesiones de otros tests corridos "hoy", así que solo se revisa que
    // sea al menos lo de esta sesión, no un valor exacto).
    expect(cuadratura.body.totalGeneral.totalAbonosPendientes).toBeGreaterThanOrEqual(abonosDeEstaSesion);
  });
});
