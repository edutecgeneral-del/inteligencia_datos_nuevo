// lib/modulos.js
import { pool, SCHEMA } from "../db.js";

// Verifica que la persona tenga acceso al módulo de captura. Mismo criterio que el
// selector de la app de campo (core.modulos_captura_de): los módulos de campo están
// abiertos a todos los roles; los de gestión piden un rol mayor; los que piden casilla,
// casillas asignadas (o rol de coordinador o superior).
export function exigeModulo(mod) {
  return async (req, res, next) => {
    try {
      const r = await pool.query(
        `SELECT 1 FROM ${SCHEMA}.modulos_captura_de($1, $2) WHERE clave = $3`,
        [req.contexto?.rol_sistema, req.contexto?.membresia_id ?? null, mod]);
      if (!r.rows.length) return res.status(403).json({ ok: false, error: `Módulo '${mod}' no habilitado` });
      next();
    } catch (e) {
      console.error("✗ exigeModulo:", e.message);
      res.status(500).json({ ok: false, error: "Error al validar el módulo" });
    }
  };
}
