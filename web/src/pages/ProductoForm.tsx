import { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  api,
  calcularMargen,
  etiquetaFlagBalanza,
  formatoCLP,
  FAMILIAS_CAMARA,
  type Categoria,
  type FlagBalanza,
  type ProductoConCosto,
} from "../api";
import SelectorCategoria from "../components/SelectorCategoria";
import { useUsuario } from "../context/UsuarioContext";
import { manejarEnterComoTab } from "../hooks/useEnterNavigation";
import { mostrarToast } from "../lib/toast";
import ModalAlerta from "../components/ModalAlerta";

interface FormState {
  plu: string;
  descripcion: string;
  nombreCorto: string;
  marca: string;
  categoriaId: number | "";
  precio: string;
  precioMayor: string;
  flagBalanza: FlagBalanza;
  codigoBarras: string;
  contenido: string;
  capacidadPorCaja: string;
  envase: string;
  impuestoAdicional: string;
  duracion: string;
  codigoProveedor: string;
  umbralStockBajo: string;
  aplicaIvaCarne: boolean;
  costoReferencia: string;
  familiaCorte: string;
  descripcionCorta: string;
  promoPrecioUnitario: string;
  promoGramosMinimos: string;
  promoEtiqueta: string;
}

const formVacio: FormState = {
  plu: "",
  descripcion: "",
  nombreCorto: "",
  marca: "",
  categoriaId: "",
  precio: "",
  precioMayor: "",
  flagBalanza: "NORMAL",
  codigoBarras: "",
  contenido: "",
  capacidadPorCaja: "",
  envase: "",
  impuestoAdicional: "",
  duracion: "",
  codigoProveedor: "",
  umbralStockBajo: "",
  aplicaIvaCarne: false,
  costoReferencia: "",
  familiaCorte: "",
  descripcionCorta: "",
  promoPrecioUnitario: "",
  promoGramosMinimos: "",
  promoEtiqueta: "",
};

