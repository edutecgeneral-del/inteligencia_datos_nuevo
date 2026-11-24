// lib/roles.js
// Rol con el que una persona da de alta y edita en Altas y Directorio.
//
// Para los permisos generales, el superusuario (o admin global) actúa como admin de cliente de
// la campaña (core.usuario_permisos). Pero en Altas y Directorio debe poder dar de alta y editar
// a TODOS los roles, admin de cliente incluido; para eso se usa el rol de sistema
// «superusuario» (orden más alto, nunca asignado a una membresía).
import { SCHEMA } from "../db.js";

export const esSuperusuario = (ctx) => ctx?.es_superusuario === true || ctx?.es_admin_global === true;

export const rolEfectivo = (ctx) => (esSuperusuario(ctx) ? "superusuario" : ctx?.rol_sistema);

// Límite de admins del cliente (usuarios distintos con rol admin_cliente activo en sus campañas).
// Devuelve el mensaje de error, o null si todavía hay lugar.
export async function excedeLimiteAdmins(db, clienteId, nuevos = 1) {
  const r = await db.query(
    `SELECT c.max_admins,
            (SELECT count(DISTINCT m.usuario_id) FROM ${SCHEMA}.membresia m JOIN ${SCHEMA}.campana ca ON ca.id = m.campana_id
              WHERE ca.cliente_id = c.id AND m.rol_sistema = 'admin_cliente' AND m.activo AND m.eliminado IS NOT TRUE) AS n
       FROM ${SCHEMA}.cliente c WHERE c.id = $1`, [clienteId]);
  const x = r.rows[0];
  if (x?.max_admins != null && Number(x.n) + nuevos > Number(x.max_admins)) {
    return `El cliente ya tiene ${x.n} administrador(es) y su límite es ${x.max_admins}`;
  }
  return null;
}
