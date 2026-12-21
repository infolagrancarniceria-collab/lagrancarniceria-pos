export interface Usuario {
  id: number;
  nombre: string;
  activo: boolean;
  // Rol del módulo de charcutería únicamente — el resto del sistema sigue
  // sin roles. "caja" es el default para todo usuario que no se haya
  // configurado explícitamente como admin/producción.
  rol?: "admin" | "produccion" | "caja";
}

export interface Categoria {
  id: number;
  codigo: string;
  nombre: string;
  nivel: 1 | 2 | 3;
  padreId: number | null;
  // Solo tiene un valor real en una categoría raíz (nivel 1) — el % que
  // Venta Mayorista suma al precio neto al cobrar (ver ItemVenta.porcentajeCobro).
  porcentajeCobroMayorista: number | null;
}

export type FlagBalanza = "NORMAL" | "PESABLE" | "IMPORTE";

// El valor interno ("NORMAL") no cambió — solo la etiqueta que ve la persona,
// a pedido del usuario, para que sea más claro que ese tipo es "precio por
// unidad, sin pasar por la balanza" (Pesable/Importe sí van a la balanza).
export function etiquetaFlagBalanza(flag: string): string {
  if (flag === "NORMAL") return "Unidad";
  if (flag === "PESABLE") return "Pesable";
  if (flag === "IMPORTE") return "Importe";
  return flag;
}

export interface Producto {
  id: number;
  plu: string;
  descripcion: string;
  nombreCorto: string | null;
  marca: string | null;
  categoriaId: number;
  categoria: Categoria;
  precio: number;
  precioMayor: number | null;
  // Costo ingresado a mano, solo usado como respaldo cuando no hay ninguna
  // compra real registrada — ver costoEfectivo en ProductoConCosto.
  costoReferencia: number | null;
  flagBalanza: FlagBalanza;
  codigoBarras: string | null;
  contenido: string | null;
  capacidadPorCaja: string | null;
  envase: string | null;
  impuestoAdicional: number | null;
  duracion: string | null;
  codigoProveedor: string | null;
  aplicaIvaCarne: boolean;
  // Se creó al vuelo desde Caja al escanear un código sin match — pendiente
  // de completar en Productos → "Revisión rápida".
  creadoRapido: boolean;
  activo: boolean;
  stockActual: number;
  umbralStockBajo: number | null;
  // --- Página web ---
  visibleEnWeb: boolean;
  disponibilidadWeb: "disponible" | "agotado" | "proximamente";
  featured: boolean;
  lowStock: boolean;
  promoPrecioUnitario: number | null;
  promoGramosMinimos: number | null;
  promoEtiqueta: string | null;
  descripcionCorta: string | null;
  familiaCorte: string | null;
  // Peso promedio de un trozo/presa (g) — solo para pesables (típicamente
  // pollo/aves). Si tiene valor, la web ofrece elegir por cantidad de
  // trozos además de por peso/monto.
  pesoPromedioTrozoGramos: number | null;
  // Opciones de preparación por unidad, separadas por coma (ej.
  // "Entero,Trozado,Para la parrilla") — solo para productos por unidad.
  // Si tiene valor, el cotizador de la web pide una elección por cada
  // unidad pedida (ej. 3 pollos: 2 "Entero" y 1 "Para la parrilla").
  opcionesUnidad: string | null;
  // Combo: producto "vitrina" que junta varios productos reales — se vende
  // tanto en Punto de Venta como por la web (ver componentesDelCombo en
  // ProductoConCosto).
  esCombo: boolean;
}

export interface ComponenteCombo {
  id: number;
  comboProductoId: number;
  componenteProductoId: number;
  componenteProducto: Producto;
  cantidad: number;
}

export interface CorteOpcion {
  id: number;
  familia: string;
  nombre: string;
  orden: number;
}

export interface PedidoWebItem {
  plu: string;
  descripcion: string;
  corte: string | null;
  envasado: "Tradicional" | "Al vacío" | null;
  instrucciones: string | null;
  cantidad: number;
  unidad: "kg" | "unidad";
  // CLP/kg (cantidad en gramos) o CLP/unidad — mismo criterio que el
  // carrito de la web. Pedidos de antes de este cambio no lo traen: queda
  // undefined, y la pantalla que lo muestra debe manejar ese caso (no hay
  // forma de saber el precio de un pedido viejo con certeza).
  precioUnitario?: number;
}

export interface PedidoWebRegalo {
  id: number;
  pedidoWebId: number;
  productoId: number;
  producto: Producto;
  cantidad: number;
  agregadoPorId: number;
  agregadoPor: Usuario;
  agregadoEn: string;
}

export interface PedidoWeb {
  id: number;
  idWeb: string;
  fecha: string;
  // Correlativo del día (1, 2, 3...) — null en pedidos sincronizados antes
  // de que este campo existiera.
  numeroDelDia: number | null;
  clienteNombre: string;
  clienteTelefono: string;
  tipoEntrega: "retiro" | "despacho";
  clienteDireccion: string | null;
  comunaNombre: string | null;
  costoEnvio: number | null;
  fechaEntrega: string | null;
  medioPago: string | null;
  items: PedidoWebItem[];
  comentario: string | null;
  estado: "pendiente" | "atendido" | "anulado";
  atendidoPorId: number | null;
  atendidoEn: string | null;
  motivoAnulacion: string | null;
  anuladoPorId: number | null;
  anuladoEn: string | null;
  descuentoTipo: "porcentaje" | "monto" | null;
  descuentoValor: number | null;
  descuentoMotivo: string | null;
  regalos: PedidoWebRegalo[];
  // Id de la venta creada en Caja al enviar este pedido ("Enviar a Caja"),
  // o null si todavía no se ha enviado — ver Venta.origenPedidoWebId.
  ventaGeneradaId: number | null;
  // Estado de esa venta ("abierta" mientras se sigue pistoleando, "pagada"
  // una vez confirmada) — null si no hay ninguna todavía. Distingue un
  // pedido realmente atendido de uno a medio pistolear (ver PedidosWeb.tsx).
  ventaGeneradaEstado: "abierta" | "pagada" | "anulada" | null;
  sincronizadoEn: string;
}

export type FamiliaCamara = "Vacuno" | "Cerdo" | "Pollo" | "Otros";
export const FAMILIAS_CAMARA: FamiliaCamara[] = ["Vacuno", "Cerdo", "Pollo", "Otros"];

// Solo aplica (y es obligatorio) para familia "Vacuno".
export type ProcedenciaCamara = "Nacional" | "Brasil" | "Paraguay";
export const PROCEDENCIAS_VACUNO: ProcedenciaCamara[] = ["Nacional", "Brasil", "Paraguay"];

export interface CajaCamara {
  id: number;
  productoId: number;
  producto: Producto;
  loteId: number | null;
  lote?: LoteCamara | null;
  familiaNombre: string;
  procedencia: string | null;
  fechaIngreso: string;
  // Solo viene en la respuesta de "Revisar entradas" (GET /api/camara/cajas)
  // — cuándo salió por completo esta caja, si su estado actual es "salida".
  fechaSalida?: string | null;
  pesoInicialKg: number;
  saldoKg: number;
  costoNetoKg: number;
  estado: "en_camara" | "parcial" | "salida" | "ajuste_pendiente" | "anulada";
  pesoEstimado: boolean;
  creadoPorId: number;
  creadoPor: Usuario;
  version: number;
  creadoEn: string;
  actualizadoEn: string;
}

// Agrupa las cajas que se ingresaron juntas en una misma entrada — permite
// corregir, reimprimir o anular todas sus cajas de una vez.
export interface CorreccionLoteCamara {
  id: number;
  familiaAnterior: string;
  procedenciaAnterior: string | null;
  productoAnterior: string;
  pesoTotalAnteriorKg: number;
  costoAnteriorKg: number;
  familiaNueva: string;
  procedenciaNueva: string | null;
  productoNuevo: string;
  pesoTotalNuevoKg: number;
  costoNuevoKg: number;
  motivo: string | null;
  usuario: Usuario;
  creadoEn: string;
}

export interface LoteCamara {
  id: number;
  productoId: number;
  producto: Producto;
  familiaNombre: string;
  procedencia: string | null;
  cantidadCajas: number;
  pesoTotalKg: number;
  costoNetoKg: number;
  totalNeto: number;
  fechaIngreso: string;
  creadoPorId: number;
  creadoPor: Usuario;
  proveedorId: number | null;
  proveedor: Proveedor | null;
  numeroFactura: string | null;
  reconstruido: boolean;
  numerosCajas: string;
  bloqueado: boolean;
  cajas?: CajaCamara[];
  correcciones?: CorreccionLoteCamara[];
}

export interface ExistenciasCamara {
  totalCajas: number;
  totalKilos: number;
  totalValor: number;
  totalValorVenta: number;
  porProducto: {
    familia: string;
    producto: string;
    productoId: number;
    cajas: number;
    kilos: number;
    valorCosto: number;
    valorVenta: number;
    ultimosCostos: number[];
    bajoStock: boolean;
  }[];
  cajasEstancadas: {
    cajaId: number;
    numero: string;
    producto: string;
    familia: string;
    fechaIngreso: string;
    diasEnCamara: number;
    saldoKg: number;
    version: number;
  }[];
}

export interface ReporteSalidasCamara {
  desde: string;
  hasta: string;
  totalKilos: number;
  cajasDistintas: number;
  totalValor: number;
  porDestino: { destino: string; etiqueta: string; cajasDistintas: number; kilos: number; valor: number }[];
  ultimosMovimientos: {
    id: number;
    fecha: string;
    numero: string;
    producto: string;
    destino: string | null;
    etiquetaDestino: string;
    kilos: number;
  }[];
}

export type DestinoSalidaCamara = "sala_venta" | "produccion" | "merma" | "donacion" | "mayorista" | "otro";

export interface MovimientoCamara {
  id: number;
  cajaId: number;
  tipo: string;
  pesoKg: number;
  origen: string | null;
  destino: string | null;
  motivo: string | null;
  usuarioId: number;
  dispositivo: string | null;
  creadoEn: string;
}

export interface SalidaMayorista {
  id: number;
  fecha: string;
  productoId: number;
  producto: Producto;
  cantidadKg: number;
  precioTotal: number;
  estadoPago: "pagado" | "pendiente";
  clienteNombre: string | null;
  cajaCamaraId: number | null;
  cajaCamara: { costoNetoKg: number } | null;
  usuarioId: number;
  usuario: Usuario;
  observaciones: string | null;
  anulada: boolean;
  usuarioAnulacionId: number | null;
  usuarioAnulacion: Usuario | null;
  motivoAnulacion: string | null;
  fechaAnulacion: string | null;
}

export interface AvisoFifoCamara {
  hayMasAntigua: boolean;
  cajaMasAntigua: { id: number; numero: string; fechaIngreso: string } | null;
}

export interface ResultadoSalidaCamara {
  caja: CajaCamara;
  movimiento: MovimientoCamara;
  salidaMayorista: SalidaMayorista | null;
}

export interface SesionInventarioCamara {
  id: number;
  fechaInicio: string;
  fechaFin: string | null;
  iniciadoPorId: number;
  iniciadoPor: Usuario;
  finalizadoPorId: number | null;
  finalizadoPor: Usuario | null;
  estado: "abierta" | "finalizada" | "conciliada";
  observaciones: string | null;
  totalEsperadas?: number;
}

