// candadoGps.jsx — Candado de GPS de la APP DE CAMPO (fase 8 · bloque 8b).
//
// Regla: en la app de campo solo se captura si el GPS del teléfono está dentro del ámbito de
// la campaña (con la tolerancia que manda el servidor, hoy 500 m). Aplica igual en simulacro.
// En el tablero (Territorio → Captura) no hay candado: ahí el hook queda inactivo.
//
// El contorno (ya con la tolerancia aplicada) se descarga una vez y se guarda en el teléfono,
// así el candado funciona sin señal. Lo capturado dentro se encola y sube cuando hay señal.
import { useCallback, useEffect, useRef, useState } from "react";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api";
const PRECISION_MAX_M = 100;      // con peor precisión se pide esperar
const REVISAR_CADA_MS = 30000;    // mientras el formulario está abierto

const claveCache = (campanaId) => `candado_contorno:${campanaId}`;

function leerCache(campanaId) {
  try { return JSON.parse(localStorage.getItem(claveCache(campanaId)) || "null"); } catch { return null; }
}
function guardarCache(campanaId, c) {
  try { localStorage.setItem(claveCache(campanaId), JSON.stringify(c)); } catch { /* sin espacio: queda en memoria */ }
}

/** Descarga el contorno (o usa el guardado si no hay señal). */
export async function cargarContorno(campanaId) {
  try {
    const r = await fetch(`${API}/captura/contorno`, { credentials: "include", headers: { "x-campana-id": String(campanaId) } });
    const d = await r.json();
    if (d.ok && d.contorno) { guardarCache(campanaId, d); return d; }
  } catch { /* sin señal */ }
  return leerCache(campanaId);
}

// ── Geometría (sin librerías): punto en polígono y distancia aproximada al borde ──
function anillos(geo) {
  if (!geo) return [];
  if (geo.type === "Polygon") return [geo.coordinates];
  if (geo.type === "MultiPolygon") return geo.coordinates;
  return [];
}
function enAnillo([x, y], anillo) {
  let dentro = false;
  for (let i = 0, j = anillo.length - 1; i < anillo.length; j = i++) {
    const [xi, yi] = anillo[i]; const [xj, yj] = anillo[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) dentro = !dentro;
  }
  return dentro;
}
export function puntoDentro(geo, lat, lon) {
  return anillos(geo).some((pol) => enAnillo([lon, lat], pol[0]) && !pol.slice(1).some((h) => enAnillo([lon, lat], h)));
}
/** Metros (aprox.) del punto al borde más cercano del contorno. */
export function distanciaAlBorde(geo, lat, lon) {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180), ky = 110540;
  let min = Infinity;
  for (const pol of anillos(geo)) for (const an of pol) for (let i = 1; i < an.length; i++) {
    const ax = (an[i - 1][0] - lon) * kx, ay = (an[i - 1][1] - lat) * ky;
    const bx = (an[i][0] - lon) * kx, by = (an[i][1] - lat) * ky;
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy;
    const t = l2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / l2)) : 0;
    min = Math.min(min, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return min;
}

function leerGps() {
  return new Promise((resolve) => {
    if (!navigator.geolocation) return resolve({ error: "sin_gps" });
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lon: p.coords.longitude, precision: Math.round(p.coords.accuracy) }),
      (e) => resolve({ error: e?.code === 1 ? "sin_permiso" : "sin_gps" }),
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }); // lectura fresca: el candado no usa posiciones viejas
  });
}

const distTxt = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

export const MENSAJE = {
  verificando: "Revisando tu ubicación…",
  sin_gps: "No se pudo leer el GPS. Actívalo y vuelve a revisar: sin ubicación no se puede capturar.",
  sin_permiso: "La app no tiene permiso para usar tu ubicación. Dale permiso en el navegador y vuelve a revisar.",
  sin_contorno: "No se pudo descargar el límite de tu ámbito. Conéctate a internet una vez para descargarlo.",
  precision: (p) => `El GPS todavía no es preciso (±${p} m). Espera unos segundos al aire libre y vuelve a revisar.`,
  fuera: (d) => `Estás fuera del ámbito de tu campaña${d != null ? ` (a ${distTxt(d)} del límite permitido)` : ""}. Solo se puede capturar dentro.`,
};

/**
 * Hook del candado. `activo` = app de campo con sesión. Devuelve el estado para el aviso y
 * `verificar()`, que lee el GPS en ese momento y responde { ok, gps, mensaje }.
 */
export function useCandado({ activo, campanaId }) {
  const [estado, setEstado] = useState(activo ? "verificando" : "inactivo");
  const [detalle, setDetalle] = useState({});
  const contornoRef = useRef(null);

  const verificar = useCallback(async () => {
    if (!activo) return { ok: true, gps: undefined };
    setEstado((e) => (e === "ok" ? e : "verificando"));
    if (!contornoRef.current) contornoRef.current = await cargarContorno(campanaId);
    const c = contornoRef.current;
    const g = await leerGps();
    let res;
    if (g.error) res = { estado: g.error };
    else if (!c?.contorno) res = { estado: "sin_contorno" };
    else if (g.precision > PRECISION_MAX_M) res = { estado: "precision", precision: g.precision };
    else if (!puntoDentro(c.contorno, g.lat, g.lon)) res = { estado: "fuera", distancia: distanciaAlBorde(c.contorno, g.lat, g.lon) };
    else res = { estado: "ok" };
    setEstado(res.estado); setDetalle(res);
    const mensaje = typeof MENSAJE[res.estado] === "function"
      ? MENSAJE[res.estado](res.estado === "fuera" ? res.distancia : res.precision) : MENSAJE[res.estado];
    return res.estado === "ok"
      ? { ok: true, gps: { lat: g.lat, lon: g.lon, precision: g.precision, verificado: true, capturado_en: new Date().toISOString() } }
      : { ok: false, mensaje };
  }, [activo, campanaId]);

  useEffect(() => {
    if (!activo) { setEstado("inactivo"); return undefined; }
    contornoRef.current = null;
    verificar();
    const t = setInterval(verificar, REVISAR_CADA_MS);
    return () => clearInterval(t);
  }, [activo, campanaId, verificar]);

  return { activo: !!activo, estado, detalle, verificar, bloqueado: !!activo && estado !== "ok" };
}

/** Aviso fijo arriba del formulario mientras la ubicación no permite capturar. */
export function AvisoCandado({ candado }) {
  if (!candado?.activo || candado.estado === "ok") return null;
  const { estado, detalle } = candado;
  const texto = estado === "fuera" ? MENSAJE.fuera(detalle.distancia)
    : estado === "precision" ? MENSAJE.precision(detalle.precision) : MENSAJE[estado];
  return (
    <div className={"cap-candado" + (estado === "verificando" ? " cap-candado-rev" : "")} role="status">
      <span className="cap-candado-ic" aria-hidden="true">{estado === "verificando" ? "⌖" : "⛔"}</span>
      <span className="cap-candado-tx">{texto}</span>
      {estado !== "verificando" && (
        <button className="cap-candado-btn" onClick={() => candado.verificar()}>Volver a revisar</button>
      )}
    </div>
  );
}
