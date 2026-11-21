// lib/archivos.js — Archivos PRIVADOS de la campaña (fase 5 · bloque 5e).
//
// A diferencia de las fotos (lib/fotos.js, carpeta pública servida por nginx), estos documentos
// (acuses del INE, evidencias, expedientes, comprobantes y facturas XML) se guardan fuera de
// cualquier carpeta pública y solo se entregan por /api/archivos/:id a quien tenga sesión y acceso
// a la campaña.
//   ARCHIVOS_DIR  carpeta física (por defecto ./archivos_privados junto al backend)
import fs from "fs";
import path from "path";
import crypto from "crypto";

export const ARCHIVOS_DIR = path.resolve(process.env.ARCHIVOS_DIR || "./archivos_privados");
export const MAX_BYTES = 10 * 1024 * 1024;

// Tipo real por el contenido (no por la extensión ni por lo que diga el navegador).
export function detectarTipo(buf) {
  if (!buf || !buf.length) return null;
  const ini = buf.subarray(0, 16);
  if (ini.subarray(0, 5).toString("latin1") === "%PDF-") return { mime: "application/pdf", ext: "pdf" };
  if (ini.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { mime: "image/png", ext: "png" };
  if (ini[0] === 0xff && ini[1] === 0xd8 && ini[2] === 0xff) return { mime: "image/jpeg", ext: "jpg" };
  if (ini.subarray(0, 4).toString("latin1") === "RIFF" && ini.subarray(8, 12).toString("latin1") === "WEBP") return { mime: "image/webp", ext: "webp" };
  // XML (p. ej. el CFDI): texto UTF-8 que empieza con "<" tras un BOM o espacios, sin bytes nulos.
  const cabeza = buf.subarray(0, Math.min(buf.length, 4096));
  if (!cabeza.includes(0)) {
    const txt = cabeza.toString("utf8").replace(/^﻿/, "").trimStart();
    if (/^<(\?xml|[A-Za-z_][\w.:-]*[\s>/])/.test(txt)) return { mime: "application/xml", ext: "xml" };
  }
  return null;
}

/** Nombre legible y seguro para mostrar y descargar (sin rutas ni caracteres de control). */
export function limpiarNombre(nombre, ext) {
  let n = String(nombre || "").split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f"]/g, "").trim();
  if (!n) n = `archivo.${ext}`;
  return n.slice(0, 160);
}

/** Guarda el contenido y devuelve la ruta relativa (campaña/entidad/aleatorio.ext). */
export function guardarArchivo(buf, campanaId, entidad, ext) {
  const relativa = path.posix.join(String(campanaId), entidad, `${crypto.randomUUID()}.${ext}`);
  const destino = rutaAbsoluta(relativa);
  fs.mkdirSync(path.dirname(destino), { recursive: true });
  fs.writeFileSync(destino, buf, { flag: "wx" });
  return relativa;
}

/** Ruta absoluta de una ruta relativa guardada; nunca sale de ARCHIVOS_DIR. */
export function rutaAbsoluta(relativa) {
  const abs = path.resolve(ARCHIVOS_DIR, relativa);
  if (!abs.startsWith(ARCHIVOS_DIR + path.sep)) throw new Error("Ruta de archivo inválida");
  return abs;
}

/** Borra del disco (no lanza si ya no existe). */
export function borrarDelDisco(relativas) {
  for (const r of relativas || []) {
    try { fs.unlinkSync(rutaAbsoluta(r)); } catch (e) { if (e.code !== "ENOENT") console.error("✗ borrar archivo:", e.message); }
  }
}

// Qué registros pueden llevar archivos, su tabla y los roles permitidos.
export const ENTIDADES = {
  agenda_evento:    { tabla: "agenda_evento",    roles: ["acuse_ine", "documento"] },
  legal_hito:       { tabla: "legal_hito",       roles: ["documento"] },
  legal_denuncia:   { tabla: "legal_denuncia",   roles: ["expediente", "evidencia"] },
  legal_movimiento: { tabla: "legal_movimiento", roles: ["comprobante", "cfdi"] },
};

/**
 * Borra los archivos (filas) de un registro dentro de una transacción y devuelve sus rutas,
 * para quitarlos del disco después del COMMIT.
 */
export async function quitarArchivosDe(db, schema, campanaId, entidad, entidadId) {
  const r = await db.query(
    `DELETE FROM ${schema}.campana_archivo WHERE campana_id = $1 AND entidad = $2 AND entidad_id = $3 RETURNING ruta`,
    [campanaId, entidad, entidadId]);
  return r.rows.map((x) => x.ruta);
}
