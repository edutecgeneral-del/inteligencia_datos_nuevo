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
// Lee y valida ?fecha=YYYY-MM-DD (o null = histórico).
function fechaParam(q) {
  const f = q?.fecha;
  if (!f || !/^\d{4}-\d{2}-\d{2}$/.test(f)) return null;
  return f;
}

// Lectura directa del snapshot para las capas de promoción (una función genérica en SQL abajo).
router.get("/geoportal/promocion-cobertura", requiereAuth, (req, res) =>
  servirCapaSnapshot(res, resolverAmbito(req), "promocion-cobertura", "geoportal_promocion_cobertura"));
// Puntos de actividades: con ?fecha usa la versión EN VIVO (build con fecha); sin fecha, el snapshot rápido.
router.get("/geoportal/promocion-puntos", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const fecha = fechaParam(req.query);
  try {
    if (fecha) {
      const r = await pool.query(
        `SELECT ${SCHEMA}.geoportal_promocion_puntos_build($1, $2) AS gj`, [ambitoId, fecha]);
      return res.json(r.rows[0].gj);
    }
    const r = await pool.query(`SELECT ${SCHEMA}.geoportal_promocion_puntos($1) AS gj`, [ambitoId]);
    res.json(r.rows[0].gj);
  } catch (e) {
    console.error("geoportal/promocion-puntos", e);
    res.status(500).json({ error: "No se pudo cargar la capa promocion-puntos." });
  }
});
router.get("/geoportal/promocion-rutas", requiereAuth, (req, res) =>
  servirCapaSnapshot(res, resolverAmbito(req), "promocion-rutas", "geoportal_promocion_rutas"));

// Fechas disponibles de actividades (para el selector de calendario).
router.get("/geoportal/promocion-fechas", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.promocion_fechas($1) AS f`, [ambitoId]);
    res.json({ ok: true, fechas: r.rows[0].f });
  } catch (e) {
    console.error("geoportal/promocion-fechas", e);
    res.status(500).json({ ok: false, error: "Error al cargar fechas" });
  }
});

// Métricas del panel derecho (con ?fecha opcional).
router.get("/geoportal/promocion-metricas", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.territorio_promocion_metricas(${SCHEMA}.territorio_campana_activa($1), $2) AS m`,
      [ambitoId, fechaParam(req.query)]);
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
// Se sirven EN VIVO (no snapshot) porque cambian con cada captura.
// Coropleta por sección: cuenta puntos confirmados válidos (trae confirmados/meta/pct/semáforo).
router.get("/geoportal/movilizacion-votantes", requiereAuth, (req, res) =>
  servirCapaSnapshot(res, resolverAmbito(req), "movilizacion-votantes", "geoportal_movilizacion_seccion_build"));

// Capa de PUNTOS: cada persona movilizada (con estatus y validez; inválidos van marcados para atenuar).
router.get("/geoportal/movilizacion-puntos", requiereAuth, (req, res) =>
  servirCapaSnapshot(res, resolverAmbito(req), "movilizacion-puntos", "geoportal_movilizacion_puntos_build"));

// Resumen del ámbito para el panel (confirmados/contactados/transportados/inválidos + meta + semáforo).
router.get("/geoportal/movilizacion-metricas", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.movilizacion_resumen_ambito(${SCHEMA}.territorio_campana_activa($1)) AS m`, [ambitoId]);
    res.json(r.rows[0].m);
  } catch (e) {
    console.error("geoportal/movilizacion-metricas", e);
    res.status(500).json({ error: "No se pudieron cargar las métricas de movilización." });
  }
});

// Semáforo de una sección (al seleccionarla): meta, confirmados, faltan, pct, semáforo.
router.get("/geoportal/movilizacion-seccion/:seccionId", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const seccionId = parseInt(req.params.seccionId, 10);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.movilizacion_semaforo(${SCHEMA}.territorio_campana_activa($1), 'seccion', $2) AS s`,
      [ambitoId, seccionId]);
    res.json(r.rows[0].s);
  } catch (e) {
    console.error("geoportal/movilizacion-seccion", e);
    res.status(500).json({ error: "No se pudo cargar la sección de movilización." });
  }
});

// Semáforo de una casilla (al seleccionarla): mismos umbrales, por casilla de una sección.
router.get("/geoportal/movilizacion-casilla/:seccionId/:casilla", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const seccionId = parseInt(req.params.seccionId, 10);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.movilizacion_semaforo(${SCHEMA}.territorio_campana_activa($1), 'casilla', $2, $3) AS s`,
      [ambitoId, seccionId, req.params.casilla]);
    res.json(r.rows[0].s);
  } catch (e) {
    console.error("geoportal/movilizacion-casilla", e);
    res.status(500).json({ error: "No se pudo cargar la casilla de movilización." });
  }
});

// Capa de CASILLAS (puntos reales del catálogo): coloreadas por su semáforo de movilización.
router.get("/geoportal/movilizacion-casillas", requiereAuth, (req, res) =>
  servirCapaSnapshot(res, resolverAmbito(req), "movilizacion-casillas", "geoportal_movilizacion_casillas_build"));

// Capa BASE de casillas (referencia): puntos coloreados/filtrados por familia (básica/contigua/…).
router.get("/geoportal/casillas-base", requiereAuth, (req, res) =>
  servirCapaSnapshot(res, resolverAmbito(req), "casillas-base", "geoportal_casillas_base_build"));

// Opciones de los filtros multiescala del ámbito (según ambito_escala): listas por escala.
router.get("/geoportal/filtro-opciones", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.geoportal_filtro_opciones($1) AS o`, [ambitoId]);
    res.json(r.rows[0].o);
  } catch (e) {
    console.error("geoportal/filtro-opciones", e);
    res.status(500).json({ error: "No se pudieron cargar las opciones de filtro." });
  }
});

export default router;
