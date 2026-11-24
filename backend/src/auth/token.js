// auth/token.js
// Token de sesión firmado con HMAC-SHA256 (node:crypto) — sin dependencias externas.
// Es un JWT compacto hecho a mano: mismo formato base64url(header).base64url(payload).firma,
// pero sin arrastrar la librería completa ni sus modos de firma innecesarios.
//
// El secreto vive en process.env.JWT_SECRET (ver .env.example). Si falta, el módulo
// falla al arrancar a propósito: un secreto por defecto en producción es una puerta abierta.
import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";

const SECRETO = process.env.JWT_SECRET;
if (!SECRETO || SECRETO.length < 32) {
  throw new Error(
    "Falta JWT_SECRET en el .env (mínimo 32 caracteres). " +
    "Genera uno con: node -e \"console.log(require('crypto').randomBytes(48).toString('base64url'))\""
  );
}

// Vigencia de la sesión.
export const VIGENCIA_SEGUNDOS = 60 * 60 * 8; // 8 horas

const b64url = (buf) => Buffer.from(buf).toString("base64url");
const firmar = (datos) => createHmac("sha256", SECRETO).update(datos).digest();

/** Emite un token para el usuario indicado. */
export function emitirToken({ id, usuario, rol, municipio_id, via }) {
  const ahora = Math.floor(Date.now() / 1000);
  const payload = {
    sub: id,
    usuario,
    rol,
    municipio_id,
    ...(via ? { via } : {}), // 'campo' = entró con código a la app de campo (candado de GPS)
    iat: ahora,
    exp: ahora + VIGENCIA_SEGUNDOS,
    jti: randomBytes(8).toString("hex"),
  };
  const cabecera = b64url(JSON.stringify({ alg: "HS256", typ: "JWT" }));
  const cuerpo = b64url(JSON.stringify(payload));
  const firma = b64url(firmar(`${cabecera}.${cuerpo}`));
  return `${cabecera}.${cuerpo}.${firma}`;
}

/**
 * Verifica un token. Devuelve el payload si es válido y no expiró, o null.
 * Nunca lanza: un token manipulado es un caso esperado, no un error del servidor.
 */
export function verificarToken(token) {
  try {
    if (typeof token !== "string") return null;
    const partes = token.split(".");
    if (partes.length !== 3) return null;

    const [cabecera, cuerpo, firmaRecibida] = partes;

    const esperada = firmar(`${cabecera}.${cuerpo}`);
    const recibida = Buffer.from(firmaRecibida, "base64url");
    if (recibida.length !== esperada.length) return null;
    if (!timingSafeEqual(recibida, esperada)) return null;

    const payload = JSON.parse(Buffer.from(cuerpo, "base64url").toString("utf8"));
    if (!payload.exp || payload.exp < Math.floor(Date.now() / 1000)) return null;

    return payload;
  } catch {
    return null;
  }
}

// Nombre y opciones de la cookie de sesión.
export const COOKIE_NOMBRE = "gam_sesion";

export function opcionesCookie() {
  return {
    httpOnly: true,                                   // inaccesible desde JavaScript: protege ante XSS
    secure: process.env.NODE_ENV === "production",    // solo por HTTPS en producción
    sameSite: "lax",                                  // evita envío en peticiones de terceros
    maxAge: VIGENCIA_SEGUNDOS * 1000,
    path: "/",
  };
}
