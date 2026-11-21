// routes/encuestas.js
// Componente 2.2 (Encuestas) del Diagnóstico — sistema de campañas.
//
// La campaña elegida llega en la cabecera 'x-campana-id'. requierePermiso valida el acceso y deja
// req.contexto { campana_id, ambito_id, … }; el ámbito SIEMPRE sale de la campaña.
//
// Fase 5 · bloque 5f-1: captura del admin de la campaña (PERMISO_MODULOS).
// Una encuesta se carga de una de dos formas:
//   · microdatos  — un CSV con una fila por entrevista; el sistema calcula intención, aprobación,
//                   problemas y, si es de seguimiento, el tracking diario
//   · resultados  — los porcentajes que trae el reporte de la casa encuestadora
//
//   GET    /api/encuestas                         → panel (core.encuestas_config)
//   GET    /api/encuestas/captura                 → encuestas, candidatos y problemas para capturar
//   POST   /api/encuestas/encuesta                → crear (sin id) o editar (con id)
//   DELETE /api/encuestas/encuesta/:id
//   POST   /api/encuestas/encuesta/:id/resultados → { voto:[{candidato_id,pct}], aprobacion, problemas:[{problema_id,pct}] }
//   POST   /api/encuestas/encuesta/:id/microdatos → { filas:[{fecha,seccion,voto,aprueba,problema,peso}] } (reemplaza)
//   POST   /api/encuestas/problemas               → { nombre, color }
//   PUT    /api/encuestas/problemas/:id           → { nombre?, color?, activo?, orden? }
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso, PERMISO_MODULOS } from "../middleware/auth.js";
import { consultaCampana, enCampana } from "../lib/campana.js";
import { claveDe } from "./campana-catalogos.js";

const router = Router();
const lectura   = [requiereAuth, requierePermiso("consultar")];
const escritura = [requiereAuth, requierePermiso(PERMISO_MODULOS)];   // fase 5f: solo el admin
export const MAX_FILAS = 50000;

class ErrorCaptura extends Error { constructor(m, s = 422, extra = null) { super(m); this.status = s; this.extra = extra; } }
function responder(res, e, etiqueta) {
  if (e instanceof ErrorCaptura) return res.status(e.status).json({ ok: false, error: e.message, ...(e.extra || {}) });
  console.error(`✗ encuestas ${etiqueta}:`, e.message);
  return res.status(500).json({ ok: false, error: "No se pudo completar la operación" });
}
const texto = (v, max, nombre) => {
  if (v == null) return null;
  const t = String(v).trim();
  if (t.length > max) throw new ErrorCaptura(`${nombre} puede tener hasta ${max} caracteres`);
  return t || null;
};
function fechaISO(v) {
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  let a, mes, d;
  if (m) [, a, mes, d] = m;
  else if ((m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/))) [, d, mes, a] = m;
  else return null;
  const iso = `${a}-${String(mes).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
  const f = new Date(`${iso}T12:00:00Z`);
  return Number.isNaN(f.getTime()) || f.toISOString().slice(0, 10) !== iso ? null : iso;
}
function numero(v, nombre, min, max, { entero = false } = {}) {
  if (v == null || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  if (!Number.isFinite(n) || n < min || n > max || (entero && !Number.isInteger(n))) throw new ErrorCaptura(`${nombre} debe ser un número entre ${min} y ${max}`);
  return n;
}
const id = (v) => { const n = Number.parseInt(v, 10); return Number.isInteger(n) && n > 0 ? n : 0; };
/** Para comparar nombres: sin acentos, minúsculas, espacios simples. */
export const normal = (s) => String(s ?? "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/\s+/g, " ").trim();

async function encuestaDeCampana(db, campana, encuestaId) {
  const r = await db.query(`SELECT * FROM ${SCHEMA}.encuesta WHERE id = $1 AND campana_id = $2`, [id(encuestaId), campana]);
  if (!r.rows.length) throw new ErrorCaptura("La encuesta no existe en esta campaña.", 404);
  return r.rows[0];
}

// ─────────────────────────────────────────────── panel
router.get("/encuestas", ...lectura, async (req, res) => {
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.encuestas_config($1) AS cfg`, [req.contexto.ambito_id]);
    const cfg = r.rows[0] && r.rows[0].cfg;
    if (!cfg) return res.status(404).json({ ok: false, error: "Ámbito no encontrado" });
    res.json({ ...cfg, puede_editar: req.contexto.permisos?.[PERMISO_MODULOS] === true });
  } catch (e) { responder(res, e, "panel"); }
});