export interface EscaneoInventarioCamara {
  id: number;
  sesionId: number;
  cajaId: number;
  caja: CajaCamara;
  escaneadoEn: string;
  escaneadoPorId: number;
  escaneadoPor: Usuario;
  dispositivo: string | null;
  estadoAlEscanear: string;
  saldoAlEscanearKg: number;
}

export interface InventarioCamaraEsperado {
  id: number;
  sesionId: number;
  cajaId: number;
  caja: CajaCamara;
  saldoEsperadoKg: number;
  estadoEsperado: string;
}

export interface DetalleSesionInventarioCamara {
  sesion: SesionInventarioCamara;
  esperados: InventarioCamaraEsperado[];
  escaneos: EscaneoInventarioCamara[];
}

export interface ResultadoEscaneoInventarioCamara {
  escaneo: EscaneoInventarioCamara;
  caja: CajaCamara;
  esperada: boolean;
  yaEscaneada: boolean;
}

export interface ResultadoCierreSesionCamara {
  totalEsperadas: number;
  totalEscaneadas: number;
  faltantes: CajaCamara[];
  noEsperadas: CajaCamara[];
}

export interface ResultadoAjusteCamara {
  caja: CajaCamara;
  movimiento: MovimientoCamara;
}

export interface GrupoImportacionCamara {
  clave: string;
  familia: string;
  producto: string;
  cantidadCajas: number;
  productoIdSugerido: number | null;
  productoSugerido: string | null;
}

export interface PrevisualizacionImportacionCamara {
  totalCajas: number;
  cajasConConflicto: number[];
  grupos: GrupoImportacionCamara[];
}

export interface ResultadoImportacionCamara {
  importadas: number;
  omitidasPorConflicto: number[];
  omitidasPorProducto: number[];
}

export interface FilaImportacionProductos {
  fila: number;
  plu: string;
  descripcion: string;
  precio: number | null;
  flagBalanza: string | null;
  categoriaCodigo: string | null;
  yaExiste: boolean;
  error: string | null;
}

export interface FilaImportacionCosto {
  fila: number;
  plu: string;
  costo: number | null;
  productoId: number | null;
  descripcion: string | null;
  error: string | null;
}

export interface ItemComboParseado {
  textoOriginal: string;
  cantidad: number;
  unidad: "kg" | "unidad";
  productoId: number | null;
  productoDescripcion: string | null;
}

export interface LineaComboParseada {
  linea: number;
  textoOriginal: string;
  nombre: string | null;
  precio: number | null;
  items: ItemComboParseado[];
  error: string | null;
}

export interface ProductoConStock extends Producto {
  bajoStock: boolean;
}

// costoEfectivo: el costo real de la última compra si existe; si no, cae al
// costoReferencia ingresado a mano (ver Producto.costoReferencia) — es lo
// que hay que usar para calcular margen. costoEsEstimado avisa cuándo ese
// valor viene del costo a mano en vez de una compra real.
export interface ProductoConCosto extends Producto {
  ultimoCosto: number | null;
  ultimoCostoFecha: string | null;
  // Para poder mostrar (y corregir, ver api.inventario.corregirCosto) de
  // dónde salió ese costo — solo vienen en GET /api/productos/:id.
  ultimoCostoMovimientoId: number | null;
  ultimoCostoNumeroFactura: string | null;
  ultimoCostoProveedor: string | null;
  penultimoCosto: number | null;
  penultimoCostoFecha: string | null;
  ultimoCostoCamaraKg: number | null;
  ultimoCostoCamaraFecha: string | null;
  ultimoCostoCamaraLoteId: number | null;
  ultimoCostoCamaraNumeroFactura: string | null;
  ultimoCostoCamaraProveedor: string | null;
  costoEfectivo: number | null;
  costoEsEstimado: boolean;
  // Solo viene en GET /api/productos/:id (no en el listado) — la receta de
  // este producto si es un combo.
  componentesDelCombo: ComponenteCombo[];
}

export interface ProductoConUltimoCosto extends Producto {
  ultimoCosto: number | null;
  // Fecha de esa última compra real — null si costoEfectivo viene del
  // costo de referencia estimado (ver costoEsEstimado), no de una compra.
  ultimoCostoFecha: string | null;
  costoEfectivo: number | null;
  costoEsEstimado: boolean;
  // Costo de la última entrada a Cámara (aparte del de compras de
  // Inventario — ver comentario en GET /api/productos) — muchos productos
  // que se venden por mayor nunca pasan por "Cargar factura" de Inventario.
  ultimoCostoCamaraKg: number | null;
  ultimoCostoCamaraFecha: string | null;
}

// Margen (%) al estilo del sistema anterior (Gexus): markup sobre el costo,
// usando el precio de venta SIN IVA (el precio que carga el sistema incluye
// IVA). Confirmado reproduciendo un caso real: costo $11.190, precio venta
// $18.980 → 42,53% (mismo número que mostraba Gexus).
const IVA = 1.19;

export function calcularMargen(precioVenta: number, costo: number | null): number | null {
  if (!costo || costo <= 0) return null;
  const precioVentaNeto = precioVenta / IVA;
  return ((precioVentaNeto - costo) / costo) * 100;
}

// "Margen real" (guía de rentabilidad, Control de Precios) — misma resta
// que calcularMargen (venta neta − costo), pero dividida sobre la VENTA
// neta en vez del costo: el recargo (calcularMargen) dice cuánto se le
// sumó al costo para llegar al precio; el margen real dice qué porción del
// precio de venta neto es utilidad. Son dos lentes del mismo número, no
// dos cálculos independientes.
export function calcularMargenReal(precioVenta: number, costo: number | null): number | null {
  if (!costo || costo <= 0) return null;
  const precioVentaNeto = precioVenta / IVA;
  if (precioVentaNeto <= 0) return null;
  return ((precioVentaNeto - costo) / precioVentaNeto) * 100;
}

// Redondeo de pagos en efectivo a la decena más cercana (Ley N° 21.131,
// "Ley del Redondeo") — desde que se retiraron de circulación las monedas
// de $1 y $5, el monto a cobrar/entregar en efectivo se redondea a
// múltiplos de $10. Solo aplica a efectivo: tarjeta y crédito se cobran
// siempre al peso exacto.
export const TOLERANCIA_REDONDEO_EFECTIVO = 5;

export function redondearA10(monto: number): number {
  return Math.round(monto / 10) * 10;
}

export interface Comuna {
  id: number;
  nombre: string;
  costoEnvio: number;
  activo: boolean;
  ordenDespacho: number | null;
}

export interface ReporteDespachos {
  desde: string;
  hasta: string;
  cantidadDespachos: number;
  totalCostoEnvio: number;
  porComuna: { comuna: string; cantidadDespachos: number; totalCostoEnvio: number; totalVentas: number }[];
}

// Utilidad APROXIMADA, no contabilidad real — ver calcularReporteUtilidad en
// el servidor. utilidadSimple ignora el costo de la mercadería vendida;
// utilidadReal lo resta, pero depende de que el costo de cada producto esté
// bien cargado (ventasSinCostoConocido son los ingresos de productos sin
// ningún costo conocido, que por eso no restan nada de costoMercaderia).
export interface ReporteUtilidad {
  desde: string;
  hasta: string;
  totalVentas: number;
  totalGastos: number;
  gastosDetalle: {
    id: number;
    categoria: string;
    concepto: string | null;
    descripcion: string | null;
    monto: number;
    fecha: string;
  }[];
  costoMercaderia: number;
  ventasSinCostoConocido: number;
  utilidadSimple: number;
  utilidadReal: number;
}

export interface Proveedor {
  id: number;
  nombre: string;
  contacto: string | null;
  activo: boolean;
}

export type MedioPagoGasto = "efectivo" | "transferencia" | "tarjeta";

export interface Gasto {
  id: number;
  fecha: string;
  categoria: string;
  concepto: string | null;
  descripcion: string | null;
  monto: number;
  medioPago: MedioPagoGasto;
  sesionCajaId: number | null;
  // Gasto del negocio vs familiar/personal — ver Gasto.esGastoNegocio en
  // el schema. Ya no afecta el cierre de caja, solo sirve para filtrar
  // reportes.
  esGastoNegocio: boolean;
  usuarioId: number;
  usuario: Usuario;
}

// Lista manejada a mano de categorías de gasto — ver CategoriaGasto en el
// schema.
export interface CategoriaGasto {
  id: number;
  nombre: string;
  activo: boolean;
}

export interface ReporteGastos {
  desde: string;
  hasta: string;
  total: number;
  totalPorCategoria: Record<string, number>;
  totalPorCategoriaYConcepto: Record<string, Record<string, number>>;
}

export interface MovimientoInventario {
  id: number;
  productoId: number;
  producto: Producto;
  usuarioId: number;
  usuario: Usuario;
  tipo: "entrada" | "salida";
  motivo: string;
  cantidad: number;
  costoUnitario: number | null;
  proveedorId: number | null;
  proveedor: Proveedor | null;
  numeroFactura: string | null;
  fecha: string;
}

export interface ReinicioInventario {
  id: number;
  alcance: "global" | "categoria";
  categoriaId: number | null;
  categoria: Categoria | null;
  motivo: string;
  usuarioAutorizoId: number;
  usuarioAutorizo?: Usuario;
  cantidadProductosAfectados: number;
  fecha: string;
}

export interface LineaFactura {
  producto: string;
  plu: string;
  cantidad: number;
  costoUnitario: number | null;
  subtotal: number;
}

export interface FacturaAgrupada {
  proveedorId: number;
  proveedor: string;
  numeroFactura: string;
  fecha: string;
  usuario: string;
  totalNeto: number;
  lineas: LineaFactura[];
}

export interface ReporteInventario {
  desde: string;
  hasta: string;
  entradasTotal: number;
  salidasPorMotivo: Record<string, number>;
  topMerma: { productoId: number; plu: string; descripcion: string; cantidad: number }[];
  comprasTotal: number;
  comprasDetalle: {
    id: number;
    fuente: "factura" | "camara";
    fecha: string;
    productoId: number;
    plu: string;
    descripcion: string;
    proveedor: string | null;
    numeroFactura: string | null;
    cantidad: number;
    costoUnitario: number | null;
    subtotal: number;
  }[];
}

export interface ReportePrecios {
  desde: string;
  hasta: string;
  totalCambios: number;
  porTipo: Record<string, number>;
  mayoresCambios: {
    productoId: number;
    plu: string;
    descripcion: string;
    precioAnterior: number;
    precioNuevo: number;
    variacionPorcentual: number;
    fecha: string;
  }[];
}


export interface ReporteVentas {
  desde: string;
  hasta: string;
  cantidadVentas: number;
  totalVentas: number;
  cantidadVentasLocal: number;
  totalVentasLocal: number;
  cantidadVentasOnline: number;
  totalVentasOnline: number;
  ventasOnlineDetalle: { id: number; fecha: string; total: number; cantidadItems: number }[];
  cantidadVentasMayorista: number;
  totalVentasMayorista: number;
  masVendidosPorCantidad: { productoId: number; plu: string; descripcion: string; cantidad: number; ingreso: number }[];
  masVendidosPorIngreso: { productoId: number; plu: string; descripcion: string; cantidad: number; ingreso: number }[];
  menosVendidosPorCantidad: { productoId: number; plu: string; descripcion: string; cantidad: number; ingreso: number }[];
  porCategoria: {
    categoria: string;
    cantidad: number;
    ingreso: number;
    masVendidos: { productoId: number; plu: string; descripcion: string; cantidad: number; ingreso: number }[];
  }[];
  porDia: { fecha: string; cantidadVentas: number; totalVentas: number }[];
}

