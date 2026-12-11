function checksumEan13Valido(codigo: string): boolean {
  let suma = 0;
  for (let i = 0; i < 12; i++) {
    const digito = Number(codigo[i]);
    suma += i % 2 === 0 ? digito : digito * 3;
  }
  const verificador = (10 - (suma % 10)) % 10;
  return verificador === Number(codigo[12]);
}

// Formato confirmado por foto real de ticket: "2" + PLU (6 dígitos) + un
// valor embebido (5 dígitos) + dígito verificador (ej. PLU 1, 226 g ->
// "2000001002261"). Solo valida el formato/checksum y extrae el PLU — qué
// significa el valor embebido depende de Producto.flagBalanza (ver
// decodificarCantidadBalanza), así que hace falta buscar el producto por
// este PLU ANTES de poder interpretarlo bien.
export function extraerPluDeCodigoBalanza(codigo: string): string | null {
  if (!/^2\d{12}$/.test(codigo)) return null;
  if (!checksumEan13Valido(codigo)) return null;
  return codigo.slice(1, 7).replace(/^0+/, "") || "0";
}

// Qué representa el valor embebido (posiciones 7-11, 5 dígitos) depende de
// cómo se vende el producto:
// - "Pesable": peso en GRAMOS — se pasa a kg dividiendo por 1000, para
//   multiplicar contra el precio por kg guardado en el producto (ej.
//   "00226" -> 0.226 kg).
// - "Importe" (precio fijo que varía de paquete a paquete — ej. una caja de
//   churrasco pesada y etiquetada con su precio total ya calculado): el
//   valor embebido ES el monto total en pesos directo, SIN dividir — estos
//   productos quedan con Producto.precio = 1 para que cantidad × precio dé
//   ese mismo monto exacto. Antes esto no estaba distinguido: se dividía
//   por 1000 igual que un pesable, así que un importe de $14.980 quedaba
//   decodificado como 14,98 "kg" × precio($1) = $15 (ver bug reportado con
//   "Churrasco caja").
// Cualquier otro flag (ej. "NORMAL") no se vende por este código — se
// devuelve null para no inventar una cantidad.
export function decodificarCantidadBalanza(codigo: string, flagBalanza: string): number | null {
  if (flagBalanza !== "PESABLE" && flagBalanza !== "IMPORTE") return null;
  const valorEmbebido = Number(codigo.slice(7, 12));
  return flagBalanza === "PESABLE" ? valorEmbebido / 1000 : valorEmbebido;
}
