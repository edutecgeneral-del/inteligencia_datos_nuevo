// routes/modulos-electorales.js
// Router de los módulos del Tablero Electoral (sistema de campañas).
// Calca el patrón de routes/pilares.js: lee core.modulos_electorales y expone
// un campo `navegable` derivado del estado, para que el front no decida reglas.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { sesionOpcional, esSuperusuarioBD } from "../middleware/auth.js";

const router = Router();

// GET /api/modulos-electorales
// Los módulos marcados solo_superusuario (p. ej. Administración) solo se listan al
// superusuario / admin global; el resto los ve todos (fase 5). Fase 5f: permiso_campana
// dice qué permiso de la campaña elegida hace falta para listarlo (lo filtra HomeCampanas,
// que conoce la campaña); el panel y sus rutas lo exigen de todos modos en el backend.
router.get("/modulos-electorales", sesionOpcional, async (req, res) => {
  try {
    const esSuper = await esSuperusuarioBD(req.usuario?.id);
    const r = await pool.query(
      `SELECT id, clave, nombre, descripcion, icono, color, orden, estado,
              preview_tipo, preview_url, permiso_campana,
              (estado = 'implementado') AS navegable
       FROM ${SCHEMA}.modulos_electorales
       WHERE NOT solo_superusuario OR $1
       ORDER BY orden`,
      [esSuper]
    );
    res.json({ ok: true, modulos: r.rows });
  } catch (err) {
    console.error("✗ /api/modulos-electorales:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
