// routes/seguridad.js
// Router del panel de Seguridad ciudadana (variante 9c, en tarjetas).
// Sigue el patrón de los demás routers: importa pool/SCHEMA de db.js,
// llama a core.seguridad_config y devuelve su JSON.
//
// Percepción REAL desde core.eventos; la incidencia oficial (SESNSP) viene
// marcada como pendiente mientras core.incidencia_oficial esté vacía.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";

const router = Router();

// GET /api/seguridad?municipio=1
router.get("/seguridad", async (req, res) => {
  const municipioId = parseInt(req.query.municipio, 10) || 1;
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.seguridad_config($1) AS config`,
      [municipioId]
    );
    if (!r.rows.length || !r.rows[0].config) {
      return res.status(404).json({ ok: false, error: "Municipio sin configuración" });
    }
    res.json(r.rows[0].config);
  } catch (err) {
    console.error("✗ /api/seguridad:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
