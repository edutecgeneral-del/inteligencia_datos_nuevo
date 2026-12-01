// routes/campana-config.js — Configuración de la campaña (fase 5 · bloque 5b).
//
// Lo que NO depende de la fuente de datos del monitoreo (la conexión con Onclusive y los criterios
// de búsqueda de cada candidato están en routes/onclusive.js):
//   · candidatos  — propio, rivales y opciones solo de encuesta (Digital, Encuestas, Mediático)
//   · temas       — taxonomía de temas de debate con sus términos
//   · eventos     — marcas de fechas clave en las gráficas de Digital
//   · panel       — periodos, plataformas visibles y umbrales del panel de Digital
//
// Todo se acota a la campaña elegida (cabecera x-campana-id → req.contexto). Leer pide
// permiso 'consultar'; cambiar pide 'configurar' (admin de la campaña y superusuario).
//
//   GET  /api/campana-config
//   POST /api/campana-config/candidatos        PUT /api/campana-config/candidatos/:id
//   POST /api/campana-config/temas             PUT /api/campana-config/temas/:id
//   POST /api/campana-config/eventos           DELETE /api/campana-config/eventos/:id
//   PUT  /api/campana-config/panel
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";

const router = Router();
const lectura = [requiereAuth, requierePermiso("consultar")];
const config = [requiereAuth, requierePermiso("configurar")];

export const PLATAFORMAS = ["X", "Facebook", "Instagram", "TikTok", "YouTube", "Bluesky", "Threads"];
export const ACTUALIZACION = ["diaria", "cada 12 horas", "cada 6 horas", "cada hora"];
export const PANEL_POR_DEFECTO = {
  periodos: [1, 7, 15, 30], periodo_default: 7,
  plataformas: ["X", "Facebook", "Instagram", "TikTok", "YouTube"],
  umbrales: { pico_sigmas: 2, ratio_verde_min: 3, ratio_amarillo_min: 1.5, retencion_positiva_pct: 40 },
  actualizacion: "diaria",
};
const TIPOS = {   // tipo de la pantalla → banderas en core.candidato
  propio: { es_postulante: true, es_candidato: true },
  rival: { es_postulante: false, es_candidato: true },
  encuesta: { es_postulante: false, es_candidato: false },
};
const HEX = /^#[0-9a-f]{6}$/i;

class ErrorCaptura extends Error {
  constructor(m, status = 422) { super(m); this.status = status; }
}
function texto(v, max = 200) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim().replace(/\s+/g, " ");
  return s === "" ? null : s.slice(0, max);
}
function entero(v) { const n = Number(v); return Number.isInteger(n) ? n : NaN; }
function responderError(res, e, etiqueta) {
  if (e instanceof ErrorCaptura) return res.status(e.status).json({ ok: false, error: e.message });
  if (e.code === "23505") {
    const msg = /postulante/.test(e.constraint || "") ? "La campaña ya tiene un candidato propio activo"
      : /candidato/.test(e.constraint || "") ? "Ya hay un candidato con ese nombre en la campaña"
      : /tema/.test(e.constraint || "") ? "Ya hay un tema con ese nombre en la campaña"
      : /evento/.test(e.constraint || "") ? "Ya hay un evento con esa fecha y etiqueta"
      : "Ese registro ya existe";
    return res.status(409).json({ ok: false, error: msg });
  }
  console.error(`✗ campana-config ${etiqueta}:`, e.message);
  return res.status(500).json({ ok: false, error: "No se pudo completar la operación" });
}
function slug(s) {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 60);
}

// ─────────────────────────────────────────────────────────── lectura
router.get("/campana-config", ...lectura, async (req, res) => {
  const camp = req.contexto.campana_id;
  try {
    const [cand, temas, eventos, panel] = await Promise.all([
      pool.query(
        `SELECT c.id, c.nombre, c.partido, c.color, c.orden, c.activo,
                CASE WHEN c.es_postulante THEN 'propio' WHEN c.es_candidato THEN 'rival' ELSE 'encuesta' END AS tipo,
                (SELECT count(*) FROM ${SCHEMA}.mencion_candidato m WHERE m.candidato_id = c.id)::int AS menciones,
                EXISTS (SELECT 1 FROM ${SCHEMA}.candidato_criterio k WHERE k.candidato_id = c.id AND k.activo
                         AND cardinality(k.nombres) > 0) AS tiene_criterio
           FROM ${SCHEMA}.candidato c WHERE c.campana_id = $1
          ORDER BY c.activo DESC, c.es_postulante DESC, c.es_candidato DESC, c.orden NULLS LAST, c.nombre`, [camp]),
      pool.query(
        `SELECT id, clave, nombre, color, orden, activo, COALESCE(terminos, '{}') AS terminos
           FROM ${SCHEMA}.tema_debate WHERE campana_id = $1 ORDER BY activo DESC, orden NULLS LAST, nombre`, [camp]),
      pool.query(
        `SELECT id, fecha, etiqueta, es_semilla FROM ${SCHEMA}.monitoreo_evento
          WHERE campana_id = $1 ORDER BY fecha DESC`, [camp]),
      pool.query(
        `SELECT periodos, periodo_default, plataformas, umbrales, actualizacion
           FROM ${SCHEMA}.monitoreo_config WHERE campana_id = $1`, [camp]),
    ]);
    res.json({
      ok: true,
      candidatos: cand.rows, temas: temas.rows, eventos: eventos.rows,
      panel: panel.rows[0] || null, panel_por_defecto: PANEL_POR_DEFECTO,
      catalogos: { plataformas: PLATAFORMAS, actualizacion: ACTUALIZACION },
      puede_configurar: req.contexto.permisos?.configurar === true,
    });
  } catch (e) { responderError(res, e, "lectura"); }
});

