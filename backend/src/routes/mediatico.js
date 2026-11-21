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

const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);

// Panorama del módulo mediático (con export=csv de las notas filtradas)
router.get("/mediatico/monitor", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { candidato_id, desde, hasta, tipo_medio, sentimiento, tema_id, export: exportar } = req.query;
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.mediatico_monitor($1,$2,$3,$4,$5,$6,$7) AS d`,
      [ambitoId, pi(candidato_id), desde || null, hasta || null,
       tipo_medio || null, sentimiento || null, pi(tema_id)]
    );
    const data = r.rows[0].d || { estado: "sin_config" };

    // Export CSV de las notas (para reportes/trazabilidad)
    if (exportar === "csv") {
      // Traer las notas completas del rango filtrado
      const notas = await consultaCampana(req,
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
router.get("/mediatico/vs-redes", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { candidato_id, desde, hasta } = req.query;
  try {
    const r = await consultaCampana(req,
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
router.get("/mediatico/directorio", ...lectura, async (req, res) => {
  try {
    const r = await consultaCampana(req,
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
