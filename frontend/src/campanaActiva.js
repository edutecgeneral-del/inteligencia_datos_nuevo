// campanaActiva.js — campaña elegida en el tablero de Campañas (fase 1).
//
// La lista de campañas que el usuario puede abrir llega en contexto.campanas
// (/auth/me y /auth/login → core.mis_campanas). Aquí se guarda la ELEGIDA y se
// exponen opciones de fetch que la mandan al backend en la cabecera 'x-campana-id'.
// El backend valida el acceso (requierePermiso) y toma el ámbito de la campaña.
//
// Es estado de módulo (no React) a propósito: los paneles hacen fetch desde efectos
// y funciones auxiliares; así no hay que pasar la campaña por cada componente.
// App.jsx la fija al resolver la sesión y al cambiar de campaña, y remonta el panel
// (key = id de campaña) para que todo se vuelva a pedir con la campaña nueva.

const CLAVE = "tablero.campana_id";
let actual = null;

/** Campañas con acceso al tablero (rol con permiso de consulta). */
export function campanasDelTablero(contexto) {
  return (contexto?.campanas || []).filter((c) => c?.permisos?.consultar);
}

/**
 * Elige la campaña inicial: la última usada si sigue disponible; si no, la primera.
 * Si se entró por el enlace de un cliente (preferencia { cliente_id, ambito_id }), manda ese cliente
 * en ese ámbito: la última usada si es de él; si no, su primera campaña. Si el usuario no tiene
 * campañas de ese cliente, se elige como siempre.
 */
export function campanaInicial(campanas, preferencia = null) {
  if (!campanas?.length) return null;
  let guardada = null;
  try { guardada = Number(localStorage.getItem(CLAVE)); } catch { /* sin storage */ }
  if (preferencia?.cliente_id) {
    const delEnlace = campanas.filter((c) => c.cliente?.id === preferencia.cliente_id &&
      (!preferencia.ambito_id || c.ambito?.id === preferencia.ambito_id));
    if (delEnlace.length) return delEnlace.find((c) => c.id === guardada) || delEnlace[0];
  }
  return campanas.find((c) => c.id === guardada) || campanas[0];
}

export function fijarCampana(c) {
  actual = c || null;
  try {
    if (actual) localStorage.setItem(CLAVE, String(actual.id));
  } catch { /* sin storage */ }
}

export function campanaActiva() {
  return actual;
}

/**
 * Fase 5f: ¿el usuario administra la campaña elegida? (permiso 'configurar': admin de la
 * campaña o superusuario). Los coordinadores solo editan Territorio; el resto de los
 * módulos y la Configuración de campaña los edita el admin.
 */
export function esAdminCampana() {
  return actual?.permisos?.configurar === true;
}

/** Opciones de fetch para rutas por campaña: sesión + cabecera x-campana-id. */
export function opcionesCampana(extra = {}) {
  return {
    credentials: "include",
    ...extra,
    headers: {
      ...(extra.headers || {}),
      ...(actual ? { "x-campana-id": String(actual.id) } : {}),
    },
  };
}

/**
 * URL con la campaña elegida en la query (?campana_id=N), para descargas que abren
 * una pestaña (window.open) y por eso no pueden mandar la cabecera x-campana-id.
 * El backend (requierePermiso) acepta la campaña por cabecera, query o body.
 */
export function urlConCampana(url) {
  if (!actual) return url;
  return `${url}${url.includes("?") ? "&" : "?"}campana_id=${encodeURIComponent(actual.id)}`;
}
