// routes/geoportal.js
// MÓDULO 3 — TERRITORIO (sistema de campañas).
// Geoportal unificado: capas base, promoción del voto y movilización.
//
// Fase 1 (contexto de campaña): todas las rutas trabajan sobre la CAMPAÑA ELEGIDA.
//   · La campaña llega en la cabecera 'x-campana-id' (o ?campana_id=).
//   · requierePermiso('consultar') valida que el usuario tenga acceso a esa campaña
//     (membresía de coordinador / admin de cliente, o admin global) y deja en
//     req.contexto { campana_id, ambito_id, cliente_id, rol_sistema, permisos }.
//   · El ámbito SIEMPRE sale de la campaña (req.contexto.ambito_id); se ignora ?ambito=.
//   · Las funciones SQL que reciben ámbito se ejecutan con consultaCampana(), que fija
//     app.campana_id para que core.territorio_campana_activa() devuelva la campaña elegida.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { consultaCampana } from "../lib/campana.js";

const router = Router();
const acceso = [requiereAuth, requierePermiso("consultar")];

// Lee y valida ?fecha=YYYY-MM-DD (o null = histórico).
function fechaParam(q) {
  const f = q?.fecha;
  if (!f || !/^\d{4}-\d{2}-\d{2}$/.test(f)) return null;
  return f;
}

// Sirve una capa GeoJSON calculada por una función f(ámbito) en la campaña elegida.
async function servirCapa(req, res, capa, fn) {
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.${fn}($1) AS gj`, [req.contexto.ambito_id]);
    res.json(r.rows[0].gj);
  } catch (e) {
    console.error("geoportal/" + capa, e.message);
    res.status(500).json({ error: "No se pudo cargar la capa " + capa + "." });
  }
}

// ───────── CAPAS BASE (geografía + electoral del ámbito de la campaña) ─────────
// La geometría y los datos geográficos/electorales salen de la copia compartida del ámbito
// (geoportal_snapshot, con control de versión). Sobre ella, la función agrega lo que es de la
// CAMPAÑA ELEGIDA: clasificación y margen (según su partido de referencia) y su relato.
// Por eso se ejecutan con consultaCampana (fase 2).

router.get("/geoportal/seccion-base", ...acceso, async (req, res) => {
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.geoportal_seccion_base($1) AS gj`, [req.contexto.ambito_id]);
    res.json(r.rows[0].gj);
  } catch (e) {
    console.error("geoportal/seccion-base", e.message);
    res.status(500).json({ error: "No se pudo cargar la capa de secciones." });
  }
});

router.get("/geoportal/ut-base", ...acceso, async (req, res) => {
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.geoportal_ut_base($1) AS gj`, [req.contexto.ambito_id]);
    res.json(r.rows[0].gj);
  } catch (e) {
    console.error("geoportal/ut-base", e.message);
    res.status(500).json({ error: "No se pudo cargar la capa de unidades territoriales." });
  }
});

// Capa BASE de casillas (referencia del catálogo, sin datos de campaña).
router.get("/geoportal/casillas-base", ...acceso, (req, res) =>
  servirCapa(req, res, "casillas-base", "geoportal_casillas_base_build"));

// Opciones de los filtros multiescala del ámbito (según ambito_escala).
router.get("/geoportal/filtro-opciones", ...acceso, async (req, res) => {
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.geoportal_filtro_opciones($1) AS o`, [req.contexto.ambito_id]);
    res.json(r.rows[0].o);
  } catch (e) {
    console.error("geoportal/filtro-opciones", e.message);
    res.status(500).json({ error: "No se pudieron cargar las opciones de filtro." });
  }
});

// ───────── PROMOCIÓN DEL VOTO ─────────
// En vivo (no snapshot): el snapshot es por ámbito y no distingue campañas.

// Capa de secciones (fase 6b): cobertura, avance y actividades realizadas por sección,
// acumuladas a la fecha del calendario (?fecha=, o a hoy).
router.get("/geoportal/promocion-cobertura", ...acceso, async (req, res) => {
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.geoportal_promocion_secciones_build($1, $2) AS gj`,
      [req.contexto.ambito_id, fechaParam(req.query)]);
    res.json(r.rows[0].gj);
  } catch (e) {
    console.error("geoportal/promocion-cobertura", e.message);
    res.status(500).json({ error: "No se pudo cargar la capa promocion-cobertura." });
  }
});

router.get("/geoportal/promocion-puntos", ...acceso, async (req, res) => {
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.geoportal_promocion_puntos_build($1, $2) AS gj`,
      [req.contexto.ambito_id, fechaParam(req.query)]);
    res.json(r.rows[0].gj);
  } catch (e) {
    console.error("geoportal/promocion-puntos", e.message);
    res.status(500).json({ error: "No se pudo cargar la capa promocion-puntos." });
  }
});

router.get("/geoportal/promocion-rutas", ...acceso, (req, res) =>
  servirCapa(req, res, "promocion-rutas", "geoportal_promocion_rutas_build"));

