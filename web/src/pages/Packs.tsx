import { useEffect, useState } from "react";
import { api, formatoCLP, type Pack, type Producto, type LineaPackParseada } from "../api";
import { useUsuario } from "../context/UsuarioContext";
import { manejarEnterComoTab } from "../hooks/useEnterNavigation";
import { mostrarToast } from "../lib/toast";
import ModalAlerta from "../components/ModalAlerta";

interface ComponenteForm {
  producto: Producto;
  cantidad: string;
}

// Pantalla para crear combos de varios productos a un precio fijo (ej.
// "Pack Asado Familiar: 2kg Asado de tira, 1 Longaniza, Carbón 5kg —
// $25.000") — a pedido del usuario, para no tener que crear un producto a
// mano y después ligarle componentes. Un pack ES un producto más (ver
// Producto.esPack): se busca, agrega al carrito y vende en Punto de venta
// exactamente igual que cualquier producto, sin ningún cambio ahí — al
// confirmarse la venta, el servidor descuenta el stock de cada componente
// en vez del propio pack (ver server/lib/packs.ts). Y como es un producto
// más, se sincroniza solo con la página web (mismo mecanismo que ya existe
// para el resto del catálogo).
export default function Packs() {
  const { usuario } = useUsuario();

  const [packs, setPacks] = useState<Pack[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [cargando, setCargando] = useState(false);

  // --- Formulario manual (crear/editar un pack a la vez) ---
  const [mostrarForm, setMostrarForm] = useState(false);
  const [editandoId, setEditandoId] = useState<number | null>(null);
  const [plu, setPlu] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [descripcionCorta, setDescripcionCorta] = useState("");
  const [precio, setPrecio] = useState("");
  const [precioOriginal, setPrecioOriginal] = useState<number | null>(null);
  const [componentes, setComponentes] = useState<ComponenteForm[]>([]);
  const [buscarProducto, setBuscarProducto] = useState("");
  const [resultadosProducto, setResultadosProducto] = useState<Producto[]>([]);
  const [guardando, setGuardando] = useState(false);

  // --- Pegar texto (crear varios packs de una vez) ---
  const [mostrarTexto, setMostrarTexto] = useState(false);
  const [textoPegado, setTextoPegado] = useState("");
  const [previewTexto, setPreviewTexto] = useState<LineaPackParseada[] | null>(null);
  const [mensajeTexto, setMensajeTexto] = useState<string | null>(null);
  const [errorTexto, setErrorTexto] = useState<string | null>(null);

  function cargarPacks() {
    setCargando(true);
    api.packs
      .listar()
      .then(setPacks)
      .catch((e) => setError(e.message))
      .finally(() => setCargando(false));
  }

  useEffect(cargarPacks, []);

  function limpiarFormulario() {
    setEditandoId(null);
    setPlu("");
    setDescripcion("");
    setDescripcionCorta("");
    setPrecio("");
    setPrecioOriginal(null);
    setComponentes([]);
    setBuscarProducto("");
    setResultadosProducto([]);
  }

  function abrirNuevo() {
    limpiarFormulario();
    setMostrarForm(true);
  }

  function abrirEditar(pack: Pack) {
    setEditandoId(pack.id);
    setPlu(pack.plu);
    setDescripcion(pack.descripcion);
    setDescripcionCorta(pack.descripcionCorta ?? "");
    setPrecio(String(pack.precio));
    setPrecioOriginal(pack.precio);
    setComponentes(pack.componentesPack.map((c) => ({ producto: c.componente, cantidad: String(c.cantidad) })));
    setBuscarProducto("");
    setResultadosProducto([]);
    setMostrarForm(true);
  }

  function buscarProductoCambio(texto: string) {
    setBuscarProducto(texto);
    if (!texto.trim()) {
      setResultadosProducto([]);
      return;
    }
    api.productos
      .listar({ buscar: texto })
      .then((r) => setResultadosProducto(r.filter((p) => !p.esPack)))
      .catch((e) => setError(e.message));
  }

  function agregarComponente(producto: Producto) {
    if (componentes.some((c) => c.producto.id === producto.id)) {
      setError(`"${producto.descripcion}" ya está en la lista — cambia su cantidad en vez de agregarlo de nuevo`);
      return;
    }
    setComponentes((actual) => [...actual, { producto, cantidad: "1" }]);
    setBuscarProducto("");
    setResultadosProducto([]);
  }

  function quitarComponente(productoId: number) {
    setComponentes((actual) => actual.filter((c) => c.producto.id !== productoId));
  }

  function cambiarCantidadComponente(productoId: number, cantidad: string) {
    setComponentes((actual) => actual.map((c) => (c.producto.id === productoId ? { ...c, cantidad } : c)));
  }

  async function guardarPack(e: React.FormEvent) {
    e.preventDefault();
    if (!usuario) return;
    if (componentes.length === 0) {
      setError("Agrega al menos un producto al pack");
      return;
    }
    const componentesPayload = componentes.map((c) => ({ productoId: c.producto.id, cantidad: Number(c.cantidad) }));
    if (componentesPayload.some((c) => !c.cantidad || c.cantidad <= 0)) {
      setError("Todas las cantidades deben ser mayores a 0");
      return;
    }

    setGuardando(true);
    try {
      if (editandoId == null) {
        const precioNumero = Number(precio);
        if (!precioNumero || precioNumero <= 0) {
          setError("El precio debe ser mayor a 0");
          setGuardando(false);
          return;
        }
        const creado = await api.packs.crear({
          plu: plu.trim() || undefined,
          descripcion: descripcion.trim(),
          descripcionCorta: descripcionCorta.trim() || null,
          precio: precioNumero,
          componentes: componentesPayload,
        });
        mostrarToast("Pack creado", `${creado.descripcion} se agregó al catálogo.`);
      } else {
        await api.packs.actualizar(editandoId, {
          descripcion: descripcion.trim(),
          descripcionCorta: descripcionCorta.trim() || null,
          componentes: componentesPayload,
        });
        const precioNumero = Number(precio);
        if (precioOriginal != null && precioNumero > 0 && precioNumero !== precioOriginal) {
          await api.precios.cambiarIndividual({ productoId: editandoId, precioNuevo: precioNumero, usuarioId: usuario.id });
        }
        mostrarToast("Pack actualizado", `${descripcion.trim()} se guardó correctamente.`);
      }
      setMostrarForm(false);
      limpiarFormulario();
      cargarPacks();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setGuardando(false);
    }
  }

  async function eliminarPack(pack: Pack) {
    const confirmado = window.confirm(`¿Eliminar "${pack.descripcion}"? Deja de poder venderse, pero no borra ventas ya hechas.`);
    if (!confirmado) return;
    try {
      await api.packs.eliminar(pack.id);
      cargarPacks();
      mostrarToast("Pack eliminado", `${pack.descripcion} se quitó del catálogo.`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function previsualizarTexto(e: React.FormEvent) {
    e.preventDefault();
    setErrorTexto(null);
    setMensajeTexto(null);
    if (!textoPegado.trim()) return;
    try {
      const resultado = await api.packs.importarTexto(textoPegado, false);
      setPreviewTexto(resultado.lineas);
    } catch (e) {
      setErrorTexto((e as Error).message);
    }
  }

  async function confirmarTexto() {
    const validas = previewTexto?.filter((l) => !l.error).length ?? 0;
    const confirmado = window.confirm(`¿Crear ${validas} pack(s)?`);
    if (!confirmado) return;
    try {
      const resultado = await api.packs.importarTexto(textoPegado, true);
      setMensajeTexto(`Packs creados: ${resultado.creados}`);
      setPreviewTexto(null);
      setTextoPegado("");
      cargarPacks();
      mostrarToast("Packs importados", `${resultado.creados} pack(s) creado(s) desde el texto.`);
    } catch (e) {
      setErrorTexto((e as Error).message);
    }
  }

  return (
    <div>
      <div className="encabezado-pantalla">
        <h1>Packs</h1>
        <div className="fila-inline">
          <button type="button" onClick={() => setMostrarTexto((v) => !v)}>
            {mostrarTexto ? "Cerrar pegar texto" : "Pegar texto (crear varios)"}
          </button>
          <button type="button" className="boton boton-primario" onClick={mostrarForm && editandoId == null ? () => setMostrarForm(false) : abrirNuevo}>
            {mostrarForm && editandoId == null ? "Cerrar formulario" : "+ Nuevo pack"}
          </button>
        </div>
      </div>
      <p className="ayuda">
        Un pack es un combo de varios productos a un precio fijo (ej. "Pack Asado Familiar"). Se busca, agrega y
        vende en Punto de venta igual que cualquier producto — al venderse, descuenta el stock de cada producto
        que lo compone, no un stock propio del pack.
      </p>

      {error && <ModalAlerta mensaje={error} onCerrar={() => setError(null)} />}

      {mostrarTexto && (
        <section className="tarjeta">
          <h2>Pegar texto desde el pack</h2>
          <p className="ayuda">
            Una línea por pack: <code>Nombre del pack: producto, producto - precio</code>. Cada producto puede
            llevar la cantidad antes o después (ej. <code>2kg Asado de tira</code> o <code>Carbón 5kg</code> si el
            peso ya es parte del nombre del producto) — sin cantidad se asume 1. El precio se reconoce por el{" "}
            <code>$</code> o el último número de la línea. Ejemplo:
          </p>
          <pre className="ayuda">
            Pack Asado Familiar: 2kg Asado de tira, 1 Longaniza Tradicional, Carbón 5kg - $25.000{"\n"}
            Pack Parrillero Chico: 1kg Asado de tira, Longaniza Tradicional 0.5kg - $9.990
          </pre>
          {errorTexto && <ModalAlerta mensaje={errorTexto} onCerrar={() => setErrorTexto(null)} />}
          {mensajeTexto && <p className="exito">{mensajeTexto}</p>}
          <form onSubmit={previsualizarTexto} className="formulario">
            <label>
              Texto
              <textarea rows={5} value={textoPegado} onChange={(e) => setTextoPegado(e.target.value)} />
            </label>
            <div className="acciones-formulario">
              <button type="submit" className="boton boton-primario" disabled={!textoPegado.trim()}>
                Previsualizar
              </button>
            </div>
          </form>

          {previewTexto && (
            <>
              <table className="tabla">
                <thead>
                  <tr>
                    <th>Línea</th>
                    <th>Nombre</th>
                    <th>Productos</th>
                    <th>Precio</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {previewTexto.map((l) => (
                    <tr key={l.linea} className={l.error ? "fila-error" : ""}>
                      <td>{l.linea}</td>
                      <td>{l.nombre ?? "—"}</td>
                      <td>
                        {l.items.map((i) => (
                          <div key={i.textoOriginal}>
                            {i.productoId != null ? (
                              <>
                                {i.cantidad} {i.unidad} — {i.productoDescripcion}
                              </>
                            ) : (
                              <span className="error">"{i.textoOriginal}" no identificado</span>
                            )}
                          </div>
                        ))}
                      </td>
                      <td>{l.precio != null ? formatoCLP(l.precio) : "—"}</td>
                      <td>{l.error ?? "OK"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {previewTexto.some((l) => !l.error) && (
                <button type="button" className="boton boton-primario" onClick={confirmarTexto}>
                  Confirmar y crear packs válidos
                </button>
              )}
            </>
          )}
        </section>
      )}

      {mostrarForm && (
        <section className="tarjeta">
          <h2>{editandoId == null ? "Nuevo pack" : `Editar: ${descripcion}`}</h2>
          <form onSubmit={guardarPack} onKeyDown={manejarEnterComoTab} className="formulario">
            {editandoId == null && (
              <label>
                PLU (opcional, se asigna solo si lo dejas vacío)
                <input value={plu} onChange={(e) => setPlu(e.target.value)} />
              </label>
            )}
            <label>
              Nombre del pack
              <input value={descripcion} onChange={(e) => setDescripcion(e.target.value)} required />
            </label>
            <label>
              Precio
              <input type="number" min="1" value={precio} onChange={(e) => setPrecio(e.target.value)} required />
            </label>
            <label>
              Descripción corta (web, opcional)
              <input
                value={descripcionCorta}
                onChange={(e) => setDescripcionCorta(e.target.value)}
                placeholder="Se arma sola a partir de los componentes si la dejas vacía"
              />
            </label>

            <div>
              <strong>Productos del pack</strong>
              <div className="buscador-producto">
                <input
                  type="text"
                  placeholder="Buscar por PLU o nombre para agregar..."
                  value={buscarProducto}
                  onChange={(e) => buscarProductoCambio(e.target.value)}
                />
                {buscarProducto.trim() && (
                  <div className="resultados-busqueda">
                    {resultadosProducto.length === 0 && <div className="resultado-item ayuda">Sin resultados</div>}
                    {resultadosProducto.map((p) => (
                      <button key={p.id} type="button" className="resultado-item" onClick={() => agregarComponente(p)}>
                        {p.plu} — {p.descripcion}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              {componentes.length > 0 && (
                <table className="tabla">
                  <thead>
                    <tr>
                      <th>Producto</th>
                      <th>Cantidad</th>
                      <th></th>
                    </tr>
                  </thead>
                  <tbody>
                    {componentes.map((c) => (
                      <tr key={c.producto.id}>
                        <td>{c.producto.descripcion}</td>
                        <td>
                          <input
                            type="number"
                            min="0.001"
                            step="0.001"
                            className="input-chico"
                            value={c.cantidad}
                            onChange={(e) => cambiarCantidadComponente(c.producto.id, e.target.value)}
                          />{" "}
                          {c.producto.flagBalanza === "NORMAL" ? "un." : "kg"}
                        </td>
                        <td>
                          <button type="button" className="boton-quitar-item" onClick={() => quitarComponente(c.producto.id)}>
                            ✕
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="acciones-formulario">
              <button type="submit" className="boton boton-primario" disabled={guardando}>
                {guardando ? "Guardando..." : "Guardar"}
              </button>
            </div>
          </form>
        </section>
      )}

      {cargando && <p>Cargando...</p>}

      <table className="tabla">
        <thead>
          <tr>
            <th>PLU</th>
            <th>Nombre</th>
            <th>Incluye</th>
            <th>Precio</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {packs.map((p) => (
            <tr key={p.id}>
              <td>{p.plu}</td>
              <td>{p.descripcion}</td>
              <td>{p.componentesPack.map((c) => c.componente.descripcion).join(", ")}</td>
              <td>{formatoCLP(p.precio)}</td>
              <td className="fila-inline">
                <button type="button" onClick={() => abrirEditar(p)}>
                  Editar
                </button>
                <button type="button" className="boton-quitar-item" title="Eliminar" onClick={() => eliminarPack(p)}>
                  ✕
                </button>
              </td>
            </tr>
          ))}
          {packs.length === 0 && !cargando && (
            <tr>
              <td colSpan={5}>Todavía no hay packs creados.</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}
