// routes/geoportal.js
// MÓDULO 3 — TERRITORIO (sistema de campañas).
// Geoportal unificado — F1: capas base (secciones y UT).
// Mismo patrón de auth y ámbito que territorio.js: ámbito desde la sesión,
// override por ?ambito= sólo para admin.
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

// GET /api/geoportal/seccion-base  -> GeoJSON de secciones del ámbito con tooltip
router.get("/geoportal/seccion-base", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.geoportal_seccion_base($1) AS gj`, [ambitoId]);
    res.json(r.rows[0].gj);
  } catch (e) {
    console.error("geoportal/seccion-base", e);
    res.status(500).json({ error: "No se pudo cargar la capa de secciones." });
  }
});

// GET /api/geoportal/ut-base  -> GeoJSON de UT/colonias del ámbito con tooltip
router.get("/geoportal/ut-base", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.geoportal_ut_base($1) AS gj`, [ambitoId]);
    res.json(r.rows[0].gj);
  } catch (e) {
    console.error("geoportal/ut-base", e);
    res.status(500).json({ error: "No se pudo cargar la capa de unidades territoriales." });
  }
});

// ───────── PROMOCIÓN DEL VOTO ─────────
// Capas (leen del snapshot precalculado, por la campaña activa del ámbito).
async function servirCapaSnapshot(res, ambitoId, capa, fnLectura) {
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.${fnLectura}($1) AS gj`, [ambitoId]);
    res.json(r.rows[0].gj);
  } catch (e) {
    console.error("geoportal/" + capa, e);
    res.status(500).json({ error: "No se pudo cargar la capa " + capa + "." });
  }
}
// Lectura directa del snapshot para las capas de promoción (una función genérica en SQL abajo).
router.get("/geoportal/promocion-cobertura", requiereAuth, (req, res) =>
  servirCapaSnapshot(res, resolverAmbito(req), "promocion-cobertura", "geoportal_promocion_cobertura"));
router.get("/geoportal/promocion-puntos", requiereAuth, (req, res) =>
  servirCapaSnapshot(res, resolverAmbito(req), "promocion-puntos", "geoportal_promocion_puntos"));
router.get("/geoportal/promocion-rutas", requiereAuth, (req, res) =>
  servirCapaSnapshot(res, resolverAmbito(req), "promocion-rutas", "geoportal_promocion_rutas"));

// Métricas del panel derecho.
router.get("/geoportal/promocion-metricas", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.territorio_promocion_metricas(${SCHEMA}.territorio_campana_activa($1)) AS m`, [ambitoId]);
    res.json(r.rows[0].m);
  } catch (e) {
    console.error("geoportal/promocion-metricas", e);
    res.status(500).json({ error: "No se pudieron cargar las métricas de promoción." });
  }
});

// Métricas de una sección (al seleccionarla).
router.get("/geoportal/promocion-seccion/:seccionId", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const seccionId = parseInt(req.params.seccionId, 10);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.territorio_promocion_seccion(${SCHEMA}.territorio_campana_activa($1), $2) AS s`,
      [ambitoId, seccionId]);
    res.json(r.rows[0].s);
  } catch (e) {
    console.error("geoportal/promocion-seccion", e);
    res.status(500).json({ error: "No se pudieron cargar las métricas de la sección." });
  }
});

// Detalle de una actividad (al seleccionar un punto) + todas sus fotos.
router.get("/geoportal/promocion-actividad/:id", requiereAuth, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.territorio_actividad_detalle($1) AS d`, [id]);
    res.json(r.rows[0].d);
  } catch (e) {
    console.error("geoportal/promocion-actividad", e);
    res.status(500).json({ error: "No se pudo cargar el detalle de la actividad." });
  }
});

// ───────── MOVILIZACIÓN Y DEFENSA DEL VOTO ─────────
// Capa coroplética "Votantes movilizados" (por la campaña activa del ámbito).
router.get("/geoportal/movilizacion-votantes", requiereAuth, (req, res) =>
  servirCapaSnapshot(res, resolverAmbito(req), "movilizacion-votantes", "geoportal_movilizacion_seccion"));

// Métricas del panel (total confirmados/contactados + semáforo).
router.get("/geoportal/movilizacion-metricas", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.territorio_movilizacion_metricas(${SCHEMA}.territorio_campana_activa($1)) AS m`, [ambitoId]);
    res.json(r.rows[0].m);
  } catch (e) {
    console.error("geoportal/movilizacion-metricas", e);
    res.status(500).json({ error: "No se pudieron cargar las métricas de movilización." });
  }
});

// Detalle por sección (contactados y confirmados).
router.get("/geoportal/movilizacion-seccion/:seccionId", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const seccionId = parseInt(req.params.seccionId, 10);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.territorio_movilizacion_seccion(${SCHEMA}.territorio_campana_activa($1), $2) AS s`,
      [ambitoId, seccionId]);
    res.json(r.rows[0].s);
  } catch (e) {
    console.error("geoportal/movilizacion-seccion", e);
    res.status(500).json({ error: "No se pudo cargar la sección de movilización." });
  }
});

export default router;
