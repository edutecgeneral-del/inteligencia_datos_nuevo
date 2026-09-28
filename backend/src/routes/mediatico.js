// routes/mediatico.js
// MÓDULO — MONITOREO MEDIÁTICO (medios de comunicación tradicionales/digitales).
// Distinto del Digital (redes sociales): trabaja con notas de prensa/radio/TV/portales
// del Directorio Curado de Medios, con Score Mediático (credibilidad × influencia).
//
// Endpoints:
//   GET /api/mediatico/monitor    → panorama: volumen, sentimiento, termómetro, temas, top notas
//   GET /api/mediatico/vs-redes   → comparativo Medios vs. Redes por tema (misma taxonomía)
//   GET /api/mediatico/directorio → el Directorio Curado de Medios (con ponderadores)
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth } from "../middleware/auth.js";

const router = Router();

function ambitoDe(req) {
  const m = req.usuario && req.usuario.municipio_id;
  return Number.isInteger(m) ? m : 1;
}
function resolverAmbito(req) {
  let ambitoId = ambitoDe(req);
  if ((req.usuario && req.usuario.rol) === "admin") {
    const a = parseInt(req.query.ambito, 10);
    if (Number.isInteger(a)) ambitoId = a;
  }
  return ambitoId;
}
const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);

// Panorama del módulo mediático (con export=csv de las notas filtradas)
router.get("/mediatico/monitor", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const { candidato_id, desde, hasta, tipo_medio, sentimiento, tema_id, export: exportar } = req.query;
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.mediatico_monitor($1,$2,$3,$4,$5,$6,$7) AS d`,
      [ambitoId, pi(candidato_id), desde || null, hasta || null,
       tipo_medio || null, sentimiento || null, pi(tema_id)]
    );
    const data = r.rows[0].d || { estado: "sin_config" };

    // Export CSV de las notas (para reportes/trazabilidad)
    if (exportar === "csv") {
      // Traer las notas completas del rango filtrado
      const notas = await pool.query(
        `SELECT (fecha_nota AT TIME ZONE 'America/Mexico_City')::date AS fecha, medio, tipo_medio,
                titulo, sentimiento_label, score_mediatico, url
         FROM ${SCHEMA}.nota_mediatica
         WHERE campana_id = ${SCHEMA}.territorio_campana_activa($1)
           AND ($2::date IS NULL OR (fecha_nota AT TIME ZONE 'America/Mexico_City')::date >= $2)
           AND ($3::date IS NULL OR (fecha_nota AT TIME ZONE 'America/Mexico_City')::date <= $3)
         ORDER BY fecha_nota DESC LIMIT 5000`,
        [ambitoId, desde || null, hasta || null]
      );
      const cols = ["fecha","medio","tipo_medio","titulo","sentimiento_label","score_mediatico","url"];
      const esc = (v) => { if (v == null) return ""; const s = String(v).replace(/"/g,'""'); return /[",\n]/.test(s)?`"${s}"`:s; };
      const csv = [cols.join(",")].concat(notas.rows.map((f)=>cols.map((c)=>esc(f[c])).join(","))).join("\n");
      res.setHeader("Content-Type","text/csv; charset=utf-8");
      res.setHeader("Content-Disposition",`attachment; filename="notas_medios_${desde||"inicio"}_${hasta||"hoy"}.csv"`);
      return res.send("\ufeff"+csv);
    }
    res.json(data);
  } catch (err) {
    console.error("✗ /api/mediatico/monitor:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Comparativo Medios vs. Redes (por tema, misma taxonomía)
router.get("/mediatico/vs-redes", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const { candidato_id, desde, hasta } = req.query;
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.mediatico_vs_redes($1,$2,$3,$4) AS d`,
      [ambitoId, pi(candidato_id), desde || null, hasta || null]
    );
    res.json(r.rows[0].d || {});
  } catch (err) {
    console.error("✗ /api/mediatico/vs-redes:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Directorio Curado de Medios (con ponderadores de credibilidad/influencia/volumen)
router.get("/mediatico/directorio", requiereAuth, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT medio, tipo, c_fuente, i_fuente, v_fuente,
              ${SCHEMA}.calcular_score_mediatico(c_fuente,i_fuente,v_fuente) AS score, fundamentacion
       FROM ${SCHEMA}.directorio_medios ORDER BY c_fuente DESC NULLS LAST, i_fuente DESC NULLS LAST`
    );
    res.json({ ok: true, medios: r.rows });
  } catch (err) {
    console.error("✗ /api/mediatico/directorio:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
