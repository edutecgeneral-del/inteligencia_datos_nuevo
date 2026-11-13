// lib/credenciales.js
// Contraseñas de acceso al TABLERO para coordinadores y admins de cliente (fase 1).
//
// Los capturistas entran a la app de campo con su código de acceso. Los roles que
// consultan el tablero (rol_sistema.puede_consultar) necesitan usuario y contraseña:
// al darlos de alta, o desde el Directorio, se genera una contraseña temporal que se
// muestra UNA sola vez a quien la generó para que se la entregue a la persona.
import { randomInt } from "node:crypto";
import { SCHEMA } from "../db.js";
import { hashPassword } from "../auth/password.js";

// Sin caracteres que se confunden al dictarlos o copiarlos (0/O, 1/l/I).
const ALFABETO = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";

/** Contraseña aleatoria criptográficamente segura (12 caracteres ≈ 70 bits). */
export function generarContrasena(largo = 12) {
  let s = "";
  for (let i = 0; i < largo; i++) s += ALFABETO[randomInt(ALFABETO.length)];
  return s;
}

/** ¿Este rol de sistema entra al tablero (y por tanto necesita contraseña)? */
export async function rolUsaTablero(db, rol) {
  const r = await db.query(
    `SELECT puede_consultar FROM ${SCHEMA}.rol_sistema WHERE clave = $1 AND activo`, [rol]);
  return r.rows[0]?.puede_consultar === true;
}

/**
 * Asigna una contraseña nueva al usuario y lo habilita para el tablero de Campañas.
 * Devuelve { usuario, password } (la contraseña en claro solo vive en esta respuesta).
 */
export async function asignarContrasena(db, usuarioId) {
  const password = generarContrasena();
  const hash = await hashPassword(password);
  const r = await db.query(
    `UPDATE ${SCHEMA}.usuarios
        SET password_hash = $1, sistema = 'campanas',
            intentos_fallidos = 0, bloqueado_hasta = NULL, actualizado_en = now()
      WHERE id = $2
      RETURNING usuario`,
    [hash, usuarioId]);
  if (!r.rows.length) throw new Error("Usuario no encontrado");
  return { usuario: r.rows[0].usuario, password };
}
