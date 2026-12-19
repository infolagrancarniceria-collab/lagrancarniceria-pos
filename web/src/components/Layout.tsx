import { useEffect, useState } from "react";
import { NavLink, Outlet, useNavigate } from "react-router-dom";
import { api, type AvisosCriticos } from "../api";
import { useUsuario } from "../context/UsuarioContext";
import { modoCajaActivo } from "../lib/modoCaja";
import { modoCamaraActivo } from "../lib/modoCamara";
import { contarAvisos, notificarNuevosAvisosSiCorresponde, notificarNuevosPedidosWebSiCorresponde } from "../lib/avisos";
import { ToastHost } from "./ToastHost";
import BotonVolver from "./BotonVolver";

// Cada cuánto se revisa si hay avisos críticos nuevos (caja sin cerrar,
// stock bajo, etc.) — no hace falta que sea muy seguido, el PC suele
// quedar abierto horas seguidas.
const INTERVALO_CHEQUEO_AVISOS_MS = 5 * 60 * 1000;

export default function Layout() {
  const { usuario, setUsuario } = useUsuario();
  const navigate = useNavigate();
  const modoCaja = modoCajaActivo();
  const modoCamara = modoCamaraActivo();
  const [avisos, setAvisos] = useState<AvisosCriticos | null>(null);

  function cambiarUsuario() {
    setUsuario(null);
    navigate("/login");
  }

  useEffect(() => {
    if (modoCamara) return; // la app instalada en el celular no necesita esto
    function chequear() {
      api.avisos
        .obtener()
        .then((a) => {
          setAvisos(a);
          notificarNuevosAvisosSiCorresponde(a);
        })
        .catch(() => {});
      // Aparte de avisosCriticos (que solo trae el conteo) — para poder
      // avisar "cuál" pedido llegó (nombre del cliente, hora), no solo
      // cuántos, se trae la lista completa de pendientes acá.
      api.pedidosWeb
        .listar("pendiente")
        .then(notificarNuevosPedidosWebSiCorresponde)
        .catch(() => {});
    }
    chequear();
    const id = setInterval(chequear, INTERVALO_CHEQUEO_AVISOS_MS);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Resumen diario por WhatsApp — a pedido del usuario, pasadas las 15:30
  // se abre WhatsApp solo con el mensaje ya armado (ver
  // /api/whatsapp/resumen-pendiente), sin que nadie tenga que acordarse de
  // generarlo a mano. El backend ya se asegura de que esto pase una sola
  // vez por día (marca la fecha apenas lo entrega) — acá solo se consulta
  // cada tanto mientras el programa esté abierto.
  useEffect(() => {
    if (modoCamara) return;
    function chequearResumenDiario() {
      api.whatsapp
        .resumenPendiente()
        .then((r) => {
          if (r.pendiente && r.mensaje && r.numeroDueno) {
            window.open(`https://wa.me/${r.numeroDueno}?text=${encodeURIComponent(r.mensaje)}`, "_blank");
          }
        })
        .catch(() => {});
    }
    chequearResumenDiario();
    const id = setInterval(chequearResumenDiario, INTERVALO_CHEQUEO_AVISOS_MS);
    return () => clearInterval(id);
  }, [modoCamara]);

  const totalAvisos = avisos ? contarAvisos(avisos) : 0;

  // App instalada desde el celular (ver modoCamara.ts) — pantalla angosta,
  // pensada para usarse de pie con el celular en la mano: sin la barra
  // lateral de todo el sistema, solo una tira arriba con el nombre y
  // "Cambiar usuario". El contenido (Salida de cámara) ocupa todo el resto.
  if (modoCamara) {
    return (
      <div className="layout-camara-app">
        <header className="topbar-camara-app">
          <span>❄️ La Gran Carnicería</span>
          <button type="button" onClick={cambiarUsuario} title="Cambiar usuario">
            ↩️
          </button>
        </header>
        <main className="contenido">
          <Outlet />
        </main>
        <ToastHost />
      </div>
    );
  }

  // Ítem de navegación con emoji + etiqueta separados en spans propios —
  // en "modo caja exclusiva" (.sidebar-compacta) el CSS esconde solo la
  // etiqueta, dejando una barra angosta de puros íconos (con el nombre
  // completo como title, para quien pase el mouse por encima).
  function Item({ to, emoji, etiqueta, badge }: { to: string; emoji: string; etiqueta: string; badge?: number }) {
    return (
      <NavLink to={to} title={etiqueta}>
        <span className="nav-emoji">{emoji}</span>
        <span className="nav-etiqueta">{etiqueta}</span>
        {!!badge && <span className="nav-badge">{badge}</span>}
      </NavLink>
    );
  }

  // Encabezado chico entre grupos del menú — a pedido del usuario, para que
  // se entienda de un vistazo a qué área pertenece cada ítem (antes era una
  // lista plana de 19 ítems sin ninguna separación). No cambia el orden ni
  // las rutas, solo agrega el rótulo — se esconde en "modo caja exclusiva"
  // (puro ícono, sin espacio para texto, ver .sidebar-compacta en el CSS).
  function Seccion({ etiqueta }: { etiqueta: string }) {
    return <div className="nav-seccion">{etiqueta}</div>;
  }

  return (
    <div className="layout">
      <header className={`sidebar${modoCaja ? " sidebar-compacta" : ""}`}>
        <div className="marca">{modoCaja ? "LGC" : "La Gran Carnicería"}</div>
        <nav>
          {modoCaja ? (
            <>
              <Item to="/caja" emoji="🧮" etiqueta="Caja" />
              <Item to="/caja/creditos" emoji="🤝" etiqueta="Créditos" />
              <Item
                to="/caja/pedidos-online-pendientes"
                emoji="🛒"
                etiqueta="Pedidos online pendientes"
                badge={avisos?.pedidosOnlinePendientesPago.cantidad}
              />
              <Item to="/venta-mayorista" emoji="📋" etiqueta="Venta mayorista" />
              <Item
                to="/caja/mayoristas-pendientes"
                emoji="💰"
                etiqueta="Mayoristas pendientes"
                badge={avisos?.mayoristasPendientesPago.cantidad}
              />
              <Item to="/clientes" emoji="🧑‍🤝‍🧑" etiqueta="Clientes" />
              <Item to="/pedidos-web" emoji="🛵" etiqueta="Pedidos web" badge={avisos?.pedidosWebPendientes.cantidad} />
              <Item to="/configuracion" emoji="⚙️" etiqueta="Configuración" />
            </>
          ) : (
            <>
              <Item to="/avisos" emoji="🔔" etiqueta="Avisos" badge={totalAvisos} />

              <Seccion etiqueta="Catálogo" />
              <Item to="/productos" emoji="🥩" etiqueta="Productos" />
              <Item to="/productos/margenes" emoji="🧩" etiqueta="Combos" />
              <Item to="/productos/packs" emoji="📦" etiqueta="Packs" />
              <Item to="/productos/control-precios" emoji="📈" etiqueta="Control de precios" />
              <Item to="/cambio-masivo" emoji="💲" etiqueta="Cambio masivo" />
              <Item to="/historial" emoji="🕘" etiqueta="Historial" />
              <Item to="/categorias" emoji="🗂️" etiqueta="Categorías" />

              <Seccion etiqueta="Inventario" />
              <Item to="/inventario" emoji="📦" etiqueta="Inventario" />

              <Seccion etiqueta="Reportes" />
              <Item to="/reportes" emoji="📊" etiqueta="Reportes" />
              <Item to="/gastos" emoji="🧾" etiqueta="Gastos" />

              <Seccion etiqueta="Caja y ventas" />
              <Item to="/caja" emoji="🧮" etiqueta="Caja" />
              <Item to="/caja/creditos" emoji="🤝" etiqueta="Créditos" />
              <Item
                to="/caja/pedidos-online-pendientes"
                emoji="🛒"
                etiqueta="Pedidos online pendientes"
                badge={avisos?.pedidosOnlinePendientesPago.cantidad}
              />
              <Item to="/venta-mayorista" emoji="📋" etiqueta="Venta mayorista" />
              <Item
                to="/caja/mayoristas-pendientes"
                emoji="💰"
                etiqueta="Mayoristas pendientes"
                badge={avisos?.mayoristasPendientesPago.cantidad}
              />
              <Item to="/clientes" emoji="🧑‍🤝‍🧑" etiqueta="Clientes" />
              <Item to="/pedidos-web" emoji="🛵" etiqueta="Pedidos web" badge={avisos?.pedidosWebPendientes.cantidad} />

              <Seccion etiqueta="Producción" />
              <Item to="/camara" emoji="❄️" etiqueta="Cámara" />
              <Item to="/charcuteria" emoji="🥓" etiqueta="Charcutería" />
              <Item to="/asistente" emoji="🤖" etiqueta="Asistente" />
              <Item to="/balanza" emoji="⚖️" etiqueta="Balanza" />

              <Seccion etiqueta="Sistema" />
              <Item to="/configuracion" emoji="⚙️" etiqueta="Configuración" />
            </>
          )}
        </nav>
        <div className="usuario-actual">
          <span className="nav-etiqueta" title={usuario?.nombre}>
            {usuario?.nombre}
          </span>
          <button type="button" onClick={cambiarUsuario} title="Cambiar usuario">
            <span className="nav-emoji-boton">↩️</span>
            <span className="nav-etiqueta">Cambiar usuario</span>
          </button>
        </div>
      </header>
      <main className="contenido">
        <BotonVolver />
        <Outlet />
      </main>
      <ToastHost />
    </div>
  );
}
