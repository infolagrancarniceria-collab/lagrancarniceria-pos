import { describe, expect, it } from "vitest";
import request from "supertest";
import { app } from "../index";
import { prisma } from "../db";

const api = request(app);

// Importador de Combos pegando texto (ver CLAUDE.md, "Combos: venta en
// Punto de Venta + carga rápida pegando texto") — reutiliza
// Producto.esCombo + ComboComponente, ya existentes, en vez de un sistema
// paralelo.
describe("Importar combos pegando texto", () => {
  it("previsualiza sin crear nada, y confirma creando el combo con sus componentes", async () => {
    const categoria = await prisma.categoria.create({
      data: { codigo: `CAT-COMBOTXT-${Date.now()}`, nombre: "Combos texto test", nivel: 1 },
    });
    const asado = await prisma.producto.create({
      data: { plu: `PLU-ASADO-${Date.now()}`, descripcion: "Asado de tira test", categoriaId: categoria.id, precio: 9000, flagBalanza: "PESABLE", stockActual: 10 },
    });
    const longaniza = await prisma.producto.create({
      data: { plu: `PLU-LONGA-${Date.now()}`, descripcion: "Longaniza Tradicional test", categoriaId: categoria.id, precio: 3000, flagBalanza: "NORMAL", stockActual: 10 },
    });

    const texto = `Pack Asado Familiar Test: 2kg ${asado.descripcion}, 1 ${longaniza.descripcion} - $25.000`;

    const preview = await api.post("/api/productos/combos/importar-texto").send({ texto, confirmar: false });
    expect(preview.status).toBe(200);
    expect(preview.body.previsualizacion).toBe(true);
    expect(preview.body.lineas).toHaveLength(1);
    expect(preview.body.lineas[0].error).toBeNull();
    expect(preview.body.lineas[0].precio).toBe(25000);
    expect(preview.body.lineas[0].items).toHaveLength(2);

    const antesDeConfirmar = await prisma.producto.findFirst({ where: { descripcion: "Pack Asado Familiar Test" } });
    expect(antesDeConfirmar).toBeNull();

    const confirmar = await api.post("/api/productos/combos/importar-texto").send({ texto, confirmar: true });
    expect(confirmar.status).toBe(200);
    expect(confirmar.body.creados).toBe(1);

    const combo = await prisma.producto.findFirst({
      where: { descripcion: "Pack Asado Familiar Test" },
      include: { componentesDelCombo: true },
    });
    expect(combo).not.toBeNull();
    expect(combo?.esCombo).toBe(true);
    expect(combo?.precio).toBe(25000);
    expect(combo?.flagBalanza).toBe("NORMAL");
    // La categoría del combo es la fija "Combos" (código "90"), no la de
    // los componentes (categoria.id, creada arriba para asado/longaniza).
    expect(combo?.categoriaId).not.toBe(categoria.id);
    expect(combo?.componentesDelCombo).toHaveLength(2);
    const componenteAsado = combo?.componentesDelCombo.find((c) => c.componenteProductoId === asado.id);
    expect(componenteAsado?.cantidad).toBe(2);
    const categoriaCombo = await prisma.categoria.findUnique({ where: { id: combo!.categoriaId } });
    expect(categoriaCombo?.codigo).toBe("90");
    expect(categoriaCombo?.nombre).toBe("Combos");
  });

  it("no crea nada si un producto mencionado no calza con el catálogo", async () => {
    const texto = "Combo Inventado Test: 1 Producto Que No Existe De Verdad - $5.000";
    const preview = await api.post("/api/productos/combos/importar-texto").send({ texto, confirmar: false });
    expect(preview.body.lineas[0].error).not.toBeNull();

    const confirmar = await api.post("/api/productos/combos/importar-texto").send({ texto, confirmar: true });
    expect(confirmar.body.creados).toBe(0);
    const noCreado = await prisma.producto.findFirst({ where: { descripcion: "Combo Inventado Test" } });
    expect(noCreado).toBeNull();
  });
});