export interface HistorialEntrada {
  id: number;
  productoId: number;
  producto: Producto;
  usuarioId: number;
  usuario: Usuario;
  precioAnterior: number;
  precioNuevo: number;
  tipoCambio: string;
  motivoAutorizacion: string | null;
  fecha: string;
}

export type MedioPago = "efectivo" | "tarjeta" | "credito" | "transferencia" | "pedido_web" | "mayorista";
export type MedioCobro = "efectivo" | "tarjeta" | "transferencia";

// Cliente registrado para ventas a crédito/transferencia — reemplaza el
// nombre libre que se escribía antes en cada venta, para poder identificar
// al mismo comprador entre ventas distintas sin depender de que el nombre
// se escriba siempre igual. El "código" que ve el cajero es "C" + id.
export interface Cliente {
  id: number;
  nombre: string;
  telefono: string | null;
  rut: string | null;
  notas: string | null;
  creadoEn: string;
  // Solo viene en el listado completo (GET /api/clientes sin "buscar") —
  // crédito + transferencia sin cobrar. undefined en el resultado de
  // buscar()/crear()/actualizar(), donde no hace falta.
  deudaPendiente?: number;
}

export interface EstadoCuentaCliente {
  cliente: Cliente;
  pagos: PagoVenta[];
  pendientePorMedio: Record<string, number>;
  totalPendiente: number;
}

export function codigoCliente(id: number): string {
  return `C${String(id).padStart(4, "0")}`;
}

export interface ItemVenta {
  id: number;
  ventaId: number;
  productoId: number;
  producto: Producto;
  cantidad: number;
  precioUnitario: number;
  subtotal: number;
  // Solo en un ítem de Venta Mayorista (ver POST /ventas/:id/items/mayorista):
  // el precio neto negociado y el % de la categoría aplicado, para poder
  // mostrar el desglose antes de cobrar. null en cualquier ítem normal.
  precioNetoUnitario: number | null;
  porcentajeCobro: number | null;
  // Solo si esta línea de Venta Mayorista salió de una caja puntual de
  // Cámara en vez del stock general de sala de venta.
  cajaCamaraId: number | null;
  cajaCamara?: CajaCamara | null;
  descuentoTipo: "porcentaje" | "monto_fijo" | null;
  descuentoValor: number | null;
  anulado: boolean;
  usuarioAnulacionId: number | null;
  usuarioAnulacion: Usuario | null;
  motivoAnulacion: string | null;
  fechaAnulacion: string | null;
}

export interface PagoVenta {
  id: number;
  ventaId: number;
  venta?: Venta;
  medio: MedioPago;
  monto: number;
  montoEntregado: number | null;
  clienteId: number | null;
  cliente?: Cliente | null;
  clienteNombre: string | null;
  cobrado: boolean;
  // "condonado" solo puede venir del lado del servidor (ver
  // POST /creditos/:pagoId/condonar) — cobrarCredito() nunca lo manda como
  // input, por eso MedioCobro (el tipo del parámetro) se deja acotado a
  // los medios reales de cobro y acá se amplía aparte.
  medioCobro: MedioCobro | "condonado" | null;
  motivoCondonacion: string | null;
  sesionCajaCobroId: number | null;
  usuarioCobroId: number | null;
  // Solo viene en la respuesta de cobrarCredito()/condonarCredito() (ver
  // ComprobantePagoCredito) — en el resto de los endpoints basta con
  // usuarioCobroId.
  usuarioCobro?: { id: number; nombre: string } | null;
  fechaCobro: string | null;
}

export interface Venta {
  id: number;
  sesionCajaId: number;
  usuarioId: number;
  usuario?: Usuario;
  fecha: string;
  estado: "abierta" | "pagada" | "anulada";
  total: number;
  canal: string;
  // "Caja auxiliar" — ver comentario de Venta.esAuxiliar en el schema del
  // servidor: marca una venta abierta a propósito en paralelo a la
  // principal, para seguir cobrando mientras otra queda esperando algo.
  esAuxiliar: boolean;
  comentario: string | null;
  esDespacho: boolean;
  comunaId: number | null;
  comuna: Comuna | null;
  costoEnvio: number | null;
  descuentoTipo: "porcentaje" | "monto_fijo" | null;
  descuentoValor: number | null;
  usuarioAnulacionId: number | null;
  usuarioAnulacion?: Usuario | null;
  motivoAnulacion: string | null;
  fechaAnulacion: string | null;
  origenPedidoWebId: number | null;
  items: ItemVenta[];
  pagos: PagoVenta[];
}

export interface ItemVentaAnulado extends ItemVenta {
  venta: { id: number; fecha: string };
}

export interface ReporteAnulaciones {
  items: ItemVentaAnulado[];
  ventas: Venta[];
}

export interface SesionCaja {
  id: number;
  usuarioAperturaId: number;
  usuarioApertura?: Usuario;
  fondoFijoInicial: number;
  fechaApertura: string;
  estado: "abierta" | "cerrada";
  usuarioCierreId: number | null;
  usuarioCierre?: Usuario | null;
  efectivoContado: number | null;
  fechaCierre: string | null;
  fondoFijoSugerido: number | null;
  motivoAjusteFondo: string | null;
  usuarioAutorizoFondoId: number | null;
  usuarioAutorizoFondo?: Usuario | null;
  totalTerminalTarjetas: number | null;
  observacionesCierre: string | null;
}

export interface RetiroCaja {
  id: number;
  sesionCajaId: number;
  tipo: "retiro" | "ingreso";
  monto: number;
  motivo: string;
  // true solo en el retiro para ir al banco justo antes de cerrar — no
  // resta del "Resumen de movimientos del día" (ver RetiroCaja.esDepositoBanco
  // en el schema).
  esDepositoBanco: boolean;
  usuarioAutorizoId: number;
  usuarioAutorizo?: Usuario;
  fecha: string;
}

export interface AjusteCuadratura {
  id: number;
  sesionCajaId: number;
  medio: "efectivo" | "tarjeta";
  direccion: "suma" | "resta";
  monto: number;
  motivo: string;
  usuarioAutorizoId: number;
  usuarioAutorizo?: Usuario;
  fecha: string;
}

export interface ArqueoCaja {
  id: number;
  sesionCajaId: number;
  billetes1000: number;
  billetes2000: number;
  billetes5000: number;
  billetes10000: number;
  billetes20000: number;
  monedas1: number;
  monedas5: number;
  monedas10: number;
  monedas50: number;
  monedas100: number;
  monedas500: number;
  fecha: string;
}

export interface DesgloseEfectivo {
  billetes1000: number;
  billetes2000: number;
  billetes5000: number;
  billetes10000: number;
  billetes20000: number;
  monedas1: number;
  monedas5: number;
  monedas10: number;
  monedas50: number;
  monedas100: number;
  monedas500: number;
}

export interface ResumenSesion {
  sesion: SesionCaja;
  cantidadVentas: number;
  // N° y monto de la primera y la última venta pagada de la sesión (null
  // si no hubo ninguna) — para cotejar contra el talonario/rollo físico.
  boletaInicial: number | null;
  boletaFinal: number | null;
  montoBoletaInicial: number | null;
  montoBoletaFinal: number | null;
  totalVentas: number;
  cantidadVentasLocal: number;
  totalVentasLocal: number;
  cantidadVentasOnline: number;
  totalVentasOnline: number;
  cantidadVentasMayorista: number;
  totalVentasMayorista: number;
  // Plata que entró HOY por cada medio — mezcla ventas nuevas de hoy con
  // cobros de créditos/transferencias de otro día (ver comentario en
  // calcularResumenSesion), así que sirve para calcular efectivoEsperado
  // pero NO suma exacto a totalVentas. Para mostrar "cuánto se vendió hoy
  // por medio" usar ventasPorMedio en su lugar.
  totalPorMedio: Record<string, number>;
  // Cuánto se vendió HOY, clasificado por el medio de cada venta en el
  // momento de hacerla — esta sí suma exacto a totalVentas, a diferencia de
  // totalPorMedio.
  ventasPorMedio: Record<string, number>;
  totalCobrosCredito: number;
  // Desglose de totalCobrosCredito por cómo se cobró de verdad — a pedido
  // del usuario, para que el cierre de caja muestre claramente si un
  // crédito pagado hoy entró como efectivo, tarjeta o transferencia.
  cobrosCreditoPorMedio: Record<string, number>;
  totalCobrosTransferencia: number;
  totalCobrosPedidoWeb: number;
  totalCobrosMayorista: number;
  retiros: RetiroCaja[];
  totalRetiros: number;
  // Retiros marcados esDepositoBanco (el retiro justo antes de cerrar para
  // ir al banco) vs el resto ("reales", que sí restan del "Resumen de
  // movimientos del día" — ver derivarCifras en CerrarCaja.tsx).
  totalRetiroBancario: number;
  totalRetirosReales: number;
  ingresos: RetiroCaja[];
  totalIngresos: number;
  ajustes: AjusteCuadratura[];
  totalAjustesEfectivo: number;
  totalAjustesTarjeta: number;
  arqueo: ArqueoCaja | null;
  // Gastos pagados con la plata de esta sesión (ver Gasto.sesionCajaId) —
  // gastosPorMedio desglosa por efectivo/transferencia/tarjeta;
  // totalGastosEfectivo es la parte que ya se restó de efectivoEsperado.
  gastosPorMedio: Record<string, number>;
  totalGastos: number;
  totalGastosEfectivo: number;
  efectivoEsperado: number;
  diferencia: number | null;
}

export interface Cuadratura {
  dias: ResumenSesion[];
  totalGeneral: {
    fondoFijoInicial: number;
    totalVentas: number;
    totalPorMedio: Record<string, number>;
    ventasPorMedio: Record<string, number>;
    totalGastos: number;
    totalGastosEfectivo: number;
    // Abonos recibidos de verdad (crédito, transferencia, pedido web y
    // mayorista pendientes que se cobraron, cualquier medio, sin contar
    // condonados) — para "Saldo final" (ver CerrarCaja.tsx) y "Total
    // esperado" en Cuadratura.
    totalAbonosPendientes: number;
    totalRetiros: number;
    totalRetiroBancario: number;
    totalRetirosReales: number;
    totalIngresos: number;
    totalAjustesEfectivo: number;
    totalAjustesTarjeta: number;
    efectivoEsperado: number;
    efectivoContado: number;
  };
}

export interface PropuestaAsistente {
  tipo: "propuesta";
  descripcion: string;
  accion: { tipo: string; datos: Record<string, unknown> };
  toolUseId: string;
  historial: unknown[];
}

export interface RespuestaTextoAsistente {
  tipo: "respuesta";
  texto: string;
  historial: unknown[];
}

export type RespuestaAsistente = PropuestaAsistente | RespuestaTextoAsistente;

export interface ConfiguracionBalanza {
  id: number;
  ip1: string;
  ip2: string;
  puerto: number;
  actualizadoEn: string;
}

interface EstadoDestinoRespaldo {
  ultimoEn: string | null;
  ok: boolean | null;
  error: string | null;
}

export interface EstadoRespaldo {
  rutaUsb: string | null;
  local: EstadoDestinoRespaldo;
  usb: EstadoDestinoRespaldo;
}

export interface ResultadoRespaldo {
  local: { ok: boolean; error?: string };
  usb: { ok: boolean; error?: string; omitido?: boolean } | null;
}

