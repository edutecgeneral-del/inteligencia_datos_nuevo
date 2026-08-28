// lib/fotos.js
// Almacenamiento de fotos en disco, parametrizado por entorno (no hardcodea rutas).
//   UPLOAD_DIR       carpeta física donde se guardan (local: ~/uploads ; VPS: /var/www/inteli_uploads)
//   UPLOAD_URL_BASE  prefijo público con el que se sirven (local: http://localhost:3001/uploads ; VPS: /uploads)
// En local Express sirve la carpeta con express.static; en el VPS la sirve nginx.
import fs from "fs";
import path from "path";

export const UPLOAD_DIR = process.env.UPLOAD_DIR || path.resolve("./uploads");
export const UPLOAD_URL_BASE = process.env.UPLOAD_URL_BASE || "/uploads";

/**
 * Guarda una imagen recibida como data URL base64 y devuelve su URL pública (según UPLOAD_URL_BASE),
 * o null si el dato no es una imagen válida. No lanza: una foto que falla no debe tumbar la captura.
 * @param {string} dataUrl  "data:image/jpeg;base64,...."
 * @param {string} subcarpeta  ej. "movilizacion/12"
 * @param {string} nombreBase  nombre sin extensión (único)
 */
export function guardarFotoBase64(dataUrl, subcarpeta, nombreBase) {
  try {
    const m = /^data:image\/(png|jpe?g|webp);base64,(.+)$/i.exec(dataUrl || "");
    if (!m) return null;
    const ext = m[1].toLowerCase() === "jpeg" ? "jpg" : m[1].toLowerCase();
    const buf = Buffer.from(m[2], "base64");
    if (!buf.length) return null;
    const carpeta = path.join(UPLOAD_DIR, subcarpeta);
    fs.mkdirSync(carpeta, { recursive: true });
    const archivo = `${nombreBase}.${ext}`;
    fs.writeFileSync(path.join(carpeta, archivo), buf);
    // URL pública: une base + subcarpeta + archivo sin romper el "http://"
    return `${UPLOAD_URL_BASE.replace(/\/+$/, "")}/${subcarpeta}/${archivo}`;
  } catch (e) {
    console.error("✗ guardarFotoBase64:", e.message);
    return null;
  }
}
