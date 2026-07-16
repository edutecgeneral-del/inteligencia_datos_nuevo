// routes/proteccion-civil.js
// Router del panel de Protección Civil (multi-tenant, multi-volcán).
// Sigue el patrón de los demás routers: importa pool/SCHEMA de db.js,
// llama a la función RPC core.proteccion_civil_config y devuelve su JSON.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";

const router = Router();

// GET /api/proteccion-civil?municipio=1
// Devuelve la config completa del panel para el municipio indicado
// (municipio, sismos, clima, volcanes cercanos, percepción real).
router.get("/proteccion-civil", async (req, res) => {
  const municipioId = parseInt(req.query.municipio, 10) || 1;
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.proteccion_civil_config($1) AS config`,
      [municipioId]
    );
    if (!r.rows.length || !r.rows[0].config) {
      return res.status(404).json({ ok: false, error: "Municipio sin configuración" });
    }
    res.json(r.rows[0].config);
  } catch (err) {
    console.error("✗ /api/proteccion-civil:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