export default function ProductoForm() {
  const { id } = useParams();
  const esNuevo = !id;
  const navigate = useNavigate();
  const { usuario } = useUsuario();

  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [form, setForm] = useState<FormState>(formVacio);
  const [productoActual, setProductoActual] = useState<ProductoConCosto | null>(null);
  const [precioNuevo, setPrecioNuevo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  useEffect(() => {
    api.categorias.listar().then(setCategorias).catch((e) => setError(e.message));
  }, []);

  // Sugerencia de PLU al crear un producto nuevo (el siguiente número
  // libre) — el campo se queda editable por si este producto necesita
  // calzar con un código específico ya conocido.
  useEffect(() => {
    if (!esNuevo) return;
    api.productos
      .proximoPlu()
      .then(({ plu }) => setForm((f) => ({ ...f, plu })))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [esNuevo]);

  useEffect(() => {
    if (!id) return;
    api.productos
      .obtener(Number(id))
      .then((p) => {
        setProductoActual(p);
        setForm({
          plu: p.plu,
          descripcion: p.descripcion,
          nombreCorto: p.nombreCorto ?? "",
          marca: p.marca ?? "",
          categoriaId: p.categoriaId,
          precio: String(p.precio),
          precioMayor: p.precioMayor != null ? String(p.precioMayor) : "",
          flagBalanza: p.flagBalanza,
          codigoBarras: p.codigoBarras ?? "",
          contenido: p.contenido ?? "",
          capacidadPorCaja: p.capacidadPorCaja ?? "",
          envase: p.envase ?? "",
          impuestoAdicional: p.impuestoAdicional != null ? String(p.impuestoAdicional) : "",
          duracion: p.duracion ?? "",
          codigoProveedor: p.codigoProveedor ?? "",
          umbralStockBajo: p.umbralStockBajo != null ? String(p.umbralStockBajo) : "",
          aplicaIvaCarne: p.aplicaIvaCarne,
          costoReferencia: p.costoReferencia != null ? String(p.costoReferencia) : "",
          familiaCorte: p.familiaCorte ?? "",
          descripcionCorta: p.descripcionCorta ?? "",
          promoPrecioUnitario: p.promoPrecioUnitario != null ? String(p.promoPrecioUnitario) : "",
          promoGramosMinimos: p.promoGramosMinimos != null ? String(p.promoGramosMinimos) : "",
          promoEtiqueta: p.promoEtiqueta ?? "",
        });
      })
      .catch((e) => setError(e.message));
  }, [id]);

  function actualizarCampo<K extends keyof FormState>(campo: K, valor: FormState[K]) {
    setForm((f) => ({ ...f, [campo]: valor }));
  }

  async function guardar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMensaje(null);

    if (!form.categoriaId) {
      setError("Falta elegir una categoría");
      return;
    }

    const promoCompleta = form.promoPrecioUnitario && form.promoGramosMinimos && form.promoEtiqueta.trim();
    const promoVacia = !form.promoPrecioUnitario && !form.promoGramosMinimos && !form.promoEtiqueta.trim();
    if (!promoCompleta && !promoVacia) {
      setError("La promoción por volumen necesita los tres datos (precio, gramos mínimos y etiqueta), o ninguno");
      return;
    }

    const datosComunes = {
      plu: form.plu.trim(),
      descripcion: form.descripcion.trim(),
      nombreCorto: form.nombreCorto.trim() || null,
      marca: form.marca.trim() || null,
      categoriaId: Number(form.categoriaId),
      flagBalanza: form.flagBalanza,
      codigoBarras: form.flagBalanza === "NORMAL" ? form.codigoBarras.trim() || null : null,
      contenido: form.contenido.trim() || null,
      capacidadPorCaja: form.capacidadPorCaja.trim() || null,
      envase: form.envase.trim() || null,
      impuestoAdicional: form.impuestoAdicional ? Number(form.impuestoAdicional) : null,
      duracion: form.duracion.trim() || null,
      codigoProveedor: form.codigoProveedor.trim() || null,
      umbralStockBajo: form.umbralStockBajo ? Number(form.umbralStockBajo) : null,
      precioMayor: form.precioMayor ? Number(form.precioMayor) : null,
      aplicaIvaCarne: form.aplicaIvaCarne,
      costoReferencia: form.costoReferencia ? Number(form.costoReferencia) : null,
      familiaCorte: form.familiaCorte || null,
      descripcionCorta: form.descripcionCorta.trim() || null,
      promoPrecioUnitario: form.promoPrecioUnitario ? Number(form.promoPrecioUnitario) : null,
      promoGramosMinimos: form.promoGramosMinimos ? Number(form.promoGramosMinimos) : null,
      promoEtiqueta: form.promoEtiqueta.trim() || null,
    };

    setGuardando(true);
    try {
      if (esNuevo) {
        const precio = Number(form.precio);
        if (!precio || precio <= 0) {
          setError("El precio debe ser mayor a 0");
          setGuardando(false);
          return;
        }
        const creado = await api.productos.crear({ ...datosComunes, precio });
        mostrarToast("Producto creado", `${creado.descripcion} se agregó al catálogo.`);
        navigate(`/productos/${creado.id}`);
      } else {
        await api.productos.actualizar(Number(id), datosComunes);
        // Vuelve a pedir el producto (no solo guarda lo recién mandado) para
        // traer costoEfectivo/costoEsEstimado ya recalculados por el
        // servidor — sin esto, la tarjeta de margen de arriba se quedaba
        // mostrando el costo/margen viejo hasta recargar la página entera,
        // aunque el costo de referencia sí se hubiera guardado bien.
        const actualizado = await api.productos.obtener(Number(id));
        setProductoActual(actualizado);
        setMensaje("Datos del producto guardados");
        mostrarToast("Cambios guardados", `${datosComunes.descripcion} se actualizó.`);
      }
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  async function cambiarPrecio(e: React.FormEvent) {
    e.preventDefault();
    if (!productoActual || !usuario) return;
    setError(null);
    setMensaje(null);
    const nuevo = Number(precioNuevo);
    if (!nuevo || nuevo <= 0) {
      setError("Ingresa un precio nuevo válido");
      return;
    }
    const confirmado = window.confirm(
      `¿Cambiar el precio de "${productoActual.descripcion}" de ${formatoCLP(productoActual.precio)} a ${formatoCLP(nuevo)}?`
    );
    if (!confirmado) return;

    try {
      const actualizado = await api.precios.cambiarIndividual({
        productoId: productoActual.id,
        precioNuevo: nuevo,
        usuarioId: usuario.id,
      });
      setProductoActual({ ...productoActual, precio: actualizado.precio });
      setPrecioNuevo("");
      setMensaje("Precio actualizado");
    } catch (e) {
      setError((e as Error).message);
    }
  }

  const margenActual = productoActual ? calcularMargen(productoActual.precio, productoActual.costoEfectivo) : null;
  const margenNuevo =
    productoActual && precioNuevo && Number(precioNuevo) > 0
      ? calcularMargen(Number(precioNuevo), productoActual.costoEfectivo)
      : null;

  // Vista previa en vivo del margen mientras se escribe un costo de
  // referencia nuevo, ANTES de guardar — mismo criterio que usa el
  // servidor para "costo efectivo" (calcularCostoEfectivo en
  // server/routes/productos.ts): el costo real (ultimoCosto) manda
  // siempre que exista, el de referencia solo cuenta como respaldo. Por
  // eso, si ya hay una compra real registrada, escribir acá no mueve el
  // margen — se avisa aparte en vez de mostrar una vista previa que en
  // los hechos no se aplicaría.
  const costoReferenciaFormulario = form.costoReferencia ? Number(form.costoReferencia) : null;
  const costoEfectivoConFormulario = productoActual
    ? productoActual.ultimoCosto ?? costoReferenciaFormulario
    : null;
  const costoCambio = productoActual != null && costoEfectivoConFormulario !== productoActual.costoEfectivo;
  const margenConCostoNuevo =
    productoActual && costoCambio && costoEfectivoConFormulario
      ? calcularMargen(productoActual.precio, costoEfectivoConFormulario)
      : null;
  const costoReferenciaSinEfecto =
    productoActual != null &&
    productoActual.ultimoCosto != null &&
    costoReferenciaFormulario !== (productoActual.costoReferencia ?? null);

  return (
    <div>
      <h1>{esNuevo ? "Nuevo producto" : `Editar producto: ${productoActual?.descripcion ?? ""}`}</h1>
      {error && <ModalAlerta mensaje={error} onCerrar={() => setError(null)} />}
      {mensaje && <p className="exito">{mensaje}</p>}

      {!esNuevo && productoActual && (
        <div className="tarjeta cambio-precio panel-margen-flotante">
          <h2>Precio actual: {formatoCLP(productoActual.precio)}</h2>
          {productoActual.costoEfectivo == null && margenConCostoNuevo == null && (
            <p className="ayuda">
              Sin costo registrado — registra una entrada de compra para este producto en Inventario, o escribe un
              costo de referencia más abajo, para ver el margen (%).
            </p>
          )}
          {productoActual.costoEfectivo != null && (
            <p className="ayuda">
              Costo: {formatoCLP(productoActual.costoEfectivo)}
              {productoActual.costoEsEstimado && " (estimado — sin ninguna compra real registrada todavía)"}
            </p>
          )}
          {(margenActual != null || margenNuevo != null || margenConCostoNuevo != null) && (
            <div className="fila-inline">
              {margenActual != null && (
                <span className={`margen-destacado ${margenActual < 0 ? "margen-negativo" : ""}`}>
                  <span className="margen-etiqueta">Margen actual</span> {margenActual.toFixed(2)}%
                </span>
              )}
              {margenNuevo != null && (
                <>
                  →
                  <span className={`margen-destacado ${margenNuevo < 0 ? "margen-negativo" : ""}`}>
                    <span className="margen-etiqueta">Con el precio nuevo</span> {margenNuevo.toFixed(2)}%
                  </span>
                </>
              )}
              {margenConCostoNuevo != null && (
                <>
                  →
                  <span className={`margen-destacado ${margenConCostoNuevo < 0 ? "margen-negativo" : ""}`}>
                    <span className="margen-etiqueta">Con el costo de referencia nuevo</span>{" "}
                    {margenConCostoNuevo.toFixed(2)}%
                  </span>
                </>
              )}
            </div>
          )}
          {costoReferenciaSinEfecto && (
            <p className="ayuda">
              Ese costo de referencia no cambia el margen de arriba mientras siga existiendo una compra real
              registrada ({formatoCLP(productoActual.ultimoCosto!)}) — igual se guarda, por si en algún momento esa
              compra deja de ser la más reciente.
            </p>
          )}
          <form onSubmit={cambiarPrecio} onKeyDown={manejarEnterComoTab} className="fila-inline">
            <input
              type="number"
              min="1"
              placeholder="Precio nuevo"
              value={precioNuevo}
              onChange={(e) => setPrecioNuevo(e.target.value)}
            />
            <button type="submit">Cambiar precio</button>
          </form>
        </div>
      )}

      {!esNuevo && productoActual && (
        <div className="tarjeta cambio-precio">
          <h2>
            Stock actual: {productoActual.stockActual}
            {productoActual.umbralStockBajo != null &&
              productoActual.stockActual <= productoActual.umbralStockBajo && (
                <span className="error"> — bajo el umbral ({productoActual.umbralStockBajo})</span>
              )}
          </h2>
          <p className="ayuda">
            El stock se actualiza solo con los movimientos de inventario.{" "}
            <Link to="/inventario/entrada">Registrar entrada</Link> ·{" "}
            <Link to="/inventario/salida">Registrar salida</Link>
          </p>
        </div>
      )}

      <form onSubmit={guardar} onKeyDown={manejarEnterComoTab} className="formulario">
        <label>
          PLU / Código
          <input value={form.plu} onChange={(e) => actualizarCampo("plu", e.target.value)} required />
          {esNuevo && <span className="ayuda">Sugerido automáticamente — puedes cambiarlo si este producto necesita un código específico.</span>}
        </label>
        <label>
          Descripción
          <input value={form.descripcion} onChange={(e) => actualizarCampo("descripcion", e.target.value)} required />
        </label>
        <label>
          Nombre corto
          <input value={form.nombreCorto} onChange={(e) => actualizarCampo("nombreCorto", e.target.value)} />
        </label>
        <label>
          Marca
          <input value={form.marca} onChange={(e) => actualizarCampo("marca", e.target.value)} />
        </label>
        <label>
          Categoría
          <SelectorCategoria
            categorias={categorias}
            value={form.categoriaId}
            onChange={(v) => actualizarCampo("categoriaId", v)}
            required
          />
        </label>
        <label>
          Flag balanza
          <select value={form.flagBalanza} onChange={(e) => actualizarCampo("flagBalanza", e.target.value as FlagBalanza)}>
            <option value="NORMAL">{etiquetaFlagBalanza("NORMAL")}</option>
            <option value="PESABLE">{etiquetaFlagBalanza("PESABLE")}</option>
            <option value="IMPORTE">{etiquetaFlagBalanza("IMPORTE")}</option>
          </select>
        </label>
        {form.flagBalanza === "NORMAL" && (
          <label>
            Código de barras (EAN)
            <input value={form.codigoBarras} onChange={(e) => actualizarCampo("codigoBarras", e.target.value)} />
          </label>
        )}
        {esNuevo && (
          <label>
            Precio inicial
            <input
              type="number"
              min="1"
              value={form.precio}
              onChange={(e) => actualizarCampo("precio", e.target.value)}
              required
            />
          </label>
        )}
        <label>
          Precio de venta al por mayor (opcional)
          <input
            type="number"
            min="1"
            placeholder="ej. 12000"
            value={form.precioMayor}
            onChange={(e) => actualizarCampo("precioMayor", e.target.value)}
          />
          <span className="ayuda">
            Solo de referencia — no reemplaza el precio que se negocia en cada venta por mayor.
          </span>
        </label>
        <label>
          Contenido
          <input value={form.contenido} onChange={(e) => actualizarCampo("contenido", e.target.value)} />
        </label>
        <label>
          Capacidad x caja
          <input value={form.capacidadPorCaja} onChange={(e) => actualizarCampo("capacidadPorCaja", e.target.value)} />
        </label>
        <label>
          Envase
          <input value={form.envase} onChange={(e) => actualizarCampo("envase", e.target.value)} />
        </label>
        <label>
          Impuesto adicional (%)
          <input
            type="number"
            min="0"
            value={form.impuestoAdicional}
            onChange={(e) => actualizarCampo("impuestoAdicional", e.target.value)}
          />
        </label>
        <label className="fila-inline">
          <input
            type="checkbox"
            checked={form.aplicaIvaCarne}
            onChange={(e) => actualizarCampo("aplicaIvaCarne", e.target.checked)}
          />
          Aplica IVA carne (5%) — para vacuno/cerdo
        </label>
        <label>
          Costo de referencia
          <input
            type="number"
            min="0"
            placeholder="ej. 6500 (del sistema anterior, si no hay factura real todavía)"
            value={form.costoReferencia}
            onChange={(e) => actualizarCampo("costoReferencia", e.target.value)}
          />
          <span className="ayuda">
            Solo se usa para calcular el margen mientras no haya ninguna compra real registrada en Inventario o
            Cámara — apenas se registre una, esa manda por sobre este valor. El margen de arriba se actualiza solo
            mientras escribes, antes de guardar.
          </span>
        </label>
        <label>
          Duración
          <input value={form.duracion} onChange={(e) => actualizarCampo("duracion", e.target.value)} />
        </label>
        <label>
          Código proveedor
          <input value={form.codigoProveedor} onChange={(e) => actualizarCampo("codigoProveedor", e.target.value)} />
        </label>
        <label>
          Umbral de stock bajo
          <input
            type="number"
            min="0"
            placeholder="ej. 5 (avisa si quedan 5 o menos)"
            value={form.umbralStockBajo}
            onChange={(e) => actualizarCampo("umbralStockBajo", e.target.value)}
          />
        </label>
        <label>
          Familia de corte (página web)
          <select value={form.familiaCorte} onChange={(e) => actualizarCampo("familiaCorte", e.target.value)}>
            <option value="">Sin selector de corte</option>
            {FAMILIAS_CAMARA.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </select>
          <span className="ayuda">
            Si eliges una familia, en la web este producto muestra las opciones de corte configuradas para esa
            familia (Bifes, Trozo entero, Molida, etc. — ver Comunas → Opciones de corte).
          </span>
        </label>
        <label>
          Descripción corta (página web)
          <input
            value={form.descripcionCorta}
            onChange={(e) => actualizarCampo("descripcionCorta", e.target.value)}
            placeholder="Frase corta para la tarjeta de producto (opcional)"
          />
        </label>
        <fieldset className="tarjeta formulario">
          <legend>Promoción por volumen (página web)</legend>
          <p className="ayuda">
            Los tres campos van juntos (o se llenan los tres, o se dejan los tres vacíos). Ej. "Pechuga Entera":
            precio 3980, gramos mínimos 3000, etiqueta "$3.980/kg al llevar 3 kilos o más".
          </p>
          <label>
            Precio promocional por kilo
            <input
              type="number"
              min="1"
              value={form.promoPrecioUnitario}
              onChange={(e) => actualizarCampo("promoPrecioUnitario", e.target.value)}
            />
          </label>
          <label>
            Gramos mínimos para la promoción
            <input
              type="number"
              min="1"
              value={form.promoGramosMinimos}
              onChange={(e) => actualizarCampo("promoGramosMinimos", e.target.value)}
            />
          </label>
          <label>
            Etiqueta de la promoción
            <input
              value={form.promoEtiqueta}
              onChange={(e) => actualizarCampo("promoEtiqueta", e.target.value)}
              placeholder='ej. "$3.980/kg al llevar 3 kilos o más"'
            />
          </label>
        </fieldset>

        <div className="acciones-formulario">
          <button type="submit" className="boton boton-primario" disabled={guardando}>
            {guardando ? "Guardando..." : "Guardar"}
          </button>
        </div>
      </form>
    </div>
  );
}
