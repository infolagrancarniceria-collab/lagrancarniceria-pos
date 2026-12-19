import type { PedidoWeb } from "../api";
import { mostrarToast } from "./toast";

const CLAVE_ULTIMO_ID = "pedidosWebUltimoIdVisto";

function obtenerUltimoIdVisto(): number | null {
  const guardado = localStorage.getItem(CLAVE_ULTIMO_ID);
  return guardado ? Number(guardado) : null;
}

function guardarUltimoIdVisto(id: number): void {
  localStorage.setItem(CLAVE_ULTIMO_ID, String(id));
}

// Detecta pedidos web pendientes que todavía no se habían visto, comparando
// contra el mayor id ya notificado (guardado en localStorage, por
// navegador/PC — cada equipo que lo tenga abierto avisa por su cuenta). La
// primera vez que corre (localStorage vacío) no notifica ningún pedido
// "atrasado" que ya estuviera pendiente — solo memoriza el máximo actual,
// para no bombardear con un historial completo apenas se abre el programa.
export function detectarPedidosWebNuevos(pendientes: PedidoWeb[]): PedidoWeb[] {
  if (pendientes.length === 0) return [];
  const maxId = Math.max(...pendientes.map((p) => p.id));
  const ultimoVisto = obtenerUltimoIdVisto();
  if (ultimoVisto == null) {
    guardarUltimoIdVisto(maxId);
    return [];
  }
  const nuevos = pendientes.filter((p) => p.id > ultimoVisto);
  if (maxId > ultimoVisto) guardarUltimoIdVisto(maxId);
  return nuevos;
}

// A diferencia de los avisos críticos (una vez por día por tipo, ver
// avisos.ts), acá SIEMPRE se avisa cada pedido nuevo que llega — no es un
// estado que se mantiene, es un evento puntual distinto cada vez. Un toast
// flotante (siempre) más, si el navegador lo permite, una notificación
// nativa del sistema operativo (en la app instalada, Electron la muestra
// como notificación real de Windows).
export function notificarPedidosWebNuevos(nuevos: PedidoWeb[]): void {
  if (nuevos.length === 0) return;

  for (const pedido of nuevos) {
    mostrarToast(
      "🛵 Nuevo pedido web",
      `${pedido.clienteNombre} — ${pedido.tipoEntrega === "despacho" ? "Despacho" : "Retiro"}`
    );
  }

  if (typeof Notification === "undefined") return;

  function disparar() {
    for (const pedido of nuevos) {
      new Notification("La Gran Carnicería — Nuevo pedido web", {
        body: `${pedido.clienteNombre} — ${pedido.tipoEntrega === "despacho" ? "Despacho" : "Retiro"}`,
      });
    }
  }

  if (Notification.permission === "granted") {
    disparar();
  } else if (Notification.permission !== "denied") {
    Notification.requestPermission().then((permiso) => {
      if (permiso === "granted") disparar();
    });
  }
}
