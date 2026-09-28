// routes/diagnostico_focus.js
// Componente 1.3 del DIAGNÓSTICO — Focus Groups (Inteligencia Cualitativa).
// El equipo de investigación sube informes: grupos, frases (por sentimiento/tema),
// percepción de colonias (mapa), y percepción del postulante.
//
// Endpoints:
//   GET  /api/diagnostico/focus?ambito=N[&grupo=G]  → panel de inteligencia cualitativa
//   POST /api/diagnostico/focus/grupo               → crear/editar grupo focal
//   POST /api/diagnostico/focus/frase               → agregar frase
//   POST /api/diagnostico/focus/colonia             → agregar percepción de colonia
//   POST /api/diagnostico/focus/postulante          → agregar hallazgo del postulante
//   DELETE /api/diagnostico/focus/grupo/:id         → eliminar grupo (y su contenido)
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth } from "../middleware/auth.js";

const router = Router();
function ambitoDe(req) { const m = req.usuario && req.usuario.municipio_id; return Number.isInteger(m) ? m : 1; }
function resolverAmbito(req) {
  let a = ambitoDe(req);
  if ((req.usuario && req.usuario.rol) === "admin") { const q = parseInt(req.query.ambito, 10); if (Number.isInteger(q)) a = q; }
  return a;
}
async function campanaDe(ambitoId) {
  const r = await pool.query(`SELECT ${SCHEMA}.territorio_campana_activa($1) AS c`, [ambitoId]);
  return r.rows[0].c;
}
const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);

// Panel de inteligencia cualitativa
router.get("/diagnostico/focus", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.focus_monitor($1,$2) AS d`, [ambitoId, pi(req.query.grupo)]);
    res.json(r.rows[0].d || { estado: "sin_datos" });
  } catch (err) {
    console.error("✗ /api/diagnostico/focus:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Crear/editar grupo focal
router.post("/diagnostico/focus/grupo", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const b = req.body || {};
  try {
    const campana = await campanaDe(ambitoId);
    if (b.id) {
      await pool.query(
        `UPDATE ${SCHEMA}.focus_grupo SET titulo=$2, fecha=$3, sede=$4, moderador=$5,
           n_participantes=$6, perfil_participantes=$7, casa_encuestadora=$8, notas=$9
         WHERE id=$1 AND campana_id=$10`,
        [b.id, b.titulo, b.fecha, b.sede || null, b.moderador || null, b.n_participantes || null,
         b.perfil_participantes || null, b.casa_encuestadora || null, b.notas || null, campana]);
      return res.json({ ok: true, id: b.id });
    }
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.focus_grupo (campana_id, ambito_id, titulo, fecha, sede, moderador,
         n_participantes, perfil_participantes, casa_encuestadora, notas)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id`,
      [campana, ambitoId, b.titulo, b.fecha, b.sede || null, b.moderador || null, b.n_participantes || null,
       b.perfil_participantes || null, b.casa_encuestadora || null, b.notas || null]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (err) {
    console.error("✗ /api/diagnostico/focus/grupo:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Agregar frase
router.post("/diagnostico/focus/frase", requiereAuth, async (req, res) => {
  const b = req.body || {};
  try {
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.focus_frase (grupo_id, frase, tema, sentimiento, participante)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [b.grupo_id, b.frase, b.tema || null, b.sentimiento || "neutro", b.participante || null]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// Agregar percepción de colonia
router.post("/diagnostico/focus/colonia", requiereAuth, async (req, res) => {
  const b = req.body || {};
  try {
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.focus_percepcion_colonia (grupo_id, colonia, percepcion, nota)
       VALUES ($1,$2,$3,$4) RETURNING id`,
      [b.grupo_id, b.colonia, b.percepcion || "mixta", b.nota || null]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// Agregar hallazgo del postulante
router.post("/diagnostico/focus/postulante", requiereAuth, async (req, res) => {
  const b = req.body || {};
  try {
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.focus_postulante (grupo_id, aspecto, hallazgo, recepcion, nota)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [b.grupo_id, b.aspecto, b.hallazgo, b.recepcion || "neutra", b.nota || null]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// Eliminar grupo (cascada borra frases/colonias/postulante)
router.delete("/diagnostico/focus/grupo/:id", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const campana = await campanaDe(ambitoId);
    await pool.query(`DELETE FROM ${SCHEMA}.focus_grupo WHERE id=$1 AND campana_id=$2`,
      [parseInt(req.params.id, 10), campana]);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// GeoJSON de colonias/UTs del ámbito con la percepción de focus groups (para el mapa Leaflet).
// Multi-ámbito: focus_colonias_geo resuelve las UTs por ámbito (secciones→puente→UT).
router.get("/diagnostico/focus/colonias-geo", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.focus_colonias_geo($1,$2) AS d`, [ambitoId, pi(req.query.grupo)]);
    res.json(r.rows[0].d || { type: "FeatureCollection", features: [] });
  } catch (err) {
    console.error("✗ /api/diagnostico/focus/colonias-geo:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