export interface AvisosCriticos {
  cajaSinCerrar: { sesionId: number; fechaApertura: string; usuario: string } | null;
  stockBajo: { cantidad: number };
  cajasEstancadas: { cantidad: number };
  ajustesPendientesCamara: { cantidad: number };
  pedidosWebPendientes: { cantidad: number };
  pedidosOnlinePendientesPago: { cantidad: number };
  mayoristasPendientesPago: { cantidad: number };
  lotesCharcuteriaPorVencer: { cantidad: number };
}

export interface ResultadoEnvioBalanza {
  ip: string;
  exito: boolean;
  error?: string;
  respuestaAdd?: string;
  respuestaUpdate?: string;
}

export interface DetalleEnvioBalanza {
  plu: string;
  descripcion: string;
  precioEnviado: number;
  unidad: "KGM" | "PCS" | null;
  incluido: boolean;
  diasVencimientoEnviados: number;
}

export interface ResultadoActualizarBalanza {
  cantidadProductos: number;
  resultados: ResultadoEnvioBalanza[];
  detalle: DetalleEnvioBalanza[];
}

class ApiError extends Error {}

async function manejarRespuesta<T>(res: Response): Promise<T> {
  if (!res.ok) {
    let mensaje = `Error ${res.status}`;
    try {
      const body = await res.json();
      if (body?.error) mensaje = body.error;
    } catch {
      // sin cuerpo JSON, se usa el mensaje genérico
    }
    throw new ApiError(mensaje);
  }
  if (res.status === 204) return undefined as T;
  return res.json();
}

// Si el servidor local queda trabado (ej. un archivo de bloqueo pegado tras
// un cierre inesperado), sin esto la pantalla se queda cargando para siempre
// sin avisar nada. Con el límite de tiempo, al menos se muestra un error
// claro en vez de un spinner infinito.
const TIEMPO_LIMITE_MS = 15000;

async function fetchConLimiteDeTiempo(
  url: string,
  init?: RequestInit,
  tiempoLimiteMs: number = TIEMPO_LIMITE_MS
): Promise<Response> {
  const controlador = new AbortController();
  const limite = setTimeout(() => controlador.abort(), tiempoLimiteMs);
  try {
    return await fetch(url, { ...init, signal: controlador.signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") {
      throw new ApiError(
        "El programa no respondió a tiempo. Cierra el programa por completo (revisa que no quede ninguna copia abierta en el Administrador de tareas) y vuelve a abrirlo."
      );
    }
    throw e;
  } finally {
    clearTimeout(limite);
  }
}

async function get<T>(url: string): Promise<T> {
  const res = await fetchConLimiteDeTiempo(url);
  return manejarRespuesta<T>(res);
}

async function post<T>(url: string, body: unknown, tiempoLimiteMs?: number): Promise<T> {
  const res = await fetchConLimiteDeTiempo(
    url,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    },
    tiempoLimiteMs
  );
  return manejarRespuesta<T>(res);
}