// ─────────────────────────────────────────────────────────── candidatos
function datosCandidato(b) {
  const nombre = texto(b.nombre, 120);
  if (!nombre) throw new ErrorCaptura("El nombre es obligatorio");
  const t = TIPOS[b.tipo];
  if (!t) throw new ErrorCaptura("Elige si es el candidato propio, un rival o una opción solo de encuesta");
  const color = texto(b.color, 7);
  if (color && !HEX.test(color)) throw new ErrorCaptura("El color debe tener el formato #RRGGBB");
  const orden = b.orden === "" || b.orden == null ? null : entero(b.orden);
  if (Number.isNaN(orden)) throw new ErrorCaptura("El orden debe ser un número entero");
  return { nombre, partido: texto(b.partido, 60), color, orden, activo: b.activo !== false, ...t };
}

router.post("/campana-config/candidatos", ...config, async (req, res) => {
  try {
    const d = datosCandidato(req.body || {});
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.candidato (ambito_id, campana_id, nombre, partido, color, orden, activo, es_postulante, es_candidato)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id`,
      [req.contexto.ambito_id, req.contexto.campana_id, d.nombre, d.partido, d.color, d.orden, d.activo,
       d.es_postulante, d.es_candidato]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (e) { responderError(res, e, "crear candidato"); }
});

router.put("/campana-config/candidatos/:id", ...config, async (req, res) => {
  try {
    const d = datosCandidato(req.body || {});
    const r = await pool.query(
      `UPDATE ${SCHEMA}.candidato SET nombre=$3, partido=$4, color=$5, orden=$6, activo=$7, es_postulante=$8, es_candidato=$9
        WHERE id = $1 AND campana_id = $2 RETURNING id`,
      [entero(req.params.id), req.contexto.campana_id, d.nombre, d.partido, d.color, d.orden, d.activo,
       d.es_postulante, d.es_candidato]);
    if (!r.rows.length) throw new ErrorCaptura("Ese candidato no es de esta campaña", 404);
    res.json({ ok: true });
  } catch (e) { responderError(res, e, "editar candidato"); }
});

// ─────────────────────────────────────────────────────────── temas
function datosTema(b) {
  const nombre = texto(b.nombre, 80);
  if (!nombre) throw new ErrorCaptura("El nombre del tema es obligatorio");
  const color = texto(b.color, 7);
  if (color && !HEX.test(color)) throw new ErrorCaptura("El color debe tener el formato #RRGGBB");
  const orden = b.orden === "" || b.orden == null ? null : entero(b.orden);
  if (Number.isNaN(orden)) throw new ErrorCaptura("El orden debe ser un número entero");
  const crudos = Array.isArray(b.terminos) ? b.terminos : String(b.terminos || "").split(/[\n,]/);
  const terminos = [...new Set(crudos.map((t) => texto(t, 60)?.toLowerCase()).filter(Boolean))];
  if (terminos.length > 80) throw new ErrorCaptura("Máximo 80 términos por tema");
  return { nombre, color, orden, activo: b.activo !== false, terminos };
}

router.post("/campana-config/temas", ...config, async (req, res) => {
  try {
    const d = datosTema(req.body || {});
    const clave = slug(d.nombre);
    if (!clave) throw new ErrorCaptura("El nombre del tema necesita letras o números");
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.tema_debate (ambito_id, campana_id, clave, nombre, color, orden, activo, terminos)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`,
      [req.contexto.ambito_id, req.contexto.campana_id, clave, d.nombre, d.color, d.orden, d.activo, d.terminos]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (e) { responderError(res, e, "crear tema"); }
});

// La clave no cambia al renombrar: las menciones ya clasificadas la conservan.
router.put("/campana-config/temas/:id", ...config, async (req, res) => {
  try {
    const d = datosTema(req.body || {});
    const r = await pool.query(
      `UPDATE ${SCHEMA}.tema_debate SET nombre=$3, color=$4, orden=$5, activo=$6, terminos=$7
        WHERE id = $1 AND campana_id = $2 RETURNING id`,
      [entero(req.params.id), req.contexto.campana_id, d.nombre, d.color, d.orden, d.activo, d.terminos]);
    if (!r.rows.length) throw new ErrorCaptura("Ese tema no es de esta campaña", 404);
    res.json({ ok: true });
  } catch (e) { responderError(res, e, "editar tema"); }
});

// ─────────────────────────────────────────────────────────── eventos
router.post("/campana-config/eventos", ...config, async (req, res) => {
  try {
    const fecha = texto(req.body?.fecha, 10);
    const etiqueta = texto(req.body?.etiqueta, 80);
    if (!fecha || !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new ErrorCaptura("La fecha debe tener el formato AAAA-MM-DD");
    if (!etiqueta) throw new ErrorCaptura("Escribe la etiqueta del evento");
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.monitoreo_evento (ambito_id, campana_id, fecha, etiqueta, es_semilla)
       VALUES ($1,$2,$3,$4,false) RETURNING id`,
      [req.contexto.ambito_id, req.contexto.campana_id, fecha, etiqueta]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (e) { responderError(res, e, "crear evento"); }
});

router.delete("/campana-config/eventos/:id", ...config, async (req, res) => {
  try {
    const r = await pool.query(
      `DELETE FROM ${SCHEMA}.monitoreo_evento WHERE id = $1 AND campana_id = $2 RETURNING id`,
      [entero(req.params.id), req.contexto.campana_id]);
    if (!r.rows.length) throw new ErrorCaptura("Ese evento no es de esta campaña", 404);
    res.json({ ok: true });
  } catch (e) { responderError(res, e, "borrar evento"); }
});

// ─────────────────────────────────────────────────────────── panel
function datosPanel(b) {
  const periodos = [...new Set((Array.isArray(b.periodos) ? b.periodos : []).map(Number))]
    .filter((n) => Number.isInteger(n)).sort((a, c) => a - c);
  if (!periodos.length || periodos.some((n) => n < 1 || n > 365)) throw new ErrorCaptura("Los periodos deben ser días entre 1 y 365");
  if (periodos.length > 8) throw new ErrorCaptura("Máximo 8 periodos");
  const def = Number(b.periodo_default);
  if (!periodos.includes(def)) throw new ErrorCaptura("El periodo por defecto debe ser uno de los periodos");
  const plataformas = (Array.isArray(b.plataformas) ? b.plataformas : []).filter((p) => PLATAFORMAS.includes(p));
  if (!plataformas.length) throw new ErrorCaptura("Elige al menos una plataforma");
  const u = b.umbrales || {};
  const umbrales = {
    pico_sigmas: Number(u.pico_sigmas), ratio_verde_min: Number(u.ratio_verde_min),
    ratio_amarillo_min: Number(u.ratio_amarillo_min), retencion_positiva_pct: Number(u.retencion_positiva_pct),
  };
  if (!(umbrales.pico_sigmas > 0 && umbrales.pico_sigmas <= 10)) throw new ErrorCaptura("La sensibilidad de picos debe estar entre 0 y 10 desviaciones");
  if (!(umbrales.ratio_amarillo_min > 0 && umbrales.ratio_verde_min > umbrales.ratio_amarillo_min && umbrales.ratio_verde_min <= 100)) {
    throw new ErrorCaptura("El ratio verde debe ser mayor que el amarillo, y ambos positivos");
  }
  if (!(umbrales.retencion_positiva_pct >= 0 && umbrales.retencion_positiva_pct <= 100)) throw new ErrorCaptura("La retención debe estar entre 0 y 100%");
  const actualizacion = ACTUALIZACION.includes(b.actualizacion) ? b.actualizacion : "diaria";
  return { periodos, def, plataformas, umbrales, actualizacion };
}

router.put("/campana-config/panel", ...config, async (req, res) => {
  try {
    const d = datosPanel(req.body || {});
    await pool.query(
      `INSERT INTO ${SCHEMA}.monitoreo_config (campana_id, ambito_id, periodos, periodo_default, plataformas, umbrales, actualizacion)
       VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7)
       ON CONFLICT (campana_id) DO UPDATE SET periodos = EXCLUDED.periodos, periodo_default = EXCLUDED.periodo_default,
         plataformas = EXCLUDED.plataformas, umbrales = EXCLUDED.umbrales, actualizacion = EXCLUDED.actualizacion`,
      [req.contexto.campana_id, req.contexto.ambito_id, d.periodos, d.def, JSON.stringify(d.plataformas),
       JSON.stringify(d.umbrales), d.actualizacion]);
    res.json({ ok: true });
  } catch (e) { responderError(res, e, "panel"); }
});

export default router;
