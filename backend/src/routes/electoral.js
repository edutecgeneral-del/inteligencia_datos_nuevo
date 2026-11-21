// routes/electoral.js
// Módulo de Análisis Electoral (sistema de campañas).
// Dos endpoints, ambos leen de la base — nada hardcodeado:
//   GET /api/electoral/analisis        -> core.analisis_electoral(ambito_id, ...)  (5 indicadores + config + resumen)
//   GET /api/electoral/secciones-geo   -> GeoJSON de polígonos reales de geo.secciones (simplificados)
//
// El ámbito sale de la CAMPAÑA elegida (fase 1). El admin global puede afinar el análisis
// (nivel/tipo/entidad/...), pero no cambiar de ámbito por URL.
import { Router } from "express";
import { SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso, PERMISO_MODULOS } from "../middleware/auth.js";
import { consultaCampana } from "../lib/campana.js";

const router = Router();

// ── Fase 1 (contexto de campaña) ──────────────────────────────────────────────
// La campaña elegida llega en la cabecera 'x-campana-id'. requierePermiso valida que el
// usuario tenga acceso a ella y deja req.contexto { campana_id, ambito_id, cliente_id,
// rol_sistema, permisos }. El ámbito SIEMPRE sale de la campaña (se ignoran ?ambito= y
// ?municipio=), y las consultas corren con consultaCampana() para que las funciones SQL
// que derivan la campaña del ámbito (territorio_campana_activa) usen la elegida.
const lectura   = [requiereAuth, requierePermiso("consultar")];
const escritura = [requiereAuth, requierePermiso(PERMISO_MODULOS)];   // fase 5f: solo el admin

// Ámbito de la campaña elegida.
function ambitoDe(req) { return req.contexto.ambito_id; }
// Ajuste fino del análisis (nivel/tipo/entidad/...): solo admin global o superusuario.
// Ya NO se cambia de ámbito por URL: para otro ámbito se elige otra campaña.
function esSuperusuario(req) {
  return req.contexto?.es_admin_global === true || req.contexto?.es_superusuario === true;
}

// parsea un entero de query o devuelve null
function qInt(v) { const n = parseInt(v, 10); return Number.isInteger(n) ? n : null; }

// GET /api/electoral/analisis
// Usa el ámbito de la campaña elegida. El admin global puede afinar con
// nivel/tipo/entidad/... (anulación fina).
// Devuelve el JSON completo de la función maestra: { config, resumen, secciones[] }
router.get("/electoral/analisis", ...lectura, async (req, res) => {
  let ambitoId = ambitoDe(req);

  let nivel = null, tipo = null, ent = null, mun = null, df = null, dl = null;
  if (esSuperusuario(req)) {
    nivel = req.query.nivel || null;
    tipo  = req.query.tipo || null;
    ent   = qInt(req.query.entidad);
    mun   = qInt(req.query.municipio);
    df    = qInt(req.query.distrito_f);
    dl    = qInt(req.query.distrito_l);
  }

  try {
    const r = await consultaCampana(req,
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
router.get("/electoral/secciones-geo", ...lectura, async (req, res) => {
  let ambitoId = ambitoDe(req);
  try {
    const cfg = await consultaCampana(req,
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

    const r = await consultaCampana(req,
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
       FROM geo.secciones_vigentes s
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
