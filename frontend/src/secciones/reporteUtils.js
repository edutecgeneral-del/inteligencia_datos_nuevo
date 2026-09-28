// reporteUtils.js — helpers compartidos por todas las secciones del reporte.
export const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/digital";

export const nf = (v) => (v == null ? "—" : Number(v).toLocaleString("es-MX"));

export const nfM = (v) => {
  if (v == null) return "—";
  const n = Number(v);
  if (n >= 1e6) return (n / 1e6).toFixed(1).replace(/\.0$/, "") + " M";
  if (n >= 1e3) return (n / 1e3).toFixed(1).replace(/\.0$/, "") + " K";
  return n.toLocaleString("es-MX");
};

// Construye los query params comunes a todas las secciones (los filtros del monitor)
export function paramsFiltros({ ambito, candidato, desde, hasta, plataforma, origen, tipo, sentimiento, temaId }) {
  const p = new URLSearchParams();
  if (ambito != null) p.set("ambito", ambito);
  if (candidato) p.set("candidato_id", candidato);
  if (desde) p.set("desde", desde);
  if (hasta) p.set("hasta", hasta);
  if (plataforma) p.set("plataforma", plataforma);
  if (origen) p.set("origen", origen);
  if (tipo) p.set("tipo", tipo);
  if (sentimiento) p.set("sentimiento", sentimiento);
  if (temaId) p.set("tema_id", temaId);
  return p;
}

// Nombre del candidato seleccionado (para subtítulos)
export function nombreCandidato(candidato, candidatos = []) {
  if (!candidato) return "Todos los candidatos";
  return (candidatos.find((c) => String(c.id) === String(candidato)) || {}).nombre || "Candidato";
}