async function put<T>(url: string, body: unknown): Promise<T> {
  const res = await fetchConLimiteDeTiempo(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return manejarRespuesta<T>(res);
}

async function delConBody<T>(url: string, body: unknown): Promise<T> {
  const res = await fetchConLimiteDeTiempo(url, {
    method: "DELETE",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return manejarRespuesta<T>(res);
}

async function del<T>(url: string): Promise<T> {
  const res = await fetchConLimiteDeTiempo(url, { method: "DELETE" });
  return manejarRespuesta<T>(res);
}

// --- Módulo Charcutería ---

export interface BusinessUnit {
  id: number;
  codigo: "carniceria" | "charcuteria";
  nombre: string;
  activo: boolean;
}

export type TipoItemCharcuteria = "materia_prima" | "insumo" | "envase_etiqueta" | "producto_elaborado" | "producto_terminado";

export interface ItemCharcuteria {
  id: number;
  codigo: string;
  nombre: string;
  tipoItem: TipoItemCharcuteria;
  unidadMedida: "gramos" | "unidad";
  stockActual: number;
  formatoGramos: number | null;
  productoElaboradoId: number | null;
  productoElaborado: { id: number; nombre: string } | null;
  productoEspejoId: number | null;
  productoEspejo: { id: number; plu: string; precio: number; stockActual: number } | null;
  linea: "tabla" | "fiestas" | null;
  categoria: string | null;
  costoReferencia: number | null;
  ingredientes: string | null;
  alergenos: string | null;
  condicionesConservacion: string | null;
  vidaUtilDias: number | null;
  sellosAltoEnTexto: string | null;
  activo: boolean;
}

export interface RecetaIngrediente {
  id: number;
  itemId: number;
  item: ItemCharcuteria;
  cantidadPorLoteBase: number;
  unidad: "gramos" | "unidad";
}

export interface Receta {
  id: number;
  productoElaboradoId: number;
  productoElaborado: ItemCharcuteria;
  version: number;
  activa: boolean;
  // null = importada desde el programa anterior, todavía sin confirmar —
  // no se puede usar para crear un lote (ver POST /charcuteria/lotes).
  rendimientoEsperadoPct: number | null;
  dosisSalesCurantesPorKg: number | null;
  parametrosProceso: string | null;
  notas: string | null;
  creadoEn: string;
  ingredientes: RecetaIngrediente[];
}

export interface ResultadoImportarRecetas {
  creadas: {
    nombre: string;
    recetaId: number;
    ingredientesCreados: number;
    ingredientesReusados: number;
    ingredientesOmitidos: string[];
  }[];
  omitidas: { nombre: string; motivo: string }[];
}

export interface TransferenciaInterna {
  id: number;
  productoOrigenId: number;
  productoOrigen: { id: number; descripcion: string; plu: string };
  itemDestinoId: number;
  itemDestino: ItemCharcuteria;
  cantidad: number;
  precioPorKg: number;
  fecha: string;
  responsable: { id: number; nombre: string };
}

export interface LoteInsumoConsumido {
  id: number;
  itemId: number;
  item: ItemCharcuteria;
  cantidad: number;
  origenTipo: "transferencia" | "compra";
  costoUnitarioAlMomento: number;
}

export interface Envasado {
  id: number;
  skuId: number;
  sku: ItemCharcuteria;
  cantidadUnidadesGeneradas: number;
  pesoNetoPorUnidadG: number;
  pesoRealTotalUsadoG: number;
  diferenciaPesoG: number;
  fecha: string;
}

export interface StockLoteSku {
  loteId: number;
  skuId: number;
  sku: ItemCharcuteria;
  saldoUnidades: number;
}

export interface LoteVencimientoCambio {
  id: number;
  vencimientoAnterior: string | null;
  vencimientoNuevo: string;
  motivo: string;
  usuario: { id: number; nombre: string };
  creadoEn: string;
}

export type EstadoLoteProduccion = "en_proceso" | "terminado" | "envasado" | "cerrado" | "anulado";

export interface LoteProduccion {
  id: number;
  codigo: string;
  recetaId: number;
  recetaVersion: number;
  receta: Receta;
  estado: EstadoLoteProduccion;
  fechaElaboracion: string;
  responsable: { id: number; nombre: string };
  pesoEntradaKg: number | null;
  pesoSalidaKg: number | null;
  mermaEsperadaPct: number | null;
  mermaRealPct: number | null;
  horasManoObra: number | null;
  costoHoraManoObra: number | null;
  parametrosRealesProceso: string | null;
  fechaVencimiento: string | null;
  otrosCostosManuales: number | null;
  costoTotal: number | null;
  insumosConsumidos: LoteInsumoConsumido[];
  envasados: Envasado[];
  stockPorSku: StockLoteSku[];
  cambiosVencimiento: LoteVencimientoCambio[];
}

export interface ReporteCostoMargenSku {
  skuId: number;
  codigo: string;
  nombre: string;
  formatoGramos: number;
  costoPorUnidad: number | null;
  precioVenta: number | null;
  margenPct: number | null;
  margenRealPct: number | null;
  saldoUnidades: number;
}

export interface ReporteCostoMargenLote {
  loteId: number;
  codigo: string;
  estado: EstadoLoteProduccion;
  productoElaborado: string;
  fechaElaboracion: string;
  fechaVencimiento: string | null;
  pesoEntradaKg: number | null;
  pesoSalidaKg: number | null;
  mermaEsperadaPct: number | null;
  mermaRealPct: number | null;
  costoTotal: number | null;
  costoPorKgElaborado: number | null;
  skus: ReporteCostoMargenSku[];
}

export interface TrazabilidadLote {
  lote: { id: number; codigo: string; estado: EstadoLoteProduccion; fechaElaboracion: string; productoElaborado: string };
  insumos: {
    item: string;
    cantidad: number;
    unidad: "gramos" | "unidad";
    costoUnitarioAlMomento: number;
    origenTipo: "transferencia" | "compra";
    transferencia: { fecha: string; productoOrigen: string; pluOrigen: string } | null;
  }[];
  skusGenerados: { sku: string; unidades: number }[];
}

export interface TrazabilidadItem {
  item: { id: number; nombre: string; codigo: string };
  transferencias: { fecha: string; productoOrigen: string; cantidad: number; precioPorKg: number }[];
  lotesQueLoUsaron: {
    loteId: number;
    codigo: string;
    productoElaborado: string;
    cantidadUsada: number;
    ventas: { ventaId: number; fecha: string; producto: string; cantidad: number }[];
  }[];
}

export interface ReporteConsolidado {
  desde: string;
  hasta: string;
  porUnidad: { codigo: string; nombre: string; cantidadVentas: number; total: number }[];
  consolidado: { cantidadVentas: number; total: number };
}

export const api = {
  usuarios: {
    listar: () => get<Usuario[]>("/api/usuarios"),
    crear: (nombre: string) => post<Usuario>("/api/usuarios", { nombre }),
  },
  categorias: {
    listar: () => get<Categoria[]>("/api/categorias"),
    crear: (data: { codigo: string; nombre: string; nivel: 1 | 2 | 3; padreId: number | null }) =>
      post<Categoria>("/api/categorias", data),
    actualizarPorcentajeCobroMayorista: (id: number, porcentajeCobroMayorista: number) =>
      put<Categoria>(`/api/categorias/${id}/porcentaje-cobro-mayorista`, { porcentajeCobroMayorista }),
  },
  productos: {
    listar: (
      params: {
        buscar?: string;
        categoriaId?: number;
        stockNegativo?: boolean;
        incluirInactivos?: boolean;
        creadoRapido?: boolean;
      } = {}
    ) => {
      const qs = new URLSearchParams();
      if (params.buscar) qs.set("buscar", params.buscar);
      if (params.categoriaId) qs.set("categoriaId", String(params.categoriaId));
      if (params.stockNegativo) qs.set("stockNegativo", "true");
      if (params.incluirInactivos) qs.set("incluirInactivos", "true");
      if (params.creadoRapido) qs.set("creadoRapido", "true");
      const query = qs.toString();
      return get<Producto[]>(`/api/productos${query ? `?${query}` : ""}`);
    },
    obtener: (id: number) => get<ProductoConCosto>(`/api/productos/${id}`),
    proximoPlu: () => get<{ plu: string }>("/api/productos/proximo-plu"),
    reactivar: (id: number) => post<Producto>(`/api/productos/${id}/reactivar`, {}),
    cambiarPrecioMayor: (id: number, precioMayor: number) =>
      put<Producto>(`/api/productos/${id}/precio-mayor`, { precioMayor }),
    cambiarFlagBalanza: (
      id: number,
      data: { flagBalanza: FlagBalanza; usuarioId: number; clave: string; motivoAutorizacion?: string }
    ) => put<Producto>(`/api/productos/${id}/flag-balanza`, data),
    listarConCosto: (
      params: { buscar?: string; categoriaId?: number; incluirInactivos?: boolean; creadoRapido?: boolean } = {}
    ) => {
      const qs = new URLSearchParams();
      if (params.buscar) qs.set("buscar", params.buscar);
      if (params.categoriaId) qs.set("categoriaId", String(params.categoriaId));
      if (params.incluirInactivos) qs.set("incluirInactivos", "true");
      if (params.creadoRapido) qs.set("creadoRapido", "true");
      qs.set("incluirCosto", "true");
      return get<ProductoConUltimoCosto[]>(`/api/productos?${qs.toString()}`);
    },
    margenes: (params: { categoriaId?: number } = {}) => {
      const qs = new URLSearchParams();
      if (params.categoriaId) qs.set("categoriaId", String(params.categoriaId));
      const query = qs.toString();
      return get<{ total: number; conCosto: ProductoConCosto[] }>(`/api/productos/margenes${query ? `?${query}` : ""}`);
    },
    crear: (
      data: Omit<
        Producto,
        | "id"
        | "categoria"
        | "activo"
        | "stockActual"
        | "visibleEnWeb"
        | "disponibilidadWeb"
        | "featured"
        | "lowStock"
        | "creadoRapido"
      >
    ) => post<Producto>("/api/productos", data),
    actualizar: (
      id: number,
      data: Omit<
        Producto,
        | "id"
        | "categoria"
        | "activo"
        | "precio"
        | "stockActual"
        | "visibleEnWeb"
        | "disponibilidadWeb"
        | "featured"
        | "lowStock"
        | "creadoRapido"
      >
    ) => put<Producto>(`/api/productos/${id}`, data),
    eliminar: (id: number) => del<void>(`/api/productos/${id}`),
    actualizarVisibilidadWeb: (
      id: number,
      data: {
        visibleEnWeb?: boolean;
        disponibilidadWeb?: "disponible" | "agotado" | "proximamente";
        featured?: boolean;
        lowStock?: boolean;
      }
    ) => put<Producto>(`/api/productos/${id}/web`, data),
    agregarComponenteCombo: (id: number, componenteProductoId: number, cantidad: number) =>
      post<ProductoConCosto>(`/api/productos/${id}/combo-componentes`, { componenteProductoId, cantidad }),
    quitarComponenteCombo: (id: number, componenteId: number) =>
      del<ProductoConCosto>(`/api/productos/${id}/combo-componentes/${componenteId}`),
    // Botón "Generar automática" de la descripción corta de un combo — arma
    // el texto a partir de los componentes como punto de partida (la
    // descripción en sí queda editable a mano, ver ProductoForm).
    generarDescripcionCombo: (id: number) => post<ProductoConCosto>(`/api/productos/${id}/generar-descripcion-combo`, {}),
    categorizarMasivo: (productoIds: number[], categoriaId: number) =>
      post<{ actualizados: number }>("/api/productos/categorizar-masivo", { productoIds, categoriaId }),
    eliminarMasivo: (productoIds: number[]) =>
      post<{ eliminados: number }>("/api/productos/eliminar-masivo", { productoIds }),
    importarCsv: async (archivo: File, confirmar: boolean) => {
      const form = new FormData();
      form.append("archivo", archivo);
      form.append("confirmar", String(confirmar));
      const res = await fetch("/api/productos/importar-csv", { method: "POST", body: form });
      return manejarRespuesta<{
        previsualizacion: boolean;
        creados?: number;
        filas: FilaImportacionProductos[];
      }>(res);
    },
    // Actualiza el costo de referencia de productos que YA existen (a
    // diferencia de importarCsv, que solo crea productos nuevos) — para
    // cargar de una vez los costos del sistema anterior.
    importarCostosCsv: async (archivo: File, confirmar: boolean) => {
      const form = new FormData();
      form.append("archivo", archivo);
      form.append("confirmar", String(confirmar));
      const res = await fetch("/api/productos/importar-costos-csv", { method: "POST", body: form });
      return manejarRespuesta<{
        previsualizacion: boolean;
        actualizados?: number;
        filas: FilaImportacionCosto[];
      }>(res);
    },
    // Combos: carga rápida pegando texto (ver server/lib/combosTexto.ts) —
    // mismo patrón previsualizar/confirmar.
    importarTextoCombos: (texto: string, confirmar: boolean) =>
      post<{ previsualizacion: boolean; creados?: number; lineas: LineaComboParseada[] }>("/api/productos/combos/importar-texto", {
        texto,
        confirmar,
      }),
  },
  precios: {
    cambiarIndividual: (data: {
      productoId: number;
      precioNuevo: number;
      usuarioId: number;
      clave?: string;
      motivoAutorizacion?: string;
    }) => post<Producto>("/api/precios/individual", data),
    masivoCategoria: (data: {
      categoriaId: number;
      tipo: "porcentaje" | "monto_fijo";
      valor: number;
      usuarioId: number;
      confirmar: boolean;
    }) =>
      post<{
        previsualizacion: boolean;
        cambios: { productoId: number; plu: string; descripcion: string; precioActual: number; precioNuevo: number }[];
      }>("/api/precios/masivo-categoria", data),
    masivoCsv: async (archivo: File, usuarioId: number, confirmar: boolean) => {
      const form = new FormData();
      form.append("archivo", archivo);
      form.append("usuarioId", String(usuarioId));
      form.append("confirmar", String(confirmar));
      const res = await fetch("/api/precios/masivo-csv", { method: "POST", body: form });
      return manejarRespuesta<{
        previsualizacion: boolean;
        aplicados?: number;
        filas: {
          fila: number;
          plu: string;
          precioNuevo: number | null;
          productoId: number | null;
          descripcion: string | null;
          precioActual: number | null;
          error: string | null;
        }[];
      }>(res);
    },
  },
  historial: {
    listar: (productoId?: number) =>
      get<HistorialEntrada[]>(`/api/historial${productoId ? `?productoId=${productoId}` : ""}`),
  },
  proveedores: {
    listar: () => get<Proveedor[]>("/api/proveedores"),
    crear: (data: { nombre: string; contacto?: string | null }) =>
      post<Proveedor>("/api/proveedores", data),
  },
  comunas: {
    listar: () => get<Comuna[]>("/api/comunas"),
    crear: (data: { nombre: string; costoEnvio: number; ordenDespacho?: number | null }) =>
      post<Comuna>("/api/comunas", data),
    actualizar: (id: number, data: { nombre: string; costoEnvio: number; ordenDespacho?: number | null }) =>
      put<Comuna>(`/api/comunas/${id}`, data),
    eliminar: (id: number) => del<void>(`/api/comunas/${id}`),
  },
  cortes: {
    listar: () => get<CorteOpcion[]>("/api/cortes"),
    crear: (data: { familia: string; nombre: string; orden?: number }) =>
      post<CorteOpcion>("/api/cortes", data),
    actualizar: (id: number, data: { familia: string; nombre: string; orden?: number }) =>
      put<CorteOpcion>(`/api/cortes/${id}`, data),
    eliminar: (id: number) => del<void>(`/api/cortes/${id}`),
  },
  pedidosWeb: {
    listar: (estado?: "pendiente" | "atendido" | "anulado") =>
      get<PedidoWeb[]>(`/api/pedidos-web${estado ? `?estado=${estado}` : ""}`),
    obtener: (id: number) => get<PedidoWeb>(`/api/pedidos-web/${id}`),
    anular: (id: number, usuarioId: number, clave: string, motivo: string) =>
      put<PedidoWeb>(`/api/pedidos-web/${id}/anular`, { usuarioId, clave, motivo }),
    aplicarDescuento: (
      id: number,
      usuarioId: number,
      descuento: { descuentoTipo: "porcentaje" | "monto"; descuentoValor: number; descuentoMotivo: string | null } | null
    ) =>
      put<PedidoWeb>(`/api/pedidos-web/${id}/descuento`, {
        usuarioId,
        descuentoTipo: descuento?.descuentoTipo ?? null,
        descuentoValor: descuento?.descuentoValor ?? null,
        descuentoMotivo: descuento?.descuentoMotivo ?? null,
      }),
    agregarRegalo: (id: number, usuarioId: number, productoId: number, cantidad: number) =>
      post<PedidoWeb>(`/api/pedidos-web/${id}/regalos`, { usuarioId, productoId, cantidad }),
    quitarRegalo: (id: number, regaloId: number, usuarioId: number) =>
      delConBody<PedidoWeb>(`/api/pedidos-web/${id}/regalos/${regaloId}`, { usuarioId }),
    editar: (
      id: number,
      usuarioId: number,
      cambios: { medioPago?: string | null; comunaNombre?: string | null; costoEnvio?: number | null }
    ) => put<PedidoWeb>(`/api/pedidos-web/${id}/editar`, { usuarioId, ...cambios }),
    quitarItem: (id: number, indice: number, usuarioId: number) =>
      delConBody<PedidoWeb>(`/api/pedidos-web/${id}/items/${indice}`, { usuarioId }),
    editarItem: (
      id: number,
      indice: number,
      usuarioId: number,
      cambios: { cantidad?: number; instrucciones?: string | null }
    ) => put<PedidoWeb>(`/api/pedidos-web/${id}/items/${indice}`, { usuarioId, ...cambios }),
    agregarItem: (
      id: number,
      usuarioId: number,
      productoId: number,
      cantidad: number,
      instrucciones?: string | null
    ) => post<PedidoWeb>(`/api/pedidos-web/${id}/items`, { usuarioId, productoId, cantidad, instrucciones }),
    sincronizar: () => post<{ nuevos: number }>("/api/pedidos-web/sincronizar", {}),
  },
  inventario: {
    stock: (soloBajo = false, categoriaId?: number, buscar?: string) => {
      const qs = new URLSearchParams();
      if (soloBajo) qs.set("bajo", "true");
      if (categoriaId) qs.set("categoriaId", String(categoriaId));
      if (buscar) qs.set("buscar", buscar);
      const query = qs.toString();
      return get<ProductoConStock[]>(`/api/inventario/stock${query ? `?${query}` : ""}`);
    },
    reiniciarPreview: (alcance: "global" | "categoria", categoriaId?: number) => {
      const qs = new URLSearchParams({ alcance });
      if (categoriaId) qs.set("categoriaId", String(categoriaId));
      return get<{ cantidadProductos: number }>(`/api/inventario/reiniciar/preview?${qs.toString()}`);
    },
    reiniciar: (data: {
      alcance: "global" | "categoria";
      categoriaId?: number;
      motivo: string;
      usuarioId: number;
      clave: string;
    }) => post<ReinicioInventario>("/api/inventario/reiniciar", data),
    entrada: (data: {
      productoId: number;
      cantidad: number;
      motivo: "compra" | "ajuste";
      proveedorId?: number | null;
      costoUnitario?: number | null;
      numeroFactura?: string | null;
      usuarioId: number;
    }) => post<Producto>("/api/inventario/entrada", data),
    salida: (data: {
      productoId: number;
      cantidad: number;
      motivo: "venta" | "descarte" | "ajuste";
      usuarioId: number;
    }) => post<Producto>("/api/inventario/salida", data),
    movimientos: (params: { productoId?: number; tipo?: "entrada" | "salida"; numeroFactura?: string } = {}) => {
      const qs = new URLSearchParams();
      if (params.productoId) qs.set("productoId", String(params.productoId));
      if (params.tipo) qs.set("tipo", params.tipo);
      if (params.numeroFactura) qs.set("numeroFactura", params.numeroFactura);
      const query = qs.toString();
      return get<MovimientoInventario[]>(`/api/inventario/movimientos${query ? `?${query}` : ""}`);
    },
    entradaFactura: (data: {
      proveedorId: number;
      numeroFactura: string;
      fecha?: string;
      usuarioId: number;
      lineas: { productoId: number; cantidad: number; costoUnitario: number; umbralStockBajo?: number | null }[];
    }) => post<{ movimientos: MovimientoInventario[] }>("/api/inventario/entrada-factura", data),
    facturas: (params: { desde?: string; hasta?: string } = {}) => {
      const qs = new URLSearchParams();
      if (params.desde) qs.set("desde", params.desde);
      if (params.hasta) qs.set("hasta", params.hasta);
      const query = qs.toString();
      return get<FacturaAgrupada[]>(`/api/inventario/facturas${query ? `?${query}` : ""}`);
    },
    // Corrige el costo unitario de una compra ya registrada (modo "Por
    // unidad/congelados") — ver PUT /inventario/movimientos/:id/costo.
    corregirCosto: (
      movimientoId: number,
      data: { costoNuevo: number; usuarioId: number; motivo: string; clave: string }
    ) =>
      put<{ id: number; movimientoId: number; costoAnterior: number; costoNuevo: number }>(
        `/api/inventario/movimientos/${movimientoId}/costo`,
        data
      ),
  },
  reportes: {
    inventario: (desde?: string, hasta?: string) => {
      const qs = new URLSearchParams();
      if (desde) qs.set("desde", desde);
      if (hasta) qs.set("hasta", hasta);
      const query = qs.toString();
      return get<ReporteInventario>(`/api/reportes/inventario${query ? `?${query}` : ""}`);
    },
    precios: (desde?: string, hasta?: string) => {
      const qs = new URLSearchParams();
      if (desde) qs.set("desde", desde);
      if (hasta) qs.set("hasta", hasta);
      const query = qs.toString();
      return get<ReportePrecios>(`/api/reportes/precios${query ? `?${query}` : ""}`);
    },
    ventas: (desde?: string, hasta?: string) => {
      const qs = new URLSearchParams();
      if (desde) qs.set("desde", desde);
      if (hasta) qs.set("hasta", hasta);
      const query = qs.toString();
      return get<ReporteVentas>(`/api/reportes/ventas${query ? `?${query}` : ""}`);
    },
    despachos: (desde?: string, hasta?: string) => {
      const qs = new URLSearchParams();
      if (desde) qs.set("desde", desde);
      if (hasta) qs.set("hasta", hasta);
      const query = qs.toString();
      return get<ReporteDespachos>(`/api/reportes/despachos${query ? `?${query}` : ""}`);
    },
    utilidad: (desde?: string, hasta?: string) => {
      const qs = new URLSearchParams();
      if (desde) qs.set("desde", desde);
      if (hasta) qs.set("hasta", hasta);
      const query = qs.toString();
      return get<ReporteUtilidad>(`/api/reportes/utilidad${query ? `?${query}` : ""}`);
    },
  },
  caja: {
    estadoClave: () => get<{ configurada: boolean }>("/api/caja/clave-supervisor/estado"),
    configurarClave: (data: { claveActual?: string; claveNueva: string }) =>
      post<void>("/api/caja/clave-supervisor", data),
    verificarClave: (clave: string) =>
      post<{ valida: boolean }>("/api/caja/clave-supervisor/verificar", { clave }),
    sesionActual: () => get<SesionCaja | null>("/api/caja/sesiones/actual"),
    sesiones: () => get<SesionCaja[]>("/api/caja/sesiones"),
    fondoSugerido: () => get<{ fondoSugerido: number | null }>("/api/caja/sesiones/fondo-sugerido"),
    abrirSesion: (data: {
      fondoFijoInicial: number;
      usuarioId: number;
      clave?: string;
      motivoAjusteFondo?: string;
      usuarioAutorizoId?: number;
    }) => post<SesionCaja>("/api/caja/sesiones", data),
    resumenSesion: (id: number) => get<ResumenSesion>(`/api/caja/sesiones/${id}/resumen`),
    cerrarSesion: (
      id: number,
      data: {
        efectivoContado: number;
        usuarioId: number;
        desgloseEfectivo?: DesgloseEfectivo;
        totalTerminalTarjetas?: number;
        observacionesCierre?: string;
      }
    ) => post<ResumenSesion>(`/api/caja/sesiones/${id}/cerrar`, data),
    ventasAbiertasDeSesion: (id: number) => get<Venta[]>(`/api/caja/sesiones/${id}/ventas-abiertas`),
    dividirSesion: (id: number, data: { corte: string; usuarioId: number; clave: string }) =>
      post<{ sesionAnterior: ResumenSesion; sesionActual: ResumenSesion }>(`/api/caja/sesiones/${id}/dividir`, data),
    registrarRetiro: (
      sesionId: number,
      data: {
        tipo: "retiro" | "ingreso";
        monto: number;
        motivo: string;
        usuarioId: number;
        clave: string;
        esDepositoBanco?: boolean;
      }
    ) => post<RetiroCaja>(`/api/caja/sesiones/${sesionId}/retiros`, data),
    registrarAjusteCuadratura: (
      sesionId: number,
      data: {
        medio: "efectivo" | "tarjeta";
        direccion: "suma" | "resta";
        monto: number;
        motivo: string;
        usuarioId: number;
        clave: string;
      }
    ) => post<AjusteCuadratura>(`/api/caja/sesiones/${sesionId}/ajustes-cuadratura`, data),
    cuadratura: (desde: string, hasta: string) =>
      get<Cuadratura>(`/api/caja/cuadratura?desde=${desde}&hasta=${hasta}`),
    ventaAbierta: () => get<Venta | null>("/api/caja/ventas/abierta"),
    ventasAbiertas: () => get<Venta[]>("/api/caja/ventas/abiertas"),
    obtenerVenta: (id: number) => get<Venta>(`/api/caja/ventas/${id}`),
    buscarVentas: (
      params: { desde?: string; hasta?: string; ventaId?: number; sesionCajaId?: number; limit?: number } = {}
    ) => {
      const qs = new URLSearchParams();
      if (params.desde) qs.set("desde", params.desde);
      if (params.hasta) qs.set("hasta", params.hasta);
      if (params.ventaId) qs.set("ventaId", String(params.ventaId));
      if (params.sesionCajaId) qs.set("sesionCajaId", String(params.sesionCajaId));
      if (params.limit) qs.set("limit", String(params.limit));
      const query = qs.toString();
      return get<Venta[]>(`/api/caja/ventas${query ? `?${query}` : ""}`);
    },
    crearVenta: (usuarioId: number, auxiliar?: boolean) =>
      post<Venta>("/api/caja/ventas", { usuarioId, auxiliar }),
    crearVentaDesdePedidoWeb: (pedidoId: number, usuarioId: number) =>
      post<Venta>(`/api/caja/ventas/desde-pedido-web/${pedidoId}`, { usuarioId }),
    ventaMayoristaAbierta: (usuarioId: number) =>
      get<Venta | null>(`/api/caja/ventas/mayorista/abierta?usuarioId=${usuarioId}`),
    crearVentaMayorista: (usuarioId: number) => post<Venta>("/api/caja/ventas/mayorista", { usuarioId }),
    agregarItemMayorista: (
      ventaId: number,
      data: {
        usuarioId: number;
        productoId?: number;
        productoNuevo?: { descripcion: string; categoriaId: number; flagBalanza?: "NORMAL" | "PESABLE" };
        cantidad: number;
        precioNetoUnitario: number;
        origen: "sala_venta" | "camara";
        cajaCamaraId?: number;
      }
    ) => post<Venta>(`/api/caja/ventas/${ventaId}/items/mayorista`, data),
    agregarItem: (ventaId: number, data: { productoId: number; cantidad: number }) =>
      post<Venta>(`/api/caja/ventas/${ventaId}/items`, data),
    escanearCodigo: (ventaId: number, codigo: string) =>
      post<Venta>(`/api/caja/ventas/${ventaId}/items/escanear`, { codigo }),
    crearProductoRapido: (
      ventaId: number,
      data: { codigo: string; descripcion: string; precio: number; categoriaId: number }
    ) => post<Venta>(`/api/caja/ventas/${ventaId}/items/crear-rapido`, data),
    anularItem: (
      ventaId: number,
      itemId: number,
      data: { clave: string; usuarioId: number; motivo?: string }
    ) => delConBody<Venta>(`/api/caja/ventas/${ventaId}/items/${itemId}`, data),
    agregarPago: (
      ventaId: number,
      data: {
        medio: MedioPago;
        monto: number;
        clienteId?: number;
        montoEntregado?: number;
        // Solo aplica con medio "transferencia" — ver checkbox en
        // PuntoDeVenta.tsx y el comentario en agregarPagoSchema (server).
        transferenciaPendiente?: boolean;
      }
    ) => post<Venta>(`/api/caja/ventas/${ventaId}/pagos`, data),
    quitarPago: (ventaId: number, pagoId: number) =>
      del<Venta>(`/api/caja/ventas/${ventaId}/pagos/${pagoId}`),
    confirmarVenta: (ventaId: number, usuarioId: number) =>
      post<Venta>(`/api/caja/ventas/${ventaId}/confirmar`, { usuarioId }),
    cancelarVenta: (ventaId: number, data: { clave: string; usuarioId: number; motivo?: string }) =>
      post<Venta>(`/api/caja/ventas/${ventaId}/cancelar`, data),
    creditosPendientes: (medio?: "credito" | "transferencia" | "pedido_web" | "mayorista", clienteId?: number) => {
      const qs = new URLSearchParams();
      if (medio) qs.set("medio", medio);
      if (clienteId) qs.set("clienteId", String(clienteId));
      const query = qs.toString();
      return get<PagoVenta[]>(`/api/caja/creditos-pendientes${query ? `?${query}` : ""}`);
    },
    cobrarCredito: (pagoId: number, data: { medioCobro: MedioCobro; usuarioId: number }) =>
      post<PagoVenta>(`/api/caja/creditos/${pagoId}/cobrar`, data),
    condonarCredito: (pagoId: number, data: { usuarioId: number; motivo: string; clave: string }) =>
      post<PagoVenta>(`/api/caja/creditos/${pagoId}/condonar`, data),
    actualizarComentario: (ventaId: number, comentario: string | null) =>
      put<Venta>(`/api/caja/ventas/${ventaId}/comentario`, { comentario }),
    actualizarDespacho: (ventaId: number, data: { esDespacho: boolean; comunaId?: number | null }) =>
      put<Venta>(`/api/caja/ventas/${ventaId}/despacho`, data),
    actualizarDescuento: (ventaId: number, data: { tipo: "porcentaje" | "monto_fijo" | null; valor: number | null }) =>
      put<Venta>(`/api/caja/ventas/${ventaId}/descuento`, data),
    actualizarDescuentoItem: (
      ventaId: number,
      itemId: number,
      data: { tipo: "porcentaje" | "monto_fijo" | null; valor: number | null }
    ) => put<Venta>(`/api/caja/ventas/${ventaId}/items/${itemId}/descuento`, data),
    anulaciones: (params: { desde?: string; hasta?: string }) => {
      const query = new URLSearchParams();
      if (params.desde) query.set("desde", params.desde);
      if (params.hasta) query.set("hasta", params.hasta);
      return get<ReporteAnulaciones>(`/api/caja/anulaciones?${query.toString()}`);
    },
  },
  configuracion: {
    estadoIA: () => get<{ configurada: boolean }>("/api/configuracion/ia/estado"),
    guardarClaveIA: (claveApiAnthropic: string) =>
      post<void>("/api/configuracion/ia", { claveApiAnthropic }),
    direccionRed: () => get<{ direcciones: string[]; puerto: number }>("/api/configuracion/direccion-red"),
    estadoRespaldo: () => get<EstadoRespaldo>("/api/configuracion/respaldo"),
    guardarRutaUsbRespaldo: (rutaUsb: string | null) =>
      put<void>("/api/configuracion/respaldo/ruta-usb", { rutaUsb }),
    respaldarAhora: () => post<ResultadoRespaldo>("/api/configuracion/respaldo/ahora", {}),
    estadoSyncWeb: () =>
      get<{ configurada: boolean; webSyncUrl: string | null }>("/api/configuracion/sync-web/estado"),
    guardarSyncWeb: (data: { webSyncUrl: string; syncApiKey: string }) =>
      post<void>("/api/configuracion/sync-web", data),
  },
  clientes: {
    buscar: (texto: string) => get<Cliente[]>(`/api/clientes?buscar=${encodeURIComponent(texto)}`),
    listar: () => get<Cliente[]>("/api/clientes"),
    obtener: (id: number) => get<Cliente>(`/api/clientes/${id}`),
    crear: (data: { nombre: string; telefono?: string | null; rut?: string | null; notas?: string | null }) =>
      post<Cliente>("/api/clientes", data),
    actualizar: (
      id: number,
      data: { nombre: string; telefono?: string | null; rut?: string | null; notas?: string | null }
    ) => put<Cliente>(`/api/clientes/${id}`, data),
    eliminar: (id: number) => del<void>(`/api/clientes/${id}`),
    estadoCuenta: (id: number) => get<EstadoCuentaCliente>(`/api/clientes/${id}/estado-cuenta`),
  },
  avisos: {
    obtener: () => get<AvisosCriticos>("/api/avisos"),
  },
  whatsapp: {
    obtenerConfiguracion: () => get<{ numeroDueno: string | null }>("/api/whatsapp/configuracion"),
    guardarConfiguracion: (numeroDueno: string) =>
      post<{ numeroDueno: string | null }>("/api/whatsapp/configuracion", { numeroDueno }),
    resumenPendiente: () =>
      get<{ pendiente: boolean; mensaje?: string; numeroDueno?: string }>("/api/whatsapp/resumen-pendiente"),
  },
  asistente: {
    enviarMensaje: (mensaje: string, historial: unknown[]) =>
      post<RespuestaAsistente>("/api/asistente/mensaje", { mensaje, historial }, 60000),
    resolverPropuesta: (historial: unknown[], toolUseId: string, resultado: string) =>
      post<{ historial: unknown[] }>("/api/asistente/resolver", { historial, toolUseId, resultado }),
  },
  balanza: {
    configuracion: () => get<ConfiguracionBalanza>("/api/balanza/configuracion"),
    guardarConfiguracion: (data: { ip1: string; ip2: string; puerto: number }) =>
      post<ConfiguracionBalanza>("/api/balanza/configuracion", data),
    // Límite de tiempo propio, más alto que el genérico de post(): el
    // servidor intenta conectarse a 2 balanzas, dos pasadas cada una
    // (Add + Update), con hasta 20s de espera por intento — hasta 80s en
    // el peor caso si una balanza está apagada o no responde. Con el
    // límite genérico (15s) el aviso de "el programa no respondió a
    // tiempo" saltaba igual, aunque el servidor sí terminaba bien poco
    // después, ocultando el resultado real (incluido el detalle de qué
    // se envió a cada producto).
    actualizar: () => post<ResultadoActualizarBalanza>("/api/balanza/actualizar", {}, 90000),
  },
  gastos: {
    listar: (params: { desde?: string; hasta?: string; categoria?: string; soloNegocio?: boolean } = {}) => {
      const qs = new URLSearchParams();
      if (params.desde) qs.set("desde", params.desde);
      if (params.hasta) qs.set("hasta", params.hasta);
      if (params.categoria) qs.set("categoria", params.categoria);
      if (params.soloNegocio) qs.set("soloNegocio", "true");
      const query = qs.toString();
      return get<Gasto[]>(`/api/gastos${query ? `?${query}` : ""}`);
    },
    reporte: (desde?: string, hasta?: string, soloNegocio?: boolean) => {
      const qs = new URLSearchParams();
      if (desde) qs.set("desde", desde);
      if (hasta) qs.set("hasta", hasta);
      if (soloNegocio) qs.set("soloNegocio", "true");
      const query = qs.toString();
      return get<ReporteGastos>(`/api/gastos/reporte${query ? `?${query}` : ""}`);
    },
    crear: (data: {
      fecha?: string;
      categoria: string;
      concepto?: string;
      descripcion: string;
      monto: number;
      medioPago?: MedioPagoGasto;
      esGastoNegocio?: boolean;
      usuarioId: number;
    }) => post<Gasto>("/api/gastos", data),
    eliminar: (id: number) => del<void>(`/api/gastos/${id}`),
    categorias: (incluirInactivas = false) =>
      get<CategoriaGasto[]>(`/api/gastos/categorias${incluirInactivas ? "?incluirInactivas=true" : ""}`),
    crearCategoria: (nombre: string) => post<CategoriaGasto>("/api/gastos/categorias", { nombre }),
    desactivarCategoria: (id: number) => put<CategoriaGasto>(`/api/gastos/categorias/${id}/desactivar`, {}),
  },
  camara: {
    entradaLote: (data: {
      productoId: number;
      familia: FamiliaCamara;
      procedencia?: ProcedenciaCamara;
      cantidadCajas: number;
      pesoTotalKg?: number;
      pesoIndividualKg?: number;
      costoNetoKg: number;
      usuarioId: number;
    }) => post<CajaCamara[]>("/api/camara/cajas", data),
    entradaFactura: (data: {
      proveedorId: number;
      numeroFactura: string;
      fecha?: string;
      usuarioId: number;
      lineas: {
        productoId: number;
        familia: FamiliaCamara;
        procedencia?: ProcedenciaCamara;
        cantidadCajas: number;
        pesoTotalKg?: number;
        pesoIndividualKg?: number;
        costoNetoKg: number;
      }[];
      confirmarDuplicado?: boolean;
    }) => post<{ cajas: CajaCamara[] }>("/api/camara/cajas/factura", data),
    // De solo lectura — se llama ANTES de guardar (al elegir proveedor o
    // salir del campo N° de factura) para avisar de entrada si esa factura
    // ya se cargó antes, sin esperar a que el guardado la rechace.
    verificarDuplicadoFactura: (proveedorId: number, numeroFactura: string) => {
      const qs = new URLSearchParams({ proveedorId: String(proveedorId), numeroFactura });
      return get<{
        duplicado: boolean;
        lotes: { id: number; producto: string; cantidadCajas: number; pesoTotalKg: number; fechaIngreso: string }[];
      }>(`/api/camara/cajas/factura/verificar-duplicado?${qs.toString()}`);
    },
    obtenerCaja: (id: number) => get<CajaCamara>(`/api/camara/cajas/${id}`),
    avisoFifo: (cajaId: number) => get<AvisoFifoCamara>(`/api/camara/cajas/${cajaId}/fifo`),
    // Desde la pantalla de Salida de cámara, la salida se manda con
    // web/src/lib/colaOffline.ts (ejecutarOEncolar) en vez de este método —
    // necesita una clave de idempotencia para poder reintentarse sola sin
    // duplicar si el celular se queda sin conexión a mitad de camino (ver
    // "Modo sin conexión del celular" en CLAUDE.md). Este método directo
    // se mantiene para el otro llamador legítimo: confirmar una propuesta
    // del Asistente de IA, que siempre corre con conexión (no pasa por el
    // flujo de escaneo del celular).
    salida: (
      cajaId: number,
      data: {
        destino: DestinoSalidaCamara;
        pesoKg?: number;
        motivo?: string;
        usuarioId: number;
        version: number;
        mayorista?: { clienteNombre?: string; precioTotal: number; estadoPago: "pagado" | "pendiente" };
      }
    ) => post<ResultadoSalidaCamara>(`/api/camara/cajas/${cajaId}/salida`, data),
    mayoristas: (params: { desde?: string; hasta?: string; estadoPago?: string } = {}) => {
      const qs = new URLSearchParams();
      if (params.desde) qs.set("desde", params.desde);
      if (params.hasta) qs.set("hasta", params.hasta);
      if (params.estadoPago) qs.set("estadoPago", params.estadoPago);
      const query = qs.toString();
      return get<SalidaMayorista[]>(`/api/camara/mayoristas${query ? `?${query}` : ""}`);
    },
    marcarEstadoPagoMayorista: (id: number, estadoPago: "pagado" | "pendiente", usuarioId: number) =>
      put<SalidaMayorista>(`/api/camara/mayoristas/${id}/estado-pago`, { estadoPago, usuarioId }),
    editarMayorista: (
      id: number,
      data: { usuarioId: number; clienteNombre?: string | null; precioTotal: number; observaciones?: string | null }
    ) => put<SalidaMayorista>(`/api/camara/mayoristas/${id}`, data),
    anularMayorista: (id: number, data: { usuarioId: number; motivo: string; clave: string }) =>
      post<{ caja: CajaCamara; salida: SalidaMayorista }>(`/api/camara/mayoristas/${id}/anular`, data),
    cajas: (params: { estado?: string; desde?: string; hasta?: string } = {}) => {
      const qs = new URLSearchParams();
      if (params.estado) qs.set("estado", params.estado);
      if (params.desde) qs.set("desde", params.desde);
      if (params.hasta) qs.set("hasta", params.hasta);
      const query = qs.toString();
      return get<CajaCamara[]>(`/api/camara/cajas${query ? `?${query}` : ""}`);
    },
    anularEntrada: (cajaId: number, usuarioId: number, clave: string, motivo: string) =>
      post<ResultadoAjusteCamara>(`/api/camara/cajas/${cajaId}/anular-entrada`, { usuarioId, clave, motivo }),
    lotes: (params: { desde?: string; hasta?: string } = {}) => {
      const qs = new URLSearchParams();
      if (params.desde) qs.set("desde", params.desde);
      if (params.hasta) qs.set("hasta", params.hasta);
      const query = qs.toString();
      return get<LoteCamara[]>(`/api/camara/lotes${query ? `?${query}` : ""}`);
    },
    obtenerLote: (id: number) => get<LoteCamara>(`/api/camara/lotes/${id}`),
    corregirLote: (
      id: number,
      data: {
        productoId: number;
        familia: FamiliaCamara;
        procedencia?: ProcedenciaCamara;
        pesoTotalKg: number;
        costoNetoKg: number;
        usuarioId: number;
        motivo: string;
        clave: string;
      }
    ) => put<{ lote: LoteCamara; cajas: CajaCamara[] }>(`/api/camara/lotes/${id}`, data),
    anularLote: (id: number, usuarioId: number, clave: string, motivo: string) =>
      post<{ cajas: CajaCamara[] }>(`/api/camara/lotes/${id}/anular`, { usuarioId, clave, motivo }),
    existencias: (params: { desde?: string; hasta?: string } = {}) => {
      const qs = new URLSearchParams();
      if (params.desde) qs.set("desde", params.desde);
      if (params.hasta) qs.set("hasta", params.hasta);
      const query = qs.toString();
      return get<ExistenciasCamara>(`/api/camara/existencias${query ? `?${query}` : ""}`);
    },
    reporteSalidas: (params: { desde?: string; hasta?: string } = {}) => {
      const qs = new URLSearchParams();
      if (params.desde) qs.set("desde", params.desde);
      if (params.hasta) qs.set("hasta", params.hasta);
      const query = qs.toString();
      return get<ReporteSalidasCamara>(`/api/camara/reporte-salidas${query ? `?${query}` : ""}`);
    },
    // Resolver un ajuste pendiente ("confirmar-falta"/"encontrada") también
    // pasa por ejecutarOEncolar en vez de un método acá, mismo motivo que
    // la salida.
    abrirSesionInventario: (usuarioId: number) =>
      post<SesionInventarioCamara>("/api/camara/inventario/sesiones", { usuarioId }),
    sesionesInventario: (params: { estado?: string } = {}) => {
      const qs = new URLSearchParams();
      if (params.estado) qs.set("estado", params.estado);
      const query = qs.toString();
      return get<SesionInventarioCamara[]>(`/api/camara/inventario/sesiones${query ? `?${query}` : ""}`);
    },
    detalleSesionInventario: (id: number) =>
      get<DetalleSesionInventarioCamara>(`/api/camara/inventario/sesiones/${id}`),
    escanearInventario: (sesionId: number, data: { codigo: string; usuarioId: number }) =>
      post<ResultadoEscaneoInventarioCamara>(`/api/camara/inventario/sesiones/${sesionId}/escanear`, data),
    cerrarSesionInventario: (sesionId: number, data: { usuarioId: number; observaciones?: string }) =>
      post<ResultadoCierreSesionCamara>(`/api/camara/inventario/sesiones/${sesionId}/cerrar`, data),
    previsualizarImportacion: (json: string) =>
      post<PrevisualizacionImportacionCamara>("/api/camara/importar-prototipo/previsualizar", { json }),
    confirmarImportacion: (data: { json: string; usuarioId: number; mapeo: { clave: string; productoId: number | null }[] }) =>
      post<ResultadoImportacionCamara>("/api/camara/importar-prototipo/confirmar", data),
  },
  charcuteria: {
    businessUnits: () => get<BusinessUnit[]>("/api/charcuteria/business-units"),
    obtenerConfiguracion: () => get<{ id: number; umbralVencimientoDias: number }>("/api/charcuteria/configuracion"),
    guardarConfiguracion: (umbralVencimientoDias: number) =>
      put<{ id: number; umbralVencimientoDias: number }>("/api/charcuteria/configuracion", { umbralVencimientoDias }),
    cambiarRol: (usuarioId: number, clave: string, rol: "admin" | "produccion" | "caja") =>
      put<Usuario>(`/api/charcuteria/usuarios/${usuarioId}/rol`, { clave, rol }),
    establecerClavePersonal: (usuarioId: number, claveNueva: string) =>
      put<void>(`/api/charcuteria/usuarios/${usuarioId}/clave-personal`, { claveNueva }),
    // Gate de entrada a las secciones sensibles (Configuración, Roles,
    // Costo y margen) — ver SeccionProtegidaCharcuteria.
    verificarClaveSensible: (clave: string) => post<void>("/api/charcuteria/verificar-clave-sensible", { clave }),

    items: {
      listar: (params: { tipoItem?: TipoItemCharcuteria; buscar?: string; incluirInactivos?: boolean } = {}) => {
        const qs = new URLSearchParams();
        if (params.tipoItem) qs.set("tipoItem", params.tipoItem);
        if (params.buscar) qs.set("buscar", params.buscar);
        if (params.incluirInactivos) qs.set("incluirInactivos", "true");
        const query = qs.toString();
        return get<ItemCharcuteria[]>(`/api/charcuteria/items${query ? `?${query}` : ""}`);
      },
      obtener: (id: number) => get<ItemCharcuteria>(`/api/charcuteria/items/${id}`),
      crear: (data: {
        usuarioId: number;
        codigo: string;
        nombre: string;
        tipoItem: TipoItemCharcuteria;
        unidadMedida?: "gramos" | "unidad";
        costoReferencia?: number | null;
        ingredientes?: string | null;
        alergenos?: string | null;
        condicionesConservacion?: string | null;
        vidaUtilDias?: number | null;
        sellosAltoEnTexto?: string | null;
        formatoGramos?: number | null;
        productoElaboradoId?: number | null;
        linea?: "tabla" | "fiestas" | null;
        categoria?: string | null;
        precioVenta?: number;
        productoExistenteId?: number | null;
      }) => post<ItemCharcuteria>("/api/charcuteria/items", data),
      editar: (id: number, data: Record<string, unknown> & { usuarioId: number }) =>
        put<ItemCharcuteria>(`/api/charcuteria/items/${id}`, data),
      eliminar: (id: number) => del<void>(`/api/charcuteria/items/${id}`),
      ajustarStock: (id: number, data: { tipo: "entrada" | "salida"; cantidad: number; usuarioId: number }) =>
        post<ItemCharcuteria>(`/api/charcuteria/items/${id}/ajuste-stock`, data),
    },
    // Productos de carnicería que se pueden vincular como espejo de un SKU
    // nuevo (ej. el Pastrami que ya existía antes de este módulo) — para
    // no duplicarlos, ver POST /items con productoExistenteId.
    productosVinculables: (buscar: string) =>
      get<Producto[]>(`/api/charcuteria/productos-vinculables?buscar=${encodeURIComponent(buscar)}`),

    recetas: {
      listar: (params: { productoElaboradoId?: number; soloActivas?: boolean } = {}) => {
        const qs = new URLSearchParams();
        if (params.productoElaboradoId) qs.set("productoElaboradoId", String(params.productoElaboradoId));
        if (params.soloActivas) qs.set("soloActivas", "true");
        const query = qs.toString();
        return get<Receta[]>(`/api/charcuteria/recetas${query ? `?${query}` : ""}`);
      },
      obtener: (id: number) => get<Receta>(`/api/charcuteria/recetas/${id}`),
      crear: (data: {
        usuarioId: number;
        productoElaboradoId: number;
        rendimientoEsperadoPct: number;
        dosisSalesCurantesPorKg?: number | null;
        parametrosProceso?: string | null;
        notas?: string | null;
        ingredientes: { itemId: number; cantidadPorLoteBase: number; unidad: "gramos" | "unidad" }[];
      }) => post<Receta>("/api/charcuteria/recetas", data),
      // Importa el archivo JSON exportado por el programa anterior — ver
      // comentario en server/routes/charcuteriaRecetas.ts para el detalle
      // de qué trae y qué se deja afuera (las "pruebas" no se importan).
      importarJson: (usuarioId: number, datos: unknown) =>
        post<ResultadoImportarRecetas>("/api/charcuteria/recetas/importar-json", { usuarioId, datos }),
    },

    transferencias: {
      listar: (itemDestinoId?: number) =>
        get<TransferenciaInterna[]>(`/api/charcuteria/transferencias${itemDestinoId ? `?itemDestinoId=${itemDestinoId}` : ""}`),
      precioSugerido: (productoOrigenId: number, itemDestinoId: number) =>
        get<{ sugerido: number | null; configurado: boolean }>(
          `/api/charcuteria/transferencias/precio-sugerido?productoOrigenId=${productoOrigenId}&itemDestinoId=${itemDestinoId}`
        ),
      crear: (data: {
        usuarioId: number;
        productoOrigenId: number;
        itemDestinoId: number;
        cantidad: number;
        precioPorKg?: number;
      }) => post<TransferenciaInterna>("/api/charcuteria/transferencias", data),
    },

    lotes: {
      listar: (estado?: EstadoLoteProduccion) => get<LoteProduccion[]>(`/api/charcuteria/lotes${estado ? `?estado=${estado}` : ""}`),
      obtener: (id: number) => get<LoteProduccion>(`/api/charcuteria/lotes/${id}`),
      crear: (usuarioId: number, recetaId: number) => post<LoteProduccion>("/api/charcuteria/lotes", { usuarioId, recetaId }),
      agregarInsumo: (
        loteId: number,
        data: { usuarioId: number; itemId: number; cantidad: number; origenTipo?: "transferencia" | "compra" }
      ) => post<LoteProduccion>(`/api/charcuteria/lotes/${loteId}/insumos`, data),
      cerrar: (
        loteId: number,
        data: {
          usuarioId: number;
          pesoSalidaKg: number;
          pesoEntradaKg?: number;
          horasManoObra?: number;
          costoHoraManoObra?: number;
          otrosCostosManuales?: number;
          parametrosRealesProceso?: string | null;
        }
      ) => put<LoteProduccion>(`/api/charcuteria/lotes/${loteId}/cerrar`, data),
      editarVencimiento: (
        loteId: number,
        data: { usuarioId: number; clave: string; vencimientoNuevo: string; motivo: string }
      ) => put<LoteProduccion>(`/api/charcuteria/lotes/${loteId}/vencimiento`, data),
      anular: (loteId: number, data: { usuarioId: number; clave: string }) =>
        put<LoteProduccion>(`/api/charcuteria/lotes/${loteId}/anular`, data),
      envasar: (
        loteId: number,
        data: {
          usuarioId: number;
          skuId: number;
          cantidadUnidadesGeneradas: number;
          pesoRealTotalUsadoG: number;
          envaseItemId?: number;
          envasesConsumidos?: number;
          etiquetaItemId?: number;
          etiquetasConsumidas?: number;
        }
      ) => post<Envasado>(`/api/charcuteria/lotes/${loteId}/envasar`, data),
      cerrarDefinitivo: (loteId: number, usuarioId: number) =>
        put<LoteProduccion>(`/api/charcuteria/lotes/${loteId}/cerrar-definitivo`, { usuarioId }),
    },

    reportes: {
      costoMargen: () => get<ReporteCostoMargenLote[]>("/api/charcuteria/reportes/costo-margen"),
      trazabilidadLote: (loteId: number) =>
        get<TrazabilidadLote>(`/api/charcuteria/reportes/trazabilidad/lote/${loteId}`),
      trazabilidadItem: (itemId: number) =>
        get<TrazabilidadItem>(`/api/charcuteria/reportes/trazabilidad/item/${itemId}`),
      trazabilidadItemCsvUrl: (itemId: number) => `/api/charcuteria/reportes/trazabilidad/item/${itemId}/csv`,
      consolidado: (desde?: string, hasta?: string) => {
        const qs = new URLSearchParams();
        if (desde) qs.set("desde", desde);
        if (hasta) qs.set("hasta", hasta);
        const query = qs.toString();
        return get<ReporteConsolidado>(`/api/charcuteria/reportes/consolidado${query ? `?${query}` : ""}`);
      },
    },
  },
};

export function formatoCLP(valor: number): string {
  return valor.toLocaleString("es-CL", { style: "currency", currency: "CLP", maximumFractionDigits: 0 });
}

// Los ítems de PedidoWeb con unidad "kg" traen la cantidad en gramos (mismo
// criterio que usa la web en su carrito) — gramos bajo 1 kg, kilos con coma
// decimal desde 1 kg.
export function formatoPeso(gramos: number): string {
  if (gramos < 1000) return `${gramos} g`;
  const kilos = gramos / 1000;
  const texto = kilos.toFixed(1).replace(".", ",").replace(",0", "");
  return `${texto} kg`;
}
