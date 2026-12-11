import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../index";
import { prisma } from "../db";
import { crearFixturesBasicas } from "./fixtures";
import { extraerPluDeCodigoBalanza, decodificarCantidadBalanza } from "../lib/codigoBarras";

const api = request(app);

// Mismo algoritmo que checksumEan13Valido en server/lib/codigoBarras.ts —
// se repite acá (no se exporta del archivo real) solo para poder armar
// códigos de prueba válidos.
function conChecksum(cuerpo12: string): string {
  let suma = 0;
  for (let i = 0; i < 12; i++) {
    const digito = Number(cuerpo12[i]);
    suma += i % 2 === 0 ? digito : digito * 3;
  }
  const verificador = (10 - (suma % 10)) % 10;
  return cuerpo12 + verificador;
}

// Arma un código de balanza válido: "2" + PLU (6 dígitos) + valor embebido
// (5 dígitos) + checksum.
function codigoBalanza(plu: string, valorEmbebido: number): string {
  const cuerpo = "2" + plu.padStart(6, "0") + String(valorEmbebido).padStart(5, "0");
  return conChecksum(cuerpo);
}

describe("extraerPluDeCodigoBalanza / decodificarCantidadBalanza", () => {
  it("extrae el PLU de un código válido, sin ceros a la izquierda", () => {
    const codigo = codigoBalanza("1", 226);
    expect(extraerPluDeCodigoBalanza(codigo)).toBe("1");
  });

  it("devuelve null si el checksum no calza", () => {
    const codigo = codigoBalanza("1", 226);
    const corrupto = codigo.slice(0, -1) + (codigo.at(-1) === "0" ? "1" : "0");
    expect(extraerPluDeCodigoBalanza(corrupto)).toBe(null);
  });

  it("devuelve null si no empieza con \"2\" o no tiene 13 dígitos", () => {
    expect(extraerPluDeCodigoBalanza("1234567890123")).toBe(null);
    expect(extraerPluDeCodigoBalanza("2123")).toBe(null);
  });

  it("Pesable: el valor embebido son gramos, se pasa a kg dividiendo por 1000", () => {
    const codigo = codigoBalanza("1", 226);
    expect(decodificarCantidadBalanza(codigo, "PESABLE")).toBeCloseTo(0.226, 5);
  });

  it("Importe: el valor embebido ES el monto en pesos directo, sin dividir (bug reportado: Churrasco caja)", () => {
    const codigo = codigoBalanza("500", 14980);
    expect(decodificarCantidadBalanza(codigo, "IMPORTE")).toBe(14980);
  });

  it("cualquier otro flag (ej. NORMAL) no decodifica nada — devuelve null", () => {
    const codigo = codigoBalanza("1", 226);
    expect(decodificarCantidadBalanza(codigo, "NORMAL")).toBe(null);
  });
});

describe("POST /ventas/:id/items/escanear — Importe no se confunde con Pesable", () => {
  it("un producto Importe (Churrasco caja) escaneado agrega el monto exacto embebido, no gramos/1000", async () => {
    const { usuario, sesionCaja } = await crearFixturesBasicas();
    const categoria = await prisma.categoria.create({ data: { codigo: `CAT-IMP-${Date.now()}`, nombre: "Vacuno test", nivel: 1 } });
    // Flag Importe: Producto.precio queda en 1 a propósito — el monto real
    // de cada paquete lo trae el código de barras (ver decodificarCantidadBalanza),
    // no un precio por kg/unidad fijo.
    const churrasco = await prisma.producto.create({
      data: {
        plu: "500",
        descripcion: "Churrasco caja",
        categoriaId: categoria.id,
        precio: 1,
        flagBalanza: "IMPORTE",
        stockActual: 10,
      },
    });

    const venta = await prisma.venta.create({
      data: { sesionCajaId: sesionCaja.id, usuarioId: usuario.id, esAuxiliar: true },
    });
    const codigo = codigoBalanza(churrasco.plu, 14980);
    const res = await api.post(`/api/caja/ventas/${venta.id}/items/escanear`).send({ codigo });

    expect(res.status).toBe(201);
    const item = res.body.items.find((i: { productoId: number }) => i.productoId === churrasco.id);
    expect(item.cantidad).toBe(14980);
    expect(item.subtotal).toBe(14980);
  });

  it("un producto Pesable sigue decodificando el valor embebido como gramos (sin regresión)", async () => {
    const { usuario, sesionCaja } = await crearFixturesBasicas();
    const categoria = await prisma.categoria.create({ data: { codigo: `CAT-PES-${Date.now()}`, nombre: "Vacuno test 2", nivel: 1 } });
    const asado = await prisma.producto.create({
      data: {
        plu: "501",
        descripcion: "Asado de tira",
        categoriaId: categoria.id,
        precio: 8990,
        flagBalanza: "PESABLE",
        stockActual: 10,
      },
    });

    const venta = await prisma.venta.create({
      data: { sesionCajaId: sesionCaja.id, usuarioId: usuario.id, esAuxiliar: true },
    });
    const codigo = codigoBalanza(asado.plu, 750); // 750 g
    const res = await api.post(`/api/caja/ventas/${venta.id}/items/escanear`).send({ codigo });

    expect(res.status).toBe(201);
    const item = res.body.items.find((i: { productoId: number }) => i.productoId === asado.id);
    expect(item.cantidad).toBeCloseTo(0.75, 5);
    expect(item.subtotal).toBe(Math.round(8990 * 0.75));
  });
});
