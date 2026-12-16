// Cada cuánto se refrescan solas las pantallas de precios/costos (Productos,
// Control de precios, Mejor margen) — a pedido del usuario, para ver al
// tiro un cambio de precio o de costo de referencia hecho en otro
// computador/pestaña sin tener que recargar la pantalla a mano. Es un
// refresco silencioso (sin mostrar "Cargando..." ni errores de red) para no
// interrumpir a quien está mirando o filtrando la lista.
export const INTERVALO_REFRESCO_PRECIOS_MS = 10 * 1000;
