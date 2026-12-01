// routes/campo-resultados.js — Resultados del cuestionario y calidad de captura (fase 8 · 8e).
// Todo es de la CAMPAÑA ELEGIDA (cabecera x-campana-id) y su ámbito.
//
//   GET /api/geoportal/campo-preguntas    preguntas para el selector de la capa
//   GET /api/geoportal/campo-resultados   capa por sección de UNA pregunta (?pregunta&modo&desde&hasta&brigada&version)
//   GET /api/geoportal/campo-textos       respuestas abiertas recientes (?pregunta)
//   GET /api/geoportal/campo-calidad      calidad de captura por capturista (superusuario, administrador, coordinador)
//   PUT /api/territorio/campo/umbral      mínimo de respuestas para pintar una sección (por campaña)
//
// Modos de la capa:  dominante · op:<clave> (% de una respuesta) · promedio (escala/número)
//                    base_dominante · base:<clave> (preguntas base, con la equivalencia: incluye
//                    todo el histórico de visitas, también las de antes del cuestionario).
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso, PERMISO_TERRITORIO } from "../middleware/auth.js";
import { consultaCampana } from "../lib/campana.js";

const router = Router();
const lectura = [requiereAuth, requierePermiso("consultar")];
const GRIS = "#d5d9de";
const fecha = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);
const conCandidato = (t, n) => (t || "").replaceAll("{candidato}", n || "el candidato");

// Preguntas de la campaña: la versión publicada vigente más las que solo existieron en versiones
// anteriores (para poder ver sus resultados).
async function preguntasDe(campanaId) {
  const [pub, ant, base, cand] = await Promise.all([
    pool.query(`SELECT ${SCHEMA}.campo_cuestionario_publicado($1) AS p`, [campanaId]),
    pool.query(`SELECT version, definicion FROM ${SCHEMA}.campo_cuestionario_version WHERE campana_id = $1 ORDER BY version DESC`, [campanaId]),
    pool.query(`SELECT clave, tipo, texto, opciones FROM ${SCHEMA}.campo_pregunta_base ORDER BY orden`),
    pool.query(`SELECT nombre FROM ${SCHEMA}.candidato WHERE campana_id = $1 AND activo AND es_postulante ORDER BY orden NULLS LAST LIMIT 1`, [campanaId]),
  ]);
  const vistas = new Map();
  for (const q of pub.rows[0].p.definicion.preguntas || []) vistas.set(q.clave, { ...q });
  for (const v of ant.rows) for (const q of v.definicion.preguntas || []) if (!vistas.has(q.clave)) vistas.set(q.clave, { ...q, archivada: true });
  const candidato = cand.rows[0]?.nombre || null;
  const baseDe = Object.fromEntries(base.rows.map((b) => [b.clave, b]));
  const preguntas = [...vistas.values()].map((q) => ({
    clave: q.clave, texto: conCandidato(q.texto, candidato), tipo: q.tipo, base: q.base || null,
    archivada: q.archivada === true || q.activa === false,
    opciones: (q.opciones || []).map((o) => ({ clave: o.clave, etiqueta: o.etiqueta, color: o.color, base: o.base || null, archivada: !!o.archivada })),
    opciones_base: q.base ? (baseDe[q.base]?.opciones || []) : null,
    escala: q.escala || null, numero: q.numero || null,
  }));
  return { preguntas, version: pub.rows[0].p.version, candidato };
}

router.get("/geoportal/campo-preguntas", ...lectura, async (req, res) => {
  try { res.json({ ok: true, ...(await preguntasDe(req.contexto.campana_id)) }); }
  catch (e) { console.error("✗ campo-preguntas:", e.message); res.status(500).json({ ok: false, error: "Error" }); }
});

// ── colores ──
const hex = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ""); const n = m ? parseInt(m[1], 16) : 0x8a94a0; return [n >> 16, (n >> 8) & 255, n & 255]; };
const aHex = (rgb) => `#${rgb.map((x) => Math.round(x).toString(16).padStart(2, "0")).join("")}`;
const mezcla = (a, b, t) => aHex(hex(a).map((x, i) => x + (hex(b)[i] - x) * Math.max(0, Math.min(1, t))));
const rampa = (t) => (t < 0.5 ? mezcla("#d1434a", "#e0a52a", t * 2) : mezcla("#e0a52a", "#2e9e5b", (t - 0.5) * 2));
const PALETA_BASE = { si: "#2e9e5b", no: "#8a94a0", positiva: "#2e9e5b", regular: "#e0a52a", negativa: "#d1434a", no_sabe: "#8a94a0" };

