import { useState } from "react";
import { Link } from "react-router-dom";
import { api, formatoCLP, type LineaComboParseada } from "../api";
import { mostrarToast } from "../lib/toast";
import ModalAlerta from "../components/ModalAlerta";

// Pantalla dedicada para crear combos (antes vivía como panel escondido
// dentro de Productos, y antes de eso como la pantalla "Packs" que se
// eliminó al unificar con "Combo" — ver CLAUDE.md). El ítem "Combos" del
// menú apunta acá; para ver/editar márgenes se sigue entrando desde
// Productos → "Mejor margen" (o el link de abajo).
export default function CrearCombos() {
  const [texto, setTexto] = useState("");
  const [preview, setPreview] = useState<LineaComboParseada[] | null>(null);
  const [mensaje, setMensaje] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function previsualizar(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setMensaje(null);
    if (!texto.trim()) return;
    try {
      const resultado = await api.productos.importarTextoCombos(texto, false);
      setPreview(resultado.lineas);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  async function aplicar() {
    if (!texto.trim()) return;
    const validas = preview?.filter((l) => !l.error).length ?? 0;
    const confirmado = window.confirm(`¿Crear ${validas} combo(s) nuevo(s)?`);
    if (!confirmado) return;
    try {
      const resultado = await api.productos.importarTextoCombos(texto, true);
      setMensaje(`Combos creados: ${resultado.creados}`);
      setPreview(null);
      setTexto("");
      mostrarToast("Combos creados", `${resultado.creados} combo(s) creado(s) desde el texto pegado.`);
    } catch (e) {
      setError((e as Error).message);
    }
  }

  return (
    <div>
      <div className="encabezado-pantalla">
        <h1>Crear combos</h1>
        <div className="fila-inline">
          <Link to="/productos/margenes" className="boton">
            📈 Mejor margen
          </Link>
          <Link to="/productos" className="boton">
            🥩 Ver en Productos
          </Link>
        </div>
      </div>

      <p className="ayuda">
        Un combo es un producto más del catálogo (con su propio PLU) que junta varios productos reales a un precio
        fijo — se busca y se vende en Punto de venta igual que cualquier producto, descuenta el stock de cada
        componente al venderse, y se sube a la web solo.
      </p>

      <section className="tarjeta">
        <h2>Pegar texto (crear varios de una vez)</h2>
        <p className="ayuda">
          Una línea por combo: <code>Nombre del combo: producto, producto - precio</code>. Ejemplo:{" "}
          <code>Pack Asado Familiar: 2kg Asado de tira, 1 Longaniza Tradicional, Carbón 5kg - $25.000</code>. Cada
          producto debe calzar exacto (sin importar mayúsculas) con su nombre o PLU en el catálogo — si no, la línea
          queda marcada con error y no se crea nada a medias. El precio del combo es fijo, no se recalcula solo si
          cambian los componentes.
        </p>
        {error && <ModalAlerta mensaje={error} onCerrar={() => setError(null)} />}
        {mensaje && <p className="exito">{mensaje}</p>}
        <form onSubmit={previsualizar}>
          <textarea
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            rows={6}
            placeholder={"Pack Asado Familiar: 2kg Asado de tira, 1 Longaniza Tradicional, Carbón 5kg - $25.000"}
            style={{ width: "100%" }}
          />
          <button type="submit" disabled={!texto.trim()}>
            Previsualizar
          </button>
        </form>

        {preview && (
          <>
            <table className="tabla">
              <thead>
                <tr>
                  <th>Línea</th>
                  <th>Nombre</th>
                  <th>Componentes</th>
                  <th>Precio</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {preview.map((l) => (
                  <tr key={l.linea} className={l.error ? "fila-error" : ""}>
                    <td>{l.linea}</td>
                    <td>{l.nombre ?? "—"}</td>
                    <td>
                      {l.items.length === 0
                        ? "—"
                        : l.items
                            .map((i) => `${i.cantidad} ${i.unidad === "kg" ? "kg" : "un."} ${i.productoDescripcion ?? i.textoOriginal}`)
                            .join(", ")}
                    </td>
                    <td>{l.precio != null ? formatoCLP(l.precio) : "—"}</td>
                    <td>{l.error ?? "OK"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {preview.some((l) => !l.error) && (
              <button type="button" className="boton boton-primario" onClick={aplicar}>
                Confirmar y crear combos válidos
              </button>
            )}
          </>
        )}
      </section>

      <section className="tarjeta">
        <h2>Crear un combo a mano, uno por uno</h2>
        <p className="ayuda">
          Para armar un solo combo buscando sus productos de a uno (en vez de pegar texto), o para ver/editar los
          combos que ya tienes (buscalos en Productos, aparecen marcados "(combo)").
        </p>
        <Link to="/productos/nuevo?combo=1" className="boton boton-primario">
          + Crear combo manual
        </Link>
      </section>
    </div>
  );
}