// Fechas disponibles de actividades (para el selector de calendario).
router.get("/geoportal/promocion-fechas", ...acceso, async (req, res) => {
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.promocion_fechas($1) AS f`, [req.contexto.ambito_id]);
    res.json({ ok: true, fechas: r.rows[0].f });
  } catch (e) {
    console.error("geoportal/promocion-fechas", e.message);
    res.status(500).json({ ok: false, error: "Error al cargar fechas" });
  }
});

// Indicadores generales (fase 6b): avance general, cobertura, avance por actividad con su
// unidad, brigadas y equipos activos. Con ?fecha: acumulado a ese día + lo hecho ese día.
router.get("/geoportal/promocion-metricas", ...acceso, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.promocion_indicadores($1, $2) AS m`,
      [req.contexto.campana_id, fechaParam(req.query)]);
    res.json(r.rows[0].m);
  } catch (e) {
    console.error("geoportal/promocion-metricas", e.message);
    res.status(500).json({ error: "No se pudieron cargar las métricas de promoción." });
  }
});

// Detalle de una sección al seleccionarla (fase 6b): cobertura, avance, qué actividades
// se hicieron, equipos y brigadas; acumulado a la fecha del calendario.
router.get("/geoportal/promocion-seccion/:seccionId", ...acceso, async (req, res) => {
  const seccionId = parseInt(req.params.seccionId, 10);
  if (!Number.isInteger(seccionId)) return res.status(400).json({ error: "Sección inválida." });
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.promocion_seccion_detalle($1, $2, $3) AS s`,
      [req.contexto.campana_id, seccionId, fechaParam(req.query)]);
    res.json(r.rows[0].s);
  } catch (e) {
    console.error("geoportal/promocion-seccion", e.message);
    res.status(500).json({ error: "No se pudieron cargar las métricas de la sección." });
  }
});

// Detalle de una actividad (al seleccionar un punto) + sus fotos.
// Solo si la actividad pertenece a la campaña elegida.
router.get("/geoportal/promocion-actividad/:id", ...acceso, async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!Number.isInteger(id)) return res.status(400).json({ error: "Actividad inválida." });
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.territorio_actividad_detalle(a.id) AS d
         FROM ${SCHEMA}.campana_actividad a
        WHERE a.id = $1 AND a.campana_id = $2`,
      [id, req.contexto.campana_id]);
    if (!r.rows.length) return res.status(404).json({ error: "La actividad no existe en esta campaña." });
    res.json(r.rows[0].d);
  } catch (e) {
    console.error("geoportal/promocion-actividad", e.message);
    res.status(500).json({ error: "No se pudo cargar el detalle de la actividad." });
  }
});

// ───────── MOVILIZACIÓN Y DEFENSA DEL VOTO ─────────
// En vivo: cambian con cada captura.

router.get("/geoportal/movilizacion-votantes", ...acceso, (req, res) =>
  servirCapa(req, res, "movilizacion-votantes", "geoportal_movilizacion_seccion_build"));

router.get("/geoportal/movilizacion-puntos", ...acceso, (req, res) =>
  servirCapa(req, res, "movilizacion-puntos", "geoportal_movilizacion_puntos_build"));

router.get("/geoportal/movilizacion-casillas", ...acceso, (req, res) =>
  servirCapa(req, res, "movilizacion-casillas", "geoportal_movilizacion_casillas_build"));

// Resumen para el panel (confirmados/contactados/transportados/inválidos + meta + semáforo).
router.get("/geoportal/movilizacion-metricas", ...acceso, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.movilizacion_resumen_ambito($1) AS m`, [req.contexto.campana_id]);
    res.json(r.rows[0].m);
  } catch (e) {
    console.error("geoportal/movilizacion-metricas", e.message);
    res.status(500).json({ error: "No se pudieron cargar las métricas de movilización." });
  }
});

// Meta de votos (fase 6c): resumen y referencia (sin el detalle por sección) para el panel.
// El voto duro es INDICATIVO: no es voto asegurado.
router.get("/geoportal/movilizacion-votos", ...acceso, async (req, res) => {
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.meta_votos($1) AS m`, [req.contexto.campana_id]);
    const m = r.rows[0].m || {};
    const sec = req.query.seccion_id ? Number.parseInt(req.query.seccion_id, 10) : null;
    res.json({
      ok: true, config: m.config, referencia: m.referencia, resumen: m.resumen,
      seccion: Number.isInteger(sec) ? (m.secciones || []).find((x) => x.seccion_id === sec) || null : undefined,
    });
  } catch (e) {
    console.error("geoportal/movilizacion-votos", e.message);
    res.status(500).json({ error: "No se pudo cargar la meta de votos." });
  }
});

// Semáforo de una sección.
router.get("/geoportal/movilizacion-seccion/:seccionId", ...acceso, async (req, res) => {
  const seccionId = parseInt(req.params.seccionId, 10);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.movilizacion_semaforo($1, 'seccion', $2) AS s`,
      [req.contexto.campana_id, seccionId]);
    res.json(r.rows[0].s);
  } catch (e) {
    console.error("geoportal/movilizacion-seccion", e.message);
    res.status(500).json({ error: "No se pudo cargar la sección de movilización." });
  }
});

// Semáforo de una casilla de una sección.
router.get("/geoportal/movilizacion-casilla/:seccionId/:casilla", ...acceso, async (req, res) => {
  const seccionId = parseInt(req.params.seccionId, 10);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.movilizacion_semaforo($1, 'casilla', $2, $3) AS s`,
      [req.contexto.campana_id, seccionId, req.params.casilla]);
    res.json(r.rows[0].s);
  } catch (e) {
    console.error("geoportal/movilizacion-casilla", e.message);
    res.status(500).json({ error: "No se pudo cargar la casilla de movilización." });
  }
});

export default router;