// ─────────────────────────────────────────────── captura: lo necesario para la pantalla
router.get("/encuestas/captura", ...lectura, async (req, res) => {
  const camp = req.contexto.campana_id;
  try {
    const [enc, cand, prob] = await Promise.all([
      pool.query(
        `SELECT e.id, e.casa, e.tipo, e.captura, e.fecha_inicio, e.fecha_fin, e.muestra_n, e.margen_error, e.nivel_confianza,
                e.metodologia, e.fuente, e.notas, e.es_prueba,
                (SELECT count(*)::int FROM ${SCHEMA}.encuesta_respuesta r WHERE r.encuesta_id = e.id) AS n_respuestas,
                (SELECT coalesce(jsonb_agg(jsonb_build_object('pregunta', x.pregunta, 'candidato_id', x.candidato_id,
                    'problema_id', x.problema_id, 'pct', x.pct)), '[]'::jsonb)
                   FROM ${SCHEMA}.encuesta_resultado x WHERE x.encuesta_id = e.id) AS resultados
           FROM ${SCHEMA}.encuesta e WHERE e.campana_id = $1 ORDER BY e.fecha_fin DESC, e.id DESC`, [camp]),
      pool.query(
        `SELECT id, nombre, partido, color, activo,
                CASE WHEN es_postulante AND es_candidato THEN 'propio' WHEN es_candidato THEN 'rival' ELSE 'encuesta' END AS tipo
           FROM ${SCHEMA}.candidato WHERE campana_id = $1
          ORDER BY activo DESC, (es_postulante AND es_candidato) DESC, es_candidato DESC, orden NULLS LAST, nombre`, [camp]),
      pool.query(`SELECT id, clave, nombre, color, orden, activo FROM ${SCHEMA}.problema_catalogo WHERE campana_id = $1 ORDER BY orden, nombre`, [camp]),
    ]);
    res.json({ ok: true, encuestas: enc.rows, candidatos: cand.rows, problemas: prob.rows,
               puede_editar: req.contexto.permisos?.[PERMISO_MODULOS] === true, max_filas: MAX_FILAS });
  } catch (e) { responder(res, e, "captura"); }
});