router.get("/geoportal/campo-resultados", ...lectura, async (req, res) => {
  const ambito = req.contexto.ambito_id;
  const camp = req.contexto.campana_id;
  try {
    const { preguntas } = await preguntasDe(camp);
    const q = preguntas.find((p) => p.clave === req.query.pregunta) || preguntas.find((p) => !p.archivada) || preguntas[0];
    if (!q) return res.json({ type: "FeatureCollection", features: [], meta: { vacio: true } });
    const numerica = q.tipo === "escala" || q.tipo === "numero";
    let modo = String(req.query.modo || (numerica ? "promedio" : "dominante"));
    const esBase = modo.startsWith("base");
    if (esBase && !q.base) modo = "dominante";
    if (numerica && !modo.startsWith("promedio")) modo = "promedio";
    const lect = modo.startsWith("base") ? "base" : "campana";
    // Opciones de la lectura: las de la campaña o las base (equivalencia).
    let opciones = lect === "base"
      ? (q.opciones_base || []).map((o) => ({ clave: o.clave, etiqueta: o.etiqueta, color: o.color || PALETA_BASE[o.clave] || "#8a94a0" }))
      : q.opciones; // también las archivadas: siguen en los resultados
    if (q.tipo === "candidato" || q.tipo === "tema") {
      const t = q.tipo === "candidato" ? "candidato" : "tema_debate";
      const r = await pool.query(`SELECT id::text AS clave, nombre AS etiqueta, color FROM ${SCHEMA}.${t} WHERE campana_id = $1`, [camp]);
      opciones = r.rows.map((o) => ({ ...o, color: o.color || "#5b6b7a" }));
    }
    const version = Number.parseInt(req.query.version, 10);
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.geoportal_campo_resultados_build($1, $2, $3, $4, $5, $6, $7, $8) AS fc`,
      [ambito, q.clave, lect, q.tipo, fecha(req.query.desde), fecha(req.query.hasta),
       req.query.brigada ? String(req.query.brigada) : null, lect === "campana" && Number.isInteger(version) ? version : null]);
    const fc = r.rows[0].fc;
    const umbral = fc.meta.umbral;
    const elegida = modo.includes(":") ? modo.split(":")[1] : null;
    const opDe = Object.fromEntries(opciones.map((o) => [o.clave, o]));
    // Rango de promedios (número): para la rampa de color.
    const proms = fc.features.map((f) => f.properties.promedio).filter((x) => x != null).map(Number);
    const pmin = q.tipo === "escala" ? q.escala?.min ?? 1 : proms.length ? Math.min(...proms) : 0;
    const pmax = q.tipo === "escala" ? q.escala?.max ?? 5 : proms.length ? Math.max(...proms) : 1;

    for (const f of fc.features) {
      const p = f.properties;
      p.sin_datos = p.n === 0;
      p.pocos_datos = p.n > 0 && p.n < umbral;
      const filas = [["Respuestas", String(p.n)]];
      let color = GRIS, valor = null;
      if (!p.sin_datos && !p.pocos_datos && q.tipo !== "texto") {
        if (numerica) {
          valor = p.promedio;
          color = rampa(pmax > pmin ? (Number(valor) - pmin) / (pmax - pmin) : 0.5);
        } else if (elegida) {
          valor = Math.round((1000 * (p.dist[elegida] || 0)) / p.n) / 10;
          color = mezcla("#ffffff", opDe[elegida]?.color || "#5b6b7a", 0.15 + 0.85 * (valor / 100));
        } else {
          const orden = opciones.map((o) => o.clave);
          const gan = Object.entries(p.dist).sort((a, b) => b[1] - a[1] || orden.indexOf(a[0]) - orden.indexOf(b[0]))[0];
          if (gan) { valor = Math.round((1000 * gan[1]) / p.n) / 10; color = opDe[gan[0]]?.color || "#5b6b7a"; p.dominante = gan[0]; }
        }
      }
      if (numerica && p.promedio != null) filas.push(["Promedio", String(p.promedio)]);
      if (!numerica && q.tipo !== "texto") {
        Object.entries(p.dist).sort((a, b) => b[1] - a[1]).slice(0, 5)
          .forEach(([k, c]) => filas.push([opDe[k]?.etiqueta || k, `${c} (${Math.round((100 * c) / Math.max(p.n, 1))}%)`]));
      }
      if (p.pocos_datos) filas.push(["", `Pocos datos (menos de ${umbral})`]);
      p.valor = valor; p.color = color; p.filas = filas;
      delete p.dist;
    }
    const totales = fc.meta.dist_total || {};
    fc.meta = {
      ...fc.meta, modo, tipo: q.tipo, pregunta_texto: q.texto, base: q.base,
      promedio: fc.meta.n_num_total ? Math.round((100 * fc.meta.suma_total) / fc.meta.n_num_total) / 100 : null,
      rango: numerica ? { min: pmin, max: pmax } : null,
      opciones: opciones.map((o) => ({ ...o, total: totales[o.clave] || 0,
        pct: fc.meta.n_total ? Math.round((1000 * (totales[o.clave] || 0)) / fc.meta.n_total) / 10 : 0 })),
      secciones_con_datos: fc.features.filter((f) => f.properties.n >= umbral).length,
      secciones_pocos_datos: fc.features.filter((f) => f.properties.pocos_datos).length,
    };
    delete fc.meta.dist_total;
    res.json(fc);
  } catch (e) {
    console.error("✗ campo-resultados:", e.message);
    res.status(500).json({ ok: false, error: "Error al cargar los resultados" });
  }
});

router.get("/geoportal/campo-textos", ...lectura, async (req, res) => {
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.campo_textos($1, $2, $3) AS t`,
      [req.contexto.ambito_id, String(req.query.pregunta || ""), 50]);
    res.json({ ok: true, textos: r.rows[0].t });
  } catch (e) { console.error("✗ campo-textos:", e.message); res.status(500).json({ ok: false, error: "Error" }); }
});

