// lib/campoPreguntas.js — preguntas del cuestionario de una campaña (todas sus versiones), con el
// nombre del candidato propio ya puesto. Lo usan la capa «Resultados del cuestionario» y los
// puntos de brigadeo (respuestas abiertas).
import { pool, SCHEMA } from "../db.js";

const conCandidato = (t, n) => (t || "").replaceAll("{candidato}", n || "el candidato");

// Preguntas de la campaña: la versión publicada vigente más las que solo existieron en versiones
// anteriores (para poder ver sus resultados).
export async function preguntasDe(campanaId) {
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

// Respuestas abiertas (preguntas tipo texto) de un conjunto de visitas: Map visita_id → [{pregunta, texto}].
// No se pintan en el mapa: se leen en el punto donde se levantaron.
export async function abiertasDeVisitas(campanaId, visitaIds, db = pool) {
  const ids = [...new Set(visitaIds.filter(Number.isInteger))];
  const res = new Map();
  if (!ids.length) return res;
  const { preguntas } = await preguntasDe(campanaId);
  const textos = new Map(preguntas.filter((q) => q.tipo === "texto").map((q) => [q.clave, q.texto]));
  if (!textos.size) return res;
  const orden = [...textos.keys()];
  const r = await db.query(
    `SELECT visita_id, pregunta, valor #>> '{}' AS texto FROM ${SCHEMA}.campo_respuesta
      WHERE campana_id = $1 AND pregunta = ANY($2) AND visita_id = ANY($3) AND jsonb_typeof(valor) = 'string'`,
    [campanaId, orden, ids]);
  for (const x of r.rows) {
    const t = (x.texto || "").trim();
    if (!t) continue;
    if (!res.has(x.visita_id)) res.set(x.visita_id, []);
    res.get(x.visita_id).push({ clave: x.pregunta, pregunta: textos.get(x.pregunta), texto: t });
  }
  for (const l of res.values()) l.sort((a, b) => orden.indexOf(a.clave) - orden.indexOf(b.clave));
  return res;
}
