// routes/electoral.js
// Módulo de Análisis Electoral (sistema de campañas).
// Dos endpoints, ambos leen de la base — nada hardcodeado:
//   GET /api/electoral/analisis        -> core.analisis_electoral(ambito_id, ...)  (5 indicadores + config + resumen)
//   GET /api/electoral/secciones-geo   -> GeoJSON de polígonos reales de geo.secciones (simplificados)
//
// El ámbito sale de la sesión del usuario (req.usuario.municipio_id, que apunta a
// core.ambito). Un superusuario (rol 'admin') puede mirar otro ámbito con ?ambito=N.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth } from "../middleware/auth.js";

const router = Router();

// Resuelve el id de ámbito a partir del usuario logueado (req.usuario.municipio_id
// apunta a core.ambito). Si no lo trae, cae al default 1.
function ambitoDe(req) {
  const m = req.usuario && req.usuario.municipio_id;
  return Number.isInteger(m) ? m : 1;
}

// ¿el usuario puede cambiar el ámbito de análisis? Solo el rol 'admin'
// (mismo criterio que requiereRol("admin") del middleware).
function esSuperusuario(req) {
  return (req.usuario && req.usuario.rol) === "admin";
}

// parsea un entero de query o devuelve null
function qInt(v) { const n = parseInt(v, 10); return Number.isInteger(n) ? n : null; }

// GET /api/electoral/analisis
// Por defecto usa el ámbito de la sesión. Un superusuario puede anularlo con
// ?ambito=N (id de core.ambito) o con nivel/tipo/entidad/... para anulación fina.
// Devuelve el JSON completo de la función maestra: { config, resumen, secciones[] }
router.get("/electoral/analisis", requiereAuth, async (req, res) => {
  let ambitoId = ambitoDe(req);

  let nivel = null, tipo = null, ent = null, mun = null, df = null, dl = null;
  if (esSuperusuario(req)) {
    const ambito = qInt(req.query.ambito);
    if (ambito != null) ambitoId = ambito;
    nivel = req.query.nivel || null;
    tipo  = req.query.tipo || null;
    ent   = qInt(req.query.entidad);
    mun   = qInt(req.query.municipio);
    df    = qInt(req.query.distrito_f);
    dl    = qInt(req.query.distrito_l);
  }

  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.analisis_electoral($1,$2,$3,$4,$5,$6,$7) AS data`,
      [ambitoId, nivel, tipo, ent, mun, df, dl]
    );
    const data = r.rows[0] && r.rows[0].data;
    if (!data || !data.secciones) {
      return res.status(404).json({ ok: false, error: "Sin datos de análisis para este ámbito." });
    }
    res.json(data);
  } catch (err) {
    console.error("✗ /api/electoral/analisis:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/electoral/secciones-geo
// FeatureCollection de polígonos de sección del ámbito del usuario.
// Geometría simplificada para el mapa (tolerancia ~0.0002°, ~20 m) conservando topología.
// La propiedad 'seccion' es la llave que el frontend une con el array de indicadores.
router.get("/electoral/secciones-geo", requiereAuth, async (req, res) => {
  let ambitoId = ambitoDe(req);
  if (esSuperusuario(req)) {
    const ambito = qInt(req.query.ambito);
    if (ambito != null) ambitoId = ambito;
  }
  try {
    const cfg = await pool.query(
      `SELECT nivel_analisis, entidad_cve, municipio_cve, distrito_f_cve, distrito_l_cve
       FROM ${SCHEMA}.ambito_config_electoral WHERE ambito_id = $1`,
      [ambitoId]
    );
    if (!cfg.rows.length) {
      return res.status(404).json({ ok: false, error: "Ámbito de referencia no configurado." });
    }
    const c = cfg.rows[0];
    let nivel = c.nivel_analisis;
    let ent = c.entidad_cve, mun = c.municipio_cve, df = c.distrito_f_cve, dl = c.distrito_l_cve;
    if (esSuperusuario(req)) {
      nivel = req.query.nivel || nivel;
      ent = qInt(req.query.entidad) ?? ent;
      mun = qInt(req.query.municipio) ?? mun;
      df  = qInt(req.query.distrito_f) ?? df;
      dl  = qInt(req.query.distrito_l) ?? dl;
    }

    // el WHERE depende del nivel — mismo criterio que la función maestra
    const cond = {
      nacional: "TRUE",
      entidad: "s.entidad = $1",
      distrito_federal: "s.entidad = $1 AND s.distrito_f = $2",
      distrito_local: "s.entidad = $1 AND s.distrito_l = $2",
      municipio: "s.entidad = $1 AND s.municipio = $2",
    }[nivel] || "s.entidad = $1 AND s.municipio = $2";

    const clave2 = nivel === "distrito_federal" ? df
      : nivel === "distrito_local" ? dl
      : nivel === "municipio" ? mun : null;
    const params = nivel === "nacional" ? [] : (clave2 == null ? [ent] : [ent, clave2]);

    const r = await pool.query(
      `SELECT jsonb_build_object(
         'type', 'FeatureCollection',
         'features', COALESCE(jsonb_agg(
           jsonb_build_object(
             'type', 'Feature',
             'properties', jsonb_build_object('seccion', s.seccion),
             'geometry', ST_AsGeoJSON(ST_SimplifyPreserveTopology(s.geom, 0.0002), 6)::jsonb
           )
         ), '[]'::jsonb)
       ) AS fc
       FROM geo.secciones s
       WHERE ${cond}`,
      params
    );
    res.json(r.rows[0].fc);
  } catch (err) {
    console.error("✗ /api/electoral/secciones-geo:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