// ─────────────────────────────────────────────── alta / edición / borrado
router.post("/encuestas/encuesta", ...escritura, async (req, res) => {
  const b = req.body || {};
  const { campana_id: camp, ambito_id: ambito } = req.contexto;
  try {
    const casa = texto(b.casa, 120, "La casa encuestadora");
    if (!casa) throw new ErrorCaptura("Escribe la casa encuestadora");
    if (!["corte", "seguimiento"].includes(b.tipo)) throw new ErrorCaptura("Elige si es encuesta de corte o de seguimiento");
    if (!["microdatos", "resultados"].includes(b.captura)) throw new ErrorCaptura("Elige cómo se captura: microdatos o resultados");
    if (b.tipo === "seguimiento" && b.captura !== "microdatos") throw new ErrorCaptura("Las encuestas de seguimiento diario se cargan con microdatos");
    const ini = fechaISO(b.fecha_inicio), fin = fechaISO(b.fecha_fin);
    if (!ini || !fin) throw new ErrorCaptura("Indica las fechas de levantamiento (AAAA-MM-DD)");
    if (fin < ini) throw new ErrorCaptura("La fecha de cierre no puede ser antes del inicio");
    const valores = [casa, b.tipo, b.captura, ini, fin,
      numero(b.muestra_n, "La muestra", 1, 1000000, { entero: true }), numero(b.margen_error, "El margen de error", 0, 50),
      numero(b.nivel_confianza, "El nivel de confianza", 50, 100),
      texto(b.metodologia, 300, "La metodología"), texto(b.fuente, 120, "La fuente"), texto(b.notas, 1000, "Las notas")];
    const salida = await enCampana(camp, async (db) => {
      if (b.id) {
        const act = await encuestaDeCampana(db, camp, b.id);
        if (act.captura !== b.captura) {
          const hay = (await db.query(
            `SELECT (SELECT count(*) FROM ${SCHEMA}.encuesta_respuesta WHERE encuesta_id = $1) + (SELECT count(*) FROM ${SCHEMA}.encuesta_resultado WHERE encuesta_id = $1) AS n`,
            [act.id])).rows[0].n;
          if (Number(hay) > 0) throw new ErrorCaptura("Para cambiar la forma de captura, primero borra los datos cargados de esta encuesta");
        }
        await db.query(
          `UPDATE ${SCHEMA}.encuesta SET casa=$1, tipo=$2, captura=$3, fecha_inicio=$4, fecha_fin=$5, muestra_n=$6, margen_error=$7,
             nivel_confianza=$8, metodologia=$9, fuente=$10, notas=$11 WHERE id=$12 AND campana_id=$13`, [...valores, act.id, camp]);
        if (act.tipo !== b.tipo) await db.query(`SELECT ${SCHEMA}.recalcular_tracking($1)`, [ambito]);
        return act.id;
      }
      const r = await db.query(
        `INSERT INTO ${SCHEMA}.encuesta (casa, tipo, captura, fecha_inicio, fecha_fin, muestra_n, margen_error, nivel_confianza,
           metodologia, fuente, notas, campana_id, ambito_id) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
        [...valores, camp, ambito]);
      return r.rows[0].id;
    });
    res.json({ ok: true, id: salida });
  } catch (e) { responder(res, e, "encuesta"); }
});

router.delete("/encuestas/encuesta/:id", ...escritura, async (req, res) => {
  const { campana_id: camp, ambito_id: ambito } = req.contexto;
  try {
    await enCampana(camp, async (db) => {
      const e = await encuestaDeCampana(db, camp, req.params.id);
      await db.query(`DELETE FROM ${SCHEMA}.encuesta WHERE id = $1 AND campana_id = $2`, [e.id, camp]);   // respuestas y resultados en cascada
      if (e.tipo === "seguimiento") await db.query(`SELECT ${SCHEMA}.recalcular_tracking($1)`, [ambito]);
    });
    res.json({ ok: true });
  } catch (e) { responder(res, e, "borrar encuesta"); }
});

// ─────────────────────────────────────────────── resultados ya calculados
router.post("/encuestas/encuesta/:id/resultados", ...escritura, async (req, res) => {
  const b = req.body || {};
  const camp = req.contexto.campana_id;
  try {
    const pct = (v, nombre) => numero(v, nombre, 0, 100);
    const voto = (Array.isArray(b.voto) ? b.voto : []).filter((x) => x && x.pct !== "" && x.pct != null)
      .map((x) => ({ candidato_id: id(x.candidato_id), pct: pct(x.pct, "Cada porcentaje de voto") }));
    const problemas = (Array.isArray(b.problemas) ? b.problemas : []).filter((x) => x && x.pct !== "" && x.pct != null)
      .map((x) => ({ problema_id: id(x.problema_id), pct: pct(x.pct, "Cada porcentaje de problema") }));
    const aprobacion = pct(b.aprobacion, "La aprobación");
    const suma = voto.reduce((s, x) => s + x.pct, 0);
    if (suma > 100.5) throw new ErrorCaptura(`Los porcentajes de voto suman ${suma.toFixed(1)}%: no pueden pasar de 100%`);
    if (new Set(voto.map((x) => x.candidato_id)).size !== voto.length) throw new ErrorCaptura("Hay un candidato repetido");
    if (new Set(problemas.map((x) => x.problema_id)).size !== problemas.length) throw new ErrorCaptura("Hay un problema repetido");
    await enCampana(camp, async (db) => {
      const e = await encuestaDeCampana(db, camp, req.params.id);
      if (e.captura !== "resultados") throw new ErrorCaptura("Esta encuesta se captura con microdatos");
      const cands = new Set((await db.query(`SELECT id FROM ${SCHEMA}.candidato WHERE campana_id = $1`, [camp])).rows.map((x) => x.id));
      if (voto.some((x) => !cands.has(x.candidato_id))) throw new ErrorCaptura("Hay un candidato que no es de esta campaña");
      const probs = new Set((await db.query(`SELECT id FROM ${SCHEMA}.problema_catalogo WHERE campana_id = $1`, [camp])).rows.map((x) => x.id));
      if (problemas.some((x) => !probs.has(x.problema_id))) throw new ErrorCaptura("Hay un problema que no es de esta campaña");
      await db.query(`DELETE FROM ${SCHEMA}.encuesta_resultado WHERE encuesta_id = $1`, [e.id]);
      await db.query(
        `INSERT INTO ${SCHEMA}.encuesta_resultado (encuesta_id, pregunta, candidato_id, problema_id, pct)
         SELECT $1, 'voto', c, NULL, p FROM unnest($2::int[], $3::numeric[]) AS t(c, p)
         UNION ALL SELECT $1, 'problema', NULL, c, p FROM unnest($4::int[], $5::numeric[]) AS t(c, p)
         UNION ALL SELECT $1, 'aprobacion', NULL, NULL, $6::numeric WHERE $6::numeric IS NOT NULL`,
        [e.id, voto.map((x) => x.candidato_id), voto.map((x) => x.pct), problemas.map((x) => x.problema_id), problemas.map((x) => x.pct), aprobacion]);
    });
    res.json({ ok: true });
  } catch (e) { responder(res, e, "resultados"); }
});

// ─────────────────────────────────────────────── microdatos (CSV ya leído en el navegador)
// Todo o nada: si una fila trae un error, no se guarda ninguna y se devuelven los errores con su línea.
router.post("/encuestas/encuesta/:id/microdatos", ...escritura, async (req, res) => {
  const filas = Array.isArray(req.body?.filas) ? req.body.filas : null;
  const { campana_id: camp, ambito_id: ambito } = req.contexto;
  try {
    if (!filas || !filas.length) throw new ErrorCaptura("El archivo no trae filas");
    if (filas.length > MAX_FILAS) throw new ErrorCaptura(`Se pueden cargar hasta ${MAX_FILAS.toLocaleString("es-MX")} entrevistas por encuesta`);
    const n = await enCampana(camp, async (db) => {
      const e = await encuestaDeCampana(db, camp, req.params.id);
      if (e.captura !== "microdatos") throw new ErrorCaptura("Esta encuesta se captura con resultados, no con microdatos");
      // Diccionarios para traducir texto → id
      const cand = new Map();
      for (const c of (await db.query(`SELECT id, nombre, partido FROM ${SCHEMA}.candidato WHERE campana_id = $1 AND activo`, [camp])).rows) {
        cand.set(normal(c.nombre), c.id); cand.set(String(c.id), c.id);
      }
      const prob = new Map();
      for (const p of (await db.query(`SELECT id, clave, nombre FROM ${SCHEMA}.problema_catalogo WHERE campana_id = $1 AND activo`, [camp])).rows) {
        prob.set(normal(p.nombre), p.id); prob.set(normal(p.clave), p.id);
      }
      const secc = new Map((await db.query(
        `SELECT v.seccion, v.id FROM ${SCHEMA}.secciones_de_ambito($1) sa JOIN geo.secciones_vigentes v ON v.id = sa.seccion_id`, [ambito])).rows
        .map((x) => [String(x.seccion), x.id]));
      const SI = new Set(["si", "s", "1", "true", "verdadero", "aprueba", "x"]);
      const NO = new Set(["no", "n", "0", "false", "falso", "desaprueba"]);
      const NULO = new Set(["", "ns", "nc", "ns/nc", "ns-nc", "nsnc", "no sabe", "no contesto"]);
      const errores = [];
      const cols = { f: [], s: [], v: [], a: [], p: [], w: [] };
      filas.forEach((fila, i) => {
        const linea = i + 2;   // la línea 1 del CSV es el encabezado
        const err = (msg) => { if (errores.length < 30) errores.push({ linea, error: msg }); };
        let fecha = null;
        if (fila.fecha != null && String(fila.fecha).trim() !== "") {
          fecha = fechaISO(fila.fecha);
          if (!fecha) return err(`Fecha «${fila.fecha}» inválida (usa AAAA-MM-DD o DD/MM/AAAA)`);
        } else if (e.tipo === "seguimiento") return err("Falta la fecha de la entrevista (obligatoria en encuestas de seguimiento)");
        let seccion = null;
        if (fila.seccion != null && String(fila.seccion).trim() !== "") {
          seccion = secc.get(String(Number.parseInt(fila.seccion, 10)));
          if (!seccion) return err(`La sección «${fila.seccion}» no es del ámbito de la campaña`);
        }
        let voto = null;
        const tv = normal(fila.voto);
        if (tv && !NULO.has(tv)) {
          voto = cand.get(tv);
          if (!voto) return err(`«${fila.voto}» no es un candidato ni una opción de la campaña`);
        }
        let aprueba = null;
        const ta = normal(fila.aprueba);
        if (SI.has(ta)) aprueba = true; else if (NO.has(ta)) aprueba = false;
        else if (!NULO.has(ta)) return err(`Aprobación «${fila.aprueba}» no se reconoce (usa sí, no o vacío)`);
        let problema = null;
        const tp = normal(fila.problema);
        if (tp && !NULO.has(tp)) {
          problema = prob.get(tp);
          if (!problema) return err(`«${fila.problema}» no está en la lista de problemas de la campaña`);
        }
        let peso = 1;
        if (fila.peso != null && String(fila.peso).trim() !== "") {
          peso = Number(String(fila.peso).replace(",", "."));
          if (!Number.isFinite(peso) || peso <= 0 || peso > 1000) return err(`Peso «${fila.peso}» inválido (debe ser mayor a 0)`);
        }
        if (voto == null && aprueba == null && problema == null) return err("La fila no trae voto, aprobación ni problema");
        cols.f.push(fecha); cols.s.push(seccion); cols.v.push(voto); cols.a.push(aprueba); cols.p.push(problema); cols.w.push(peso);
      });
      if (errores.length) throw new ErrorCaptura("El archivo tiene errores; no se guardó nada", 422, { errores });
      await db.query(`DELETE FROM ${SCHEMA}.encuesta_respuesta WHERE encuesta_id = $1`, [e.id]);
      await db.query(
        `INSERT INTO ${SCHEMA}.encuesta_respuesta (encuesta_id, fecha_entrevista, seccion_id, voto_candidato_id, aprueba, problema_id, peso)
         SELECT $1, f, s, v, a, p, w FROM unnest($2::date[], $3::int[], $4::int[], $5::boolean[], $6::int[], $7::numeric[]) AS t(f, s, v, a, p, w)`,
        [e.id, cols.f, cols.s, cols.v, cols.a, cols.p, cols.w]);
      if (e.tipo === "seguimiento") await db.query(`SELECT ${SCHEMA}.recalcular_tracking($1)`, [ambito]);
      return cols.f.length;
    });
    res.json({ ok: true, entrevistas: n });
  } catch (e) { responder(res, e, "microdatos"); }
});

// ─────────────────────────────────────────────── lista de problemas de la campaña
router.post("/encuestas/problemas", ...escritura, async (req, res) => {
  const b = req.body || {};
  const { campana_id: camp, ambito_id: ambito } = req.contexto;
  try {
    const nombre = texto(b.nombre, 80, "El nombre");
    if (!nombre) throw new ErrorCaptura("Escribe el nombre del problema");
    if (b.color && !/^#[0-9a-f]{6}$/i.test(b.color)) throw new ErrorCaptura("El color debe tener el formato #RRGGBB");
    const ya = (await pool.query(`SELECT clave, lower(nombre) AS n FROM ${SCHEMA}.problema_catalogo WHERE campana_id = $1`, [camp])).rows;
    if (ya.some((x) => x.n === nombre.toLowerCase())) throw new ErrorCaptura("Ya existe un problema con ese nombre");
    const usadas = new Set(ya.map((x) => x.clave));
    let clave = claveDe(nombre);
    for (let i = 2; usadas.has(clave); i++) clave = `${claveDe(nombre)}_${i}`;
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.problema_catalogo (campana_id, ambito_id, clave, nombre, color, orden, activo)
       VALUES ($1,$2,$3,$4,$5, coalesce((SELECT max(orden) + 1 FROM ${SCHEMA}.problema_catalogo WHERE campana_id = $1), 1), true) RETURNING id`,
      [camp, ambito, clave, nombre, b.color ? b.color.toLowerCase() : null]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (e) { responder(res, e, "alta problema"); }
});

router.put("/encuestas/problemas/:id", ...escritura, async (req, res) => {
  const b = req.body || {};
  const camp = req.contexto.campana_id;
  try {
    const act = (await pool.query(`SELECT * FROM ${SCHEMA}.problema_catalogo WHERE id = $1 AND campana_id = $2`, [id(req.params.id), camp])).rows[0];
    if (!act) throw new ErrorCaptura("Ese problema no es de esta campaña", 404);
    const nombre = "nombre" in b ? texto(b.nombre, 80, "El nombre") : act.nombre;
    if (!nombre) throw new ErrorCaptura("Escribe el nombre del problema");
    if (nombre.toLowerCase() !== act.nombre.toLowerCase()) {
      const dup = await pool.query(`SELECT 1 FROM ${SCHEMA}.problema_catalogo WHERE campana_id = $1 AND lower(nombre) = lower($2) AND id <> $3`, [camp, nombre, act.id]);
      if (dup.rows.length) throw new ErrorCaptura("Ya existe un problema con ese nombre");
    }
    const color = "color" in b ? (b.color || null) : act.color;
    if (color && !/^#[0-9a-f]{6}$/i.test(color)) throw new ErrorCaptura("El color debe tener el formato #RRGGBB");
    const orden = "orden" in b ? Number.parseInt(b.orden, 10) : act.orden;
    if (!Number.isInteger(orden) || orden < 0 || orden > 10000) throw new ErrorCaptura("Orden inválido");
    await pool.query(`UPDATE ${SCHEMA}.problema_catalogo SET nombre=$2, color=$3, orden=$4, activo=$5 WHERE id=$1`,
      [act.id, nombre, color, orden, "activo" in b ? b.activo === true : act.activo]);
    res.json({ ok: true });
  } catch (e) { responder(res, e, "editar problema"); }
});

export default router;
