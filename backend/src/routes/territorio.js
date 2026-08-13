// routes/territorio.js
// MÓDULO 3 — TERRITORIO (sistema de campañas).
// Apartado 2: Mapa de Promoción del Voto.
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
function resolverAmbito(req) {
  let ambitoId = ambitoDe(req);
  if (esSuperusuario(req)) {
    const a = parseInt(req.query.ambito, 10);
    if (Number.isInteger(a)) ambitoId = a;
  }
  return ambitoId;
}

// Config general: catálogos, cobertura, plan de ruta
router.get("/territorio/promocion", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.territorio_promocion_config($1) AS cfg`, [ambitoId]);
    res.json(r.rows[0].cfg || { estado: "sin_datos" });
  } catch (err) {
    console.error("✗ /api/territorio/promocion:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// GeoJSON del coroplético (secciones con conteo de actividades)
router.get("/territorio/mapa", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.territorio_mapa_geojson($1) AS gj`, [ambitoId]);
    res.json(r.rows[0].gj || { type: "FeatureCollection", features: [] });
  } catch (err) {
    console.error("✗ /api/territorio/mapa:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Puntos de actividades, con filtros opcionales ?actividad=ID&tipo=ID
router.get("/territorio/puntos", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const actividad = parseInt(req.query.actividad, 10);
  const tipo = parseInt(req.query.tipo, 10);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.territorio_actividades_puntos($1, $2, $3) AS pts`,
      [ambitoId, Number.isInteger(actividad) ? actividad : null, Number.isInteger(tipo) ? tipo : null]
    );
    res.json(r.rows[0].pts || []);
  } catch (err) {
    console.error("✗ /api/territorio/puntos:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Detalle de una actividad (panel lateral + fotos)
router.get("/territorio/actividad/:id", requiereAuth, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ ok: false, error: "id inválido" });
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.territorio_actividad_detalle($1) AS det`, [id]);
    res.json(r.rows[0].det || null);
  } catch (err) {
    console.error("✗ /api/territorio/actividad:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