// Señales de alerta de la calidad de captura.
const ALERTAS = (x) => [
  x.rapidas >= 3 && `${x.rapidas} diálogos efectivos de 1 minuto o menos`,
  x.rafagas >= 3 && `${x.rafagas} visitas a menos de 1 minuto de la anterior`,
  x.mismo_punto >= 3 && `${x.mismo_punto} visitas en el mismo punto el mismo día`,
  x.fuera > 0 && `${x.fuera} fuera de su sección`,
  x.en_revision > 0 && `${x.en_revision} en revisión por el candado de GPS`,
].filter(Boolean);

router.get("/geoportal/campo-calidad", requiereAuth, requierePermiso(PERMISO_TERRITORIO), async (req, res) => {
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.campo_calidad($1, $2, $3) AS c`,
      [req.contexto.ambito_id, fecha(req.query.desde), fecha(req.query.hasta)]);
    const filas = r.rows[0].c.map((x) => ({ ...x, alertas: ALERTAS(x) }));
    res.json({ ok: true, capturistas: filas, con_alertas: filas.filter((x) => x.alertas.length).length });
  } catch (e) { console.error("✗ campo-calidad:", e.message); res.status(500).json({ ok: false, error: "Error" }); }
});

router.put("/territorio/campo/umbral", requiereAuth, requierePermiso(PERMISO_TERRITORIO), async (req, res) => {
  const n = Number.parseInt(req.body?.umbral, 10);
  if (!Number.isInteger(n) || n < 1 || n > 100) return res.status(422).json({ ok: false, error: "El mínimo debe ser de 1 a 100 respuestas" });
  try {
    const camp = req.contexto.campana_id;
    await pool.query(
      `INSERT INTO ${SCHEMA}.campo_cuestionario (campana_id, borrador, umbral_minimo, actualizado_por)
       VALUES ($1, ${SCHEMA}.campo_cuestionario_publicado($1) -> 'definicion', $2, $3)
       ON CONFLICT (campana_id) DO UPDATE SET umbral_minimo = EXCLUDED.umbral_minimo`, [camp, n, req.usuario.id]);
    res.json({ ok: true, umbral: n });
  } catch (e) { console.error("✗ campo/umbral:", e.message); res.status(500).json({ ok: false, error: "No se pudo guardar" }); }
});

export default router;
