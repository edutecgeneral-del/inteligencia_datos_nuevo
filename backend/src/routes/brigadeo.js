// routes/brigadeo.js
// Endpoints de la capa de brigadeo (puerta a puerta). Lectura de la capa, métricas, gráficas
// y fechas disponibles. Todos aceptan ?fecha=YYYY-MM-DD (opcional; sin ella = histórico).
// Fase 1 (contexto de campaña): todas las rutas exigen sesión y permiso de consulta sobre
// la CAMPAÑA ELEGIDA (cabecera 'x-campana-id'); el ámbito sale de la campaña y las funciones
// SQL corren con consultaCampana() para que usen esa campaña. Se ignora ?ambito=.
// Nota: requiereAuth/requierePermiso van POR RUTA (no router.use), porque este router se monta
// en "/api" y un router.use bloquearía también las rutas públicas de los routers posteriores.
import { Router } from "express";
import { SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { consultaCampana } from "../lib/campana.js";
import { abiertasDeVisitas } from "../lib/campoPreguntas.js";

const router = Router();
const acceso = [requiereAuth, requierePermiso("consultar")];

// Valida y normaliza el parámetro de fecha (o null). `campo` por omisión: 'fecha'.
function fechaParam(q, campo = "fecha") {
  const f = q?.[campo];
  if (!f || !/^\d{4}-\d{2}-\d{2}$/.test(f)) return null;
  return f;
}

// Capa de puntos (GeoJSON) — opcionalmente filtrada por día.
router.get("/geoportal/brigadeo-puntos", ...acceso, async (req, res) => {
  const ambito = req.contexto.ambito_id;
  if (!ambito) return res.status(400).json({ ok: false, error: "Falta ámbito" });
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.geoportal_brigadeo_puntos_build($1, $2) AS fc`,
      [ambito, fechaParam(req.query)]
    );
    const fc = r.rows[0].fc;
    // Respuestas abiertas del cuestionario: van en el punto (tabla y detalle), no se pintan.
    // Si fallara, la capa sale igual (sin las respuestas abiertas).
    const abiertas = await abiertasDeVisitas(req.contexto.campana_id, (fc.features || []).map((f) => f.properties?.id))
      .catch((e) => { console.error("✗ brigadeo-puntos (abiertas):", e.message); return new Map(); });
    for (const f of fc.features || []) {
      const l = abiertas.get(f.properties?.id);
      if (!l) continue;
      f.properties.abiertas = l.map(({ pregunta, texto }) => ({ pregunta, texto }));
      f.properties.respuestas_abiertas = l.map((x) => `${x.pregunta}: ${x.texto}`).join(" · ");
    }
    res.json(fc);
  } catch (e) {
    console.error("✗ brigadeo-puntos:", e.message);
    res.status(500).json({ ok: false, error: "Error al cargar la capa" });
  }
});

// Métricas del panel derecho.
router.get("/geoportal/brigadeo-metricas", ...acceso, async (req, res) => {
  const ambito = req.contexto.ambito_id;
  const meta = req.query.meta ? parseInt(req.query.meta, 10) : null;
  if (!ambito) return res.status(400).json({ ok: false, error: "Falta ámbito" });
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.brigadeo_metricas($1, $2, $3) AS m`,
      [ambito, fechaParam(req.query), meta]
    );
    res.json({ ok: true, metricas: r.rows[0].m });
  } catch (e) {
    console.error("✗ brigadeo-metricas:", e.message);
    res.status(500).json({ ok: false, error: "Error al calcular métricas" });
  }
});

// Datos de las 3 gráficas.
router.get("/geoportal/brigadeo-graficas", ...acceso, async (req, res) => {
  const ambito = req.contexto.ambito_id;
  if (!ambito) return res.status(400).json({ ok: false, error: "Falta ámbito" });
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.brigadeo_graficas($1, $2) AS g`,
      [ambito, fechaParam(req.query)]
    );
    res.json({ ok: true, graficas: r.rows[0].g });
  } catch (e) {
    console.error("✗ brigadeo-graficas:", e.message);
    res.status(500).json({ ok: false, error: "Error al calcular gráficas" });
  }
});

// Coropleta: conocimiento del candidato por SECCIÓN.
router.get("/geoportal/conocimiento-seccion", ...acceso, async (req, res) => {
  const ambito = req.contexto.ambito_id;
  if (!ambito) return res.status(400).json({ ok: false, error: "Falta ámbito" });
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.geoportal_conocimiento_seccion_build($1, $2) AS fc`,
      [ambito, fechaParam(req.query)]);
    res.json(r.rows[0].fc);
  } catch (e) { console.error("✗ conocimiento-seccion:", e.message); res.status(500).json({ ok: false, error: "Error" }); }
});

// Coropleta: conocimiento del candidato por UT-COLONIA (colonia real por GPS).
router.get("/geoportal/conocimiento-ut", ...acceso, async (req, res) => {
  const ambito = req.contexto.ambito_id;
  if (!ambito) return res.status(400).json({ ok: false, error: "Falta ámbito" });
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.geoportal_conocimiento_ut_build($1, $2) AS fc`,
      [ambito, fechaParam(req.query)]);
    res.json(r.rows[0].fc);
  } catch (e) { console.error("✗ conocimiento-ut:", e.message); res.status(500).json({ ok: false, error: "Error" }); }
});

// Fechas disponibles (para el selector de calendario).
router.get("/geoportal/brigadeo-fechas", ...acceso, async (req, res) => {
  const ambito = req.contexto.ambito_id;
  if (!ambito) return res.status(400).json({ ok: false, error: "Falta ámbito" });
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.brigadeo_fechas($1) AS f`, [ambito]);
    res.json({ ok: true, fechas: r.rows[0].f });
  } catch (e) {
    console.error("✗ brigadeo-fechas:", e.message);
    res.status(500).json({ ok: false, error: "Error al cargar fechas" });
  }
});

// Avance por brigadista (punto 6): efectivos/rechazados/cancelados + efectividad.
// Acepta ?fecha (día) o ?desde / ?hasta (rango, ambos opcionales), y filtros
// ?secciones=1,2,3 y ?colonias=4,5,6 (opcionales).
router.get("/geoportal/brigadeo-por-brigadista", ...acceso, async (req, res) => {
  const ambito = req.contexto.ambito_id;
  if (!ambito) return res.status(400).json({ ok: false, error: "Falta ámbito" });
  const parseIds = (s) => {
    if (!s) return null;
    const a = String(s).split(",").map((x) => parseInt(x, 10)).filter((n) => !Number.isNaN(n));
    return a.length ? a : null;
  };
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.brigadeo_por_brigadista($1, $2, $3, $4, $5, $6, $7) AS d`,
      [ambito, fechaParam(req.query), parseIds(req.query.secciones), parseIds(req.query.colonias),
       req.query.agrupar === 'brigada' ? 'brigada' : 'brigadista',
       fechaParam(req.query, "desde"), fechaParam(req.query, "hasta")]
    );
    res.json({ ok: true, data: r.rows[0].d });
  } catch (e) {
    console.error("✗ brigadeo-por-brigadista:", e.message);
    res.status(500).json({ ok: false, error: "Error" });
  }
});

export default router;
