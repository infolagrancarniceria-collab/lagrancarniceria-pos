// Packs: combos de varios productos a un precio fijo (ver Producto.esPack y
// PackComponente en el schema). Un pack ES un Producto más — se busca,
// agrega al carrito y cobra exactamente igual que cualquier producto en
// Punto de venta, sin ningún cambio ahí. Lo único especial es el stock: un
// pack nunca lleva su propio stockActual (queda en 0, sin usar) — lo que
// se descuenta/devuelve al vender o anular una venta es el stock de cada
// producto que lo compone, multiplicado por cuántos packs se vendieron.
import { prisma } from "../db";

// Dado el mapa de cantidades por producto de una venta (tal como ya lo arma
// server/routes/caja.ts, sumando por producto), expande cualquier pack a
// sus componentes reales — el pack en sí no aparece en el resultado (no
// tiene stock propio que tocar), pero si el mismo producto se vendió suelto
// Y además viene de un pack en la misma venta, las cantidades se suman en
// una sola entrada.
export async function expandirCantidadesConPacks(
  cantidadPorProducto: Map<number, number>
): Promise<Map<number, number>> {
  const resultado = new Map<number, number>();

  function sumar(productoId: number, cantidad: number) {
    resultado.set(productoId, (resultado.get(productoId) ?? 0) + cantidad);
  }

  for (const [productoId, cantidad] of cantidadPorProducto) {
    const producto = await prisma.producto.findUnique({
      where: { id: productoId },
      include: { componentesPack: true },
    });
    if (producto?.esPack && producto.componentesPack.length > 0) {
      for (const componente of producto.componentesPack) {
        sumar(componente.componenteId, componente.cantidad * cantidad);
      }
    } else {
      sumar(productoId, cantidad);
    }
  }

  return resultado;
}

// Arma un texto corto listando los componentes de un pack (ej. "Incluye:
// 2kg Asado de tira, 1 Longaniza Tradicional, 1 Carbón 5kg") — se usa como
// descripcionCorta por defecto en la ficha del pack (la que se muestra en
// la página web), para no obligar a escribirla a mano cada vez. Formatea
// la cantidad sin decimales de sobra (2 en vez de 2.0) y sin unidad
// explícita (coincide con cómo ya se escriben los nombres de producto en
// el resto del sistema, ej. "Carbón 5kg" ya trae el kg en el nombre).
export function armarDescripcionCortaPack(
  componentes: { cantidad: number; descripcion: string }[]
): string {
  const partes = componentes.map((c) => {
    const cantidadTexto = Number.isInteger(c.cantidad) ? String(c.cantidad) : c.cantidad.toFixed(3).replace(/0+$/, "").replace(/\.$/, "");
    return `${cantidadTexto} ${c.descripcion}`;
  });
  return `Incluye: ${partes.join(", ")}`;
}

// --- Parser de "pegar texto" para crear varios packs de una vez ---
// Una línea por pack: "Nombre del pack: producto, producto - precio".
// Ejemplo real: "Pack Asado Familiar: 2kg Asado de tira, 1 Longaniza
// Tradicional, Carbón 5kg - $25.000". Nunca adivina: si un producto
// mencionado no calza EXACTO (sin mayúsculas) con el catálogo, o no hay un
// precio reconocible, la línea entera queda marcada con error en vez de
// crear un pack a medias.

export interface ItemParseado {
  textoOriginal: string;
  cantidad: number;
  unidad: "kg" | "unidad";
  productoId: number | null;
  productoDescripcion: string | null;
}

export interface LineaParseada {
  linea: number;
  textoOriginal: string;
  nombre: string | null;
  precio: number | null;
  items: ItemParseado[];
  error: string | null;
}

const REGEX_CANTIDAD_INICIAL = /^(\d+(?:[.,]\d+)?)\s*(kgs?|kilos?|un|unid(?:ad(?:es)?)?)?\.?\s+(.+)$/i;
const REGEX_CANTIDAD_FINAL = /^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(kgs?|kilos?|un|unid(?:ad(?:es)?)?)\.?$/i;

function normalizarUnidad(texto: string | undefined, flagBalanzaComponente: string | undefined): "kg" | "unidad" {
  if (texto) {
    return /^k/i.test(texto) ? "kg" : "unidad";
  }
  // Sin unidad explícita: para un producto que se vende por kilo, un
  // número suelto es naturalmente kilos; para uno por unidad, unidades.
  return flagBalanzaComponente === "PESABLE" || flagBalanzaComponente === "IMPORTE" ? "kg" : "unidad";
}

function parsearNumero(texto: string): number {
  return Number(texto.replace(",", "."));
}

