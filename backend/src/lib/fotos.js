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

/**
 * Guarda una imagen de identidad gráfica (logo, logo del login, textura) recibida como data URL.
 * Acepta PNG, JPG, WebP y SVG (hasta 2 MB). Al SVG se le rechaza cualquier contenido activo
 * (scripts, manejadores on*, javascript:, foreignObject), porque se sirve desde el mismo dominio.
 * Devuelve { url } o { error } con un mensaje legible.
 */
export function guardarImagenIdentidad(dataUrl, subcarpeta, nombreBase) {
  const m = /^data:image\/(png|jpe?g|webp|svg\+xml);base64,(.+)$/i.exec(dataUrl || "");
  if (!m) return { error: "La imagen debe ser PNG, JPG, WebP o SVG" };
  const tipo = m[1].toLowerCase();
  const ext = tipo === "jpeg" ? "jpg" : tipo === "svg+xml" ? "svg" : tipo;
  const buf = Buffer.from(m[2], "base64");
  if (!buf.length) return { error: "La imagen está vacía" };
  if (buf.length > 2 * 1024 * 1024) return { error: "La imagen pesa más de 2 MB" };
  if (ext === "svg") {
    const txt = buf.toString("utf8");
    if (!/<svg[\s>]/i.test(txt)) return { error: "El archivo no es un SVG válido" };
    if (/<script|<foreignObject|\bon[a-z]+\s*=|javascript:|<iframe|<embed|<object/i.test(txt)) {
      return { error: "El SVG trae contenido activo (scripts o eventos); expórtalo como imagen simple" };
    }
  }
  try {
    const carpeta = path.join(UPLOAD_DIR, subcarpeta);
    fs.mkdirSync(carpeta, { recursive: true });
    const archivo = `${nombreBase}.${ext}`;
    fs.writeFileSync(path.join(carpeta, archivo), buf);
    return { url: `${UPLOAD_URL_BASE.replace(/\/+$/, "")}/${subcarpeta}/${archivo}` };
  } catch (e) {
    console.error("✗ guardarImagenIdentidad:", e.message);
    return { error: "No se pudo guardar la imagen" };
  }
}

/**
 * Fase 5f-2: borra del disco fotos locales a partir de sus URL públicas (las que guardó
 * guardarFotoBase64). Ignora URLs externas y cualquier ruta que salga de UPLOAD_DIR.
 * No lanza; devuelve cuántas borró.
 */
export function borrarFotosLocales(urls) {
  let base;
  try { base = new URL(UPLOAD_URL_BASE, "http://local").pathname.replace(/\/+$/, ""); }
  catch { base = "/uploads"; }
  const raiz = path.resolve(UPLOAD_DIR);
  let n = 0;
  for (const u of urls || []) {
    let ruta = String(u || "");
    try { if (/^https?:\/\//i.test(ruta)) { const x = new URL(ruta); ruta = x.pathname; if (!UPLOAD_URL_BASE.startsWith(x.origin)) continue; } }
    catch { continue; }
    if (!ruta.startsWith(base + "/")) continue;
    const abs = path.resolve(raiz, decodeURIComponent(ruta.slice(base.length + 1)));
    if (!abs.startsWith(raiz + path.sep)) continue;
    try { fs.unlinkSync(abs); n++; } catch (e) { if (e.code !== "ENOENT") console.error("✗ borrar foto:", e.message); }
  }
  return n;
}

/**
 * Copia una imagen de identidad para OTRO cliente, de modo que las dos queden independientes.
 *   · Si la imagen es un archivo subido (bajo UPLOAD_URL_BASE), se duplica el archivo en
 *     <subcarpeta>/<nombreBase>.<ext> y se devuelve la URL de la copia.
 *   · Si es un recurso fijo del sistema (p. ej. «marca/morena/logo.svg», viene con la app y no se
 *     edita ni se borra desde Administración) o una URL externa, se devuelve tal cual.
 * Devuelve { url } o { error }. No lanza.
 */
export function copiarImagenIdentidad(url, subcarpeta, nombreBase) {
  if (!url) return { url: null };
  let base;
  try { base = new URL(UPLOAD_URL_BASE, "http://local").pathname.replace(/\/+$/, ""); }
  catch { base = "/uploads"; }
  let ruta = String(url);
  try {
    if (/^https?:\/\//i.test(ruta)) {
      const x = new URL(ruta);
      if (/^https?:\/\//i.test(UPLOAD_URL_BASE) && !UPLOAD_URL_BASE.startsWith(x.origin)) return { url };
      ruta = x.pathname;
    }
  } catch { return { url }; }
  if (!ruta.startsWith(base + "/")) return { url };
  try {
    const raiz = path.resolve(UPLOAD_DIR);
    const origen = path.resolve(raiz, decodeURIComponent(ruta.slice(base.length + 1)));
    if (!origen.startsWith(raiz + path.sep)) return { error: "Ruta de imagen inválida" };
    if (!fs.existsSync(origen)) return { error: "No se encontró el archivo de la imagen original" };
    const carpeta = path.join(UPLOAD_DIR, subcarpeta);
    fs.mkdirSync(carpeta, { recursive: true });
    const archivo = `${nombreBase}${path.extname(origen).toLowerCase()}`;
    fs.copyFileSync(origen, path.join(carpeta, archivo));
    return { url: `${UPLOAD_URL_BASE.replace(/\/+$/, "")}/${subcarpeta}/${archivo}` };
  } catch (e) {
    console.error("✗ copiarImagenIdentidad:", e.message);
    return { error: "No se pudo copiar la imagen" };
  }
}
