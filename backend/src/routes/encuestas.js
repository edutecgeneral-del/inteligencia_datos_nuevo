// routes/encuestas.js
// Componente 2.2 (Encuestas) del Diagnóstico — sistema de campañas.
// GET /api/encuestas?ambito=N → core.encuestas_config(ambito)
// El ámbito sale de la sesión (req.usuario.municipio_id); un superusuario
// (rol 'admin') puede mirar otro con ?ambito=N.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth } from "../middleware/auth.js";

const router = Router();

function ambitoDe(req) {
  const m = req.usuario && req.usuario.municipio_id;
  return Number.isInteger(m) ? m : 1;
}
function esSuperusuario(req) {
  return (req.usuario && req.usuario.rol) === "admin";
}

router.get("/encuestas", requiereAuth, async (req, res) => {
  let ambitoId = ambitoDe(req);
  if (esSuperusuario(req)) {
    const a = parseInt(req.query.ambito, 10);
    if (Number.isInteger(a)) ambitoId = a;
  }
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.encuestas_config($1) AS cfg`,
      [ambitoId]
    );
    const cfg = r.rows[0] && r.rows[0].cfg;
    if (!cfg) return res.status(404).json({ ok: false, error: "Ámbito no encontrado" });
    res.json(cfg);
  } catch (err) {
    console.error("✗ /api/encuestas:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
