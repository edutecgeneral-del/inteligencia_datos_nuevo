// routes/diagnostico.js
// Módulo Diagnóstico del Tablero Electoral (sistema de campañas).
// Devuelve el estado real de sus 5 componentes desde core.diagnostico_config:
// datos donde existen (redes/medios), contrato donde aún no (electoral/encuestas/focus).
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";

const router = Router();

// GET /api/diagnostico?municipio=1
router.get("/diagnostico", async (req, res) => {
  const municipioId = parseInt(req.query.municipio, 10) || 1;
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.diagnostico_config($1) AS config`,
      [municipioId]
    );
    if (!r.rows.length || !r.rows[0].config) {
      return res.status(404).json({ ok: false, error: "Municipio sin configuración" });
    }
    res.json(r.rows[0].config);
  } catch (err) {
    console.error("✗ /api/diagnostico:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
