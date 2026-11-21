// apiCampana.js — llamadas al backend dentro de la campaña elegida (fase 5 · bloque 5e).
import { opcionesCampana, urlConCampana } from "./campanaActiva.js";

export const API_BASE = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api";

/** fetch JSON con la campaña; lanza Error con el mensaje del servidor si falla. */
export async function pedirApi(ruta, metodo = "GET", cuerpo) {
  const r = await fetch(API_BASE + ruta, opcionesCampana({
    method: metodo,
    headers: cuerpo !== undefined ? { "Content-Type": "application/json" } : undefined,
    body: cuerpo !== undefined ? JSON.stringify(cuerpo) : undefined,
  }));
  let d = {};
  try { d = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok || d.ok === false) throw new Error(d.error || `Error ${r.status}`);
  return d;
}

export const TIPOS_ARCHIVO = ".pdf,.png,.jpg,.jpeg,.webp,.xml";
export const MAX_ARCHIVO = 10 * 1024 * 1024;

/** Sube un archivo privado ligado a un registro de la campaña. */
export async function subirArchivo(archivo, { entidad, entidadId, rol, titulo }) {
  if (archivo.size > MAX_ARCHIVO) throw new Error("El archivo pesa más de 10 MB");
  const q = new URLSearchParams({ entidad, entidad_id: String(entidadId), rol });
  if (titulo) q.set("titulo", titulo);
  const r = await fetch(`${API_BASE}/archivos?${q}`, opcionesCampana({
    method: "POST",
    headers: { "Content-Type": "application/octet-stream", "x-nombre-archivo": encodeURIComponent(archivo.name) },
    body: archivo,
  }));
  let d = {};
  try { d = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok || d.ok === false) throw new Error(d.error || (r.status === 413 ? "El archivo pesa más de lo permitido" : `Error ${r.status}`));
  return d.archivo;
}

export const urlArchivo = (id) => urlConCampana(`${API_BASE}/archivos/${id}`);

export function pesoLegible(b) {
  if (b == null) return "";
  if (b < 1024) return `${b} B`;
  if (b < 1024 * 1024) return `${Math.round(b / 1024)} KB`;
  return `${(b / 1024 / 1024).toFixed(1)} MB`;
}
