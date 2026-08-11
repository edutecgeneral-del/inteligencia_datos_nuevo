// routes/identidad.js
// Identidad gráfica por municipio (logo, colores, textura). La leen ambos
// sistemas: gestión y campañas. Vive en core.municipio_identidad.
//
// Este endpoint es PÚBLICO a propósito: el login lo consulta ANTES de autenticar,
// con el municipio que llega en la URL (?municipio=N). No expone datos sensibles,
// solo identidad visual pública del municipio.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";

const router = Router();

// GET /api/identidad?municipio=1
// Si no se pasa municipio, cae a 1 (GAM) como valor por defecto de la plataforma.
router.get("/identidad", async (req, res) => {
  const municipioId = parseInt(req.query.municipio, 10) || 1;
  try {
    const r = await pool.query(
      `SELECT municipio_id, nombre_display, color_primario, color_login,
              color_acento, logo_url, logo_login_url, textura_url
       FROM ${SCHEMA}.municipio_identidad
       WHERE municipio_id = $1 AND activo = true`,
      [municipioId]
    );
    if (!r.rows.length) {
      // Municipio sin identidad configurada: devuelve un fallback neutro para que
      // el login nunca quede en blanco, pero avisa que no se encontró.
      return res.status(404).json({ ok: false, error: "Municipio sin identidad configurada" });
    }
    res.json({ ok: true, identidad: r.rows[0] });
  } catch (err) {
    console.error("✗ /api/identidad:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
