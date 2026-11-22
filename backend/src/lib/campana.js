// lib/campana.js
// Ejecuta consultas "dentro" de la campaña elegida por el usuario.
//
// Las funciones SQL del tablero reciben el ámbito y obtienen la campaña con
// core.territorio_campana_activa(ámbito). Esa función lee la variable de transacción
// app.campana_id: devuelve esa campaña si es de ese ámbito; si no hay campaña fijada,
// devuelve NULL (los datos son de la campaña, nunca «la activa del ámbito»).
//
// Uso (siempre después de requierePermiso, que valida el acceso y deja req.contexto):
//   const r = await consultaCampana(req, `SELECT core.fn($1) AS x`, [req.contexto.ambito_id]);
//
// Cada llamada abre una transacción corta: BEGIN + set_config local → consulta → COMMIT.
// set_config(..., true) solo vive en esa transacción, así no se filtra a otras peticiones
// que reutilicen la misma conexión del pool.
import { pool } from "../db.js";

export async function enCampana(campanaId, fn) {
  const id = Number.parseInt(campanaId, 10);
  if (!Number.isInteger(id) || id <= 0) throw new Error("Campaña inválida");
  const cliente = await pool.connect();
  try {
    // id es un entero validado arriba: es seguro interpolarlo (permite un solo viaje).
    await cliente.query(`BEGIN; SELECT set_config('app.campana_id', '${id}', true)`);
    const r = await fn(cliente);
    await cliente.query("COMMIT");
    return r;
  } catch (e) {
    try { await cliente.query("ROLLBACK"); } catch { /* conexión ya cerrada */ }
    throw e;
  } finally {
    cliente.release();
  }
}

/** Atajo: una sola consulta en la campaña del contexto de la petición. */
export function consultaCampana(req, sql, params = []) {
  return enCampana(req.contexto.campana_id, (c) => c.query(sql, params));
}
