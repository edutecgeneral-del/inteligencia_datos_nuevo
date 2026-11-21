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

// El grupo focal debe pertenecer a la campaña elegida: evita agregar contenido a grupos
// de otra campaña conociendo solo su número.
async function grupoDeCampana(req, grupoId) {
  const r = await consultaCampana(req,
    `SELECT 1 FROM ${SCHEMA}.focus_grupo WHERE id=$1 AND campana_id=$2`,
    [pi(grupoId) ?? 0, req.contexto.campana_id]);
  return r.rows.length > 0;
}
const SIN_GRUPO = { ok: false, error: "El grupo focal no existe en esta campaña." };

// Panel de inteligencia cualitativa
router.get("/diagnostico/focus", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.focus_monitor($1,$2) AS d`, [ambitoId, pi(req.query.grupo)]);
    res.json(r.rows[0].d || { estado: "sin_datos" });
  } catch (err) {
    console.error("✗ /api/diagnostico/focus:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Crear/editar grupo focal
router.post("/diagnostico/focus/grupo", ...escritura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const b = req.body || {};
  try {
    const campana = req.contexto.campana_id;
    if (b.id) {
      await consultaCampana(req,
        `UPDATE ${SCHEMA}.focus_grupo SET titulo=$2, fecha=$3, sede=$4, moderador=$5,
           n_participantes=$6, perfil_participantes=$7, casa_encuestadora=$8, notas=$9
         WHERE id=$1 AND campana_id=$10`,
        [b.id, b.titulo, b.fecha, b.sede || null, b.moderador || null, b.n_participantes || null,
         b.perfil_participantes || null, b.casa_encuestadora || null, b.notas || null, campana]);
      return res.json({ ok: true, id: b.id });
    }
    const r = await consultaCampana(req,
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
router.post("/diagnostico/focus/frase", ...escritura, async (req, res) => {
  const b = req.body || {};
  try {
    if (!(await grupoDeCampana(req, b.grupo_id))) return res.status(404).json(SIN_GRUPO);
    const r = await consultaCampana(req,
      `INSERT INTO ${SCHEMA}.focus_frase (grupo_id, frase, tema, sentimiento, participante)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [b.grupo_id, b.frase, b.tema || null, b.sentimiento || "neutro", b.participante || null]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// Agregar percepción de colonia
router.post("/diagnostico/focus/colonia", ...escritura, async (req, res) => {
  const b = req.body || {};
  try {
    if (!(await grupoDeCampana(req, b.grupo_id))) return res.status(404).json(SIN_GRUPO);
    const r = await consultaCampana(req,
      `INSERT INTO ${SCHEMA}.focus_percepcion_colonia (grupo_id, colonia, percepcion, nota)
       VALUES ($1,$2,$3,$4) RETURNING id`,
      [b.grupo_id, b.colonia, b.percepcion || "mixta", b.nota || null]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// Agregar hallazgo del postulante
router.post("/diagnostico/focus/postulante", ...escritura, async (req, res) => {
  const b = req.body || {};
  try {
    if (!(await grupoDeCampana(req, b.grupo_id))) return res.status(404).json(SIN_GRUPO);
    const r = await consultaCampana(req,
      `INSERT INTO ${SCHEMA}.focus_postulante (grupo_id, aspecto, hallazgo, recepcion, nota)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [b.grupo_id, b.aspecto, b.hallazgo, b.recepcion || "neutra", b.nota || null]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// Eliminar grupo (cascada borra frases/colonias/postulante)
router.delete("/diagnostico/focus/grupo/:id", ...escritura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  try {
    const campana = req.contexto.campana_id;
    await consultaCampana(req, `DELETE FROM ${SCHEMA}.focus_grupo WHERE id=$1 AND campana_id=$2`,
      [parseInt(req.params.id, 10), campana]);
    res.json({ ok: true });
  } catch (err) { res.status(500).json({ ok: false, error: err.message }); }
});

// GeoJSON de colonias/UTs del ámbito con la percepción de focus groups (para el mapa Leaflet).
// Multi-ámbito: focus_colonias_geo resuelve las UTs por ámbito (secciones→puente→UT).
router.get("/diagnostico/focus/colonias-geo", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.focus_colonias_geo($1,$2) AS d`, [ambitoId, pi(req.query.grupo)]);
    res.json(r.rows[0].d || { type: "FeatureCollection", features: [] });
  } catch (err) {
    console.error("✗ /api/diagnostico/focus/colonias-geo:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
