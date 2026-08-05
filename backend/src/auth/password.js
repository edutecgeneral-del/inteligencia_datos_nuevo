// auth/password.js
// Hash y verificación de contraseñas con scrypt (node:crypto) — sin dependencias externas.
// scrypt es memory-hard: encarece los ataques por GPU, a diferencia de un SHA simple.
//
// Formato almacenado en core.usuarios.password_hash:
//   scrypt$N$r$p$<salt_base64>$<hash_base64>
// Guardar los parámetros junto al hash permite subirlos en el futuro sin invalidar
// las contraseñas ya existentes: cada hash se verifica con los suyos.
import { randomBytes, scrypt as _scrypt, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";

const scrypt = promisify(_scrypt);

// Parámetros por defecto. N debe ser potencia de 2; 16384 ≈ 16 MB de memoria por hash.
const N = 16384;
const R = 8;
const P = 1;
const KEYLEN = 64;
const SALT_BYTES = 16;

/** Genera el hash de una contraseña en claro. */
export async function hashPassword(plano) {
  if (typeof plano !== "string" || plano.length === 0) {
    throw new Error("La contraseña no puede estar vacía");
  }
  const salt = randomBytes(SALT_BYTES);
  const hash = await scrypt(plano, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${hash.toString("base64")}`;
}

/**
 * Verifica una contraseña contra el hash almacenado.
 * Devuelve false ante cualquier formato inesperado en vez de lanzar,
 * para que un registro corrupto no tumbe el login.
 */
export async function verifyPassword(plano, almacenado) {
  try {
    if (typeof plano !== "string" || typeof almacenado !== "string") return false;

    const partes = almacenado.split("$");
    if (partes.length !== 6 || partes[0] !== "scrypt") return false;

    const [, nStr, rStr, pStr, saltB64, hashB64] = partes;
    const n = parseInt(nStr, 10);
    const r = parseInt(rStr, 10);
    const p = parseInt(pStr, 10);
    if (!n || !r || !p) return false;

    const salt = Buffer.from(saltB64, "base64");
    const esperado = Buffer.from(hashB64, "base64");

    // maxmem debe alcanzar para los parámetros guardados (por defecto Node permite 32 MB).
    const maxmem = 256 * n * r * 2;
    const calculado = await scrypt(plano, salt, esperado.length, { N: n, r, p, maxmem });

    // Comparación en tiempo constante: no revela cuántos bytes coincidieron.
    if (calculado.length !== esperado.length) return false;
    return timingSafeEqual(calculado, esperado);
  } catch {
    return false;
  }
}
