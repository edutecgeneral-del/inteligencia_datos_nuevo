// routes/servicios-urbanos.js
// Router del panel de Servicios Urbanos (multi-tenant).
// Sigue el patrón de los demás routers: importa pool/SCHEMA de db.js,
// llama a la función RPC core.servicios_urbanos_config y devuelve su JSON.

import { Router } from "express";
import { pool, SCHEMA } from "../db.js";

const router = Router();

// GET /api/servicios-urbanos?municipio=1
// Devuelve la config completa del panel para el municipio indicado
// (municipio, programas dinámicos, subcategorías, percepción real).
router.get("/servicios-urbanos", async (req, res) => {
  const municipioId = parseInt(req.query.municipio, 10) || 1;
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.servicios_urbanos_config($1) AS config`,
      [municipioId]
    );
    if (!r.rows.length || !r.rows[0].config) {
      return res.status(404).json({ ok: false, error: "Municipio sin configuración" });
    }
    res.json(r.rows[0].config);
  } catch (err) {
    console.error("✗ /api/servicios-urbanos:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