// Separa el nombre del producto de su cantidad para un fragmento como
// "2kg Asado de tira" o "Carbón 5kg". Prueba primero si el fragmento
// COMPLETO ya es el nombre exacto de un producto — indispensable para no
// confundir un producto cuyo propio nombre ya termina en un número+unidad
// (ej. "Carbón 5kg", "Bebida 1.5L") con una cantidad escrita aparte: ahí
// no hay ninguna cantidad que separar, es 1 unidad de ese producto tal
// cual. Solo si el fragmento completo no calza con nada del catálogo
// prueba separar una cantidad al principio ("2kg Asado de tira") o al
// final ("Longaniza 0.5kg"), en ese orden.
function resolverItem(
  fragmento: string,
  buscar: (nombre: string) => { id: number; descripcion: string; flagBalanza: string } | undefined
): { cantidad: number; unidadTexto: string | undefined; nombre: string; match: ReturnType<typeof buscar> } {
  const matchCompleto = buscar(fragmento);
  if (matchCompleto) {
    return { cantidad: 1, unidadTexto: undefined, nombre: fragmento, match: matchCompleto };
  }

  const inicial = fragmento.match(REGEX_CANTIDAD_INICIAL);
  if (inicial) {
    const nombre = inicial[3].trim();
    const match = buscar(nombre);
    if (match) return { cantidad: parsearNumero(inicial[1]), unidadTexto: inicial[2], nombre, match };
  }

  const final = fragmento.match(REGEX_CANTIDAD_FINAL);
  if (final) {
    const nombre = final[1].trim();
    const match = buscar(nombre);
    if (match) return { cantidad: parsearNumero(final[2]), unidadTexto: final[3], nombre, match };
  }

  // No se encontró de ninguna forma — se devuelve la interpretación más
  // probable (cantidad inicial si calzaba, si no la final, si no el
  // fragmento completo tal cual) solo para mostrarla en el error; igual
  // queda sin producto y la línea se marca con error más abajo.
  if (inicial) return { cantidad: parsearNumero(inicial[1]), unidadTexto: inicial[2], nombre: inicial[3].trim(), match: undefined };
  if (final) return { cantidad: parsearNumero(final[2]), unidadTexto: final[3], nombre: final[1].trim(), match: undefined };
  return { cantidad: 1, unidadTexto: undefined, nombre: fragmento, match: undefined };
}

// Busca el precio al final de la línea: todo lo que sigue al último "$" (el
// caso normal, ej. "... - $25.000"), o si no hay "$", el último número
// suelto de la línea (ej. "... - 25000"). Devuelve también el texto SIN esa
// parte de precio (y sin el separador "-"/"–" que suele precederla), para
// poder seguir separando el nombre de la lista de productos.
function extraerPrecio(texto: string): { precio: number | null; restoSinPrecio: string } {
  const posicionDolar = texto.lastIndexOf("$");
  if (posicionDolar !== -1) {
    const textoPrecio = texto.slice(posicionDolar + 1);
    const numero = Number(textoPrecio.replace(/[^\d.,]/g, "").replace(/\./g, "").replace(",", "."));
    if (!Number.isNaN(numero) && numero > 0) {
      let resto = texto.slice(0, posicionDolar);
      resto = resto.replace(/[-–—]\s*$/, "").trim();
      return { precio: numero, restoSinPrecio: resto };
    }
  }
  const matchFinal = texto.match(/^(.*?)[-–—]?\s*(\d{3,}(?:[.,]\d{3})*)\s*$/);
  if (matchFinal) {
    const numero = Number(matchFinal[2].replace(/\./g, "").replace(",", "."));
    if (!Number.isNaN(numero) && numero > 0) {
      return { precio: numero, restoSinPrecio: matchFinal[1].trim() };
    }
  }
  return { precio: null, restoSinPrecio: texto };
}

export async function parsearTextoPacks(texto: string): Promise<LineaParseada[]> {
  const productosActivos = await prisma.producto.findMany({ where: { activo: true } });
  const porDescripcion = new Map(productosActivos.map((p) => [p.descripcion.trim().toLowerCase(), p]));
  const porPlu = new Map(productosActivos.map((p) => [p.plu.trim().toLowerCase(), p]));

  const lineasTexto = texto
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const resultado: LineaParseada[] = [];

  lineasTexto.forEach((linea, indice) => {
    const numeroLinea = indice + 1;
    const posicionDosPuntos = linea.indexOf(":");
    if (posicionDosPuntos === -1) {
      resultado.push({
        linea: numeroLinea,
        textoOriginal: linea,
        nombre: null,
        precio: null,
        items: [],
        error: "Falta el ':' que separa el nombre del pack de la lista de productos",
      });
      return;
    }

    const nombre = linea.slice(0, posicionDosPuntos).trim();
    const resto = linea.slice(posicionDosPuntos + 1).trim();
    if (!nombre) {
      resultado.push({ linea: numeroLinea, textoOriginal: linea, nombre: null, precio: null, items: [], error: "Falta el nombre del pack" });
      return;
    }

    const { precio, restoSinPrecio } = extraerPrecio(resto);
    if (precio == null) {
      resultado.push({
        linea: numeroLinea,
        textoOriginal: linea,
        nombre,
        precio: null,
        items: [],
        error: "Falta el precio (ej. $25.000) al final de la línea",
      });
      return;
    }

    const fragmentos = restoSinPrecio
      .split(",")
      .map((f) => f.trim())
      .filter((f) => f.length > 0);
    if (fragmentos.length === 0) {
      resultado.push({ linea: numeroLinea, textoOriginal: linea, nombre, precio, items: [], error: "Falta la lista de productos del pack" });
      return;
    }

    const buscar = (texto: string) => {
      const clave = texto.trim().toLowerCase();
      return porDescripcion.get(clave) ?? porPlu.get(clave);
    };

    const items: ItemParseado[] = fragmentos.map((fragmento) => {
      const { cantidad, unidadTexto, match } = resolverItem(fragmento, buscar);
      return {
        textoOriginal: fragmento,
        cantidad,
        unidad: normalizarUnidad(unidadTexto, match?.flagBalanza),
        productoId: match?.id ?? null,
        productoDescripcion: match?.descripcion ?? null,
      };
    });

    const sinResolver = items.filter((i) => i.productoId == null);
    const error =
      sinResolver.length > 0
        ? `No se identificó: ${sinResolver.map((i) => `"${i.textoOriginal}"`).join(", ")} — revisa el nombre exacto en Productos`
        : null;

    resultado.push({ linea: numeroLinea, textoOriginal: linea, nombre, precio, items, error });
  });

  return resultado;
}
