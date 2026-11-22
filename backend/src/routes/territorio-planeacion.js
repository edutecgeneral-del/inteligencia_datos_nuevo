// routes/territorio-planeacion.js — Planeación de Territorio (fase 5 · bloque 5d).
//
// La captura el admin de la campaña y los coordinadores (permiso 'editar'); el resto consulta.
//   Promoción:   fase 6 — cada actividad tiene su unidad; la meta base por sección de cada actividad,
//                la meta propia de una sección (o 0 = no aplica ahí) y la prioridad (una a una o en bloque).
//                La meta total de una actividad es la suma de sus metas por sección.
//   Movilización: dos modos —'global' (se captura el total y se reparte por lista nominal) o
//                'por_seccion' (se captura cada sección y el total es la suma)— y metas por casilla
//   Rutas:       plan de recorridos dibujado en el mapa (fecha, brigada, responsable)
//
//   GET  /api/territorio/planeacion
//   PUT  /api/territorio/planeacion/tipos/:actividad_id          { modo?, meta?, meta_seccion? }
//                                                                 (modo por_seccion | total; meta = total de campaña)
//   POST /api/territorio/planeacion/tipos/:actividad_id/repartir (reparte el total por lista nominal)
//   PUT  /api/territorio/planeacion/secciones/:seccion_id        { prioritaria?, metas?: { <actividad_id>: número | null } }
//                                                                 (null = usar la meta base; 0 = no aplica en la sección)
//   POST /api/territorio/planeacion/secciones/bloque             { filtro:{tipo_votante, solo_prioritarias},
//                                                                   cambios:{prioritaria?, actividad_id?, meta? } }
//   (siguen aceptando meta / meta_actividades de la pantalla anterior a la fase 6)
//   PUT  /api/territorio/planeacion/movilizacion                 { modo, meta_global }
//   POST /api/territorio/planeacion/movilizacion/repartir-secciones
//   PUT  /api/territorio/planeacion/movilizacion/secciones/:seccion_id   { meta }
//   POST /api/territorio/planeacion/movilizacion/repartir-casillas      { seccion_id? }
//   GET  /api/territorio/planeacion/movilizacion/casillas/:seccion_id
//   PUT  /api/territorio/planeacion/movilizacion/casillas         { seccion_id, casilla_clave, meta }
//   GET  /api/territorio/planeacion/meta-votos                     (fase 6c: meta de votos, voto duro, brecha)
//   PUT  /api/territorio/planeacion/meta-votos                     { modo: porcentaje|total|null, porcentaje?, total? }  (solo admin)
//   PUT  /api/territorio/planeacion/meta-votos/secciones/:seccion_id { meta: número | null }  (solo admin; null = reparto)
//   DELETE /api/territorio/planeacion/meta-votos/ajustes           (solo admin; quita los ajustes por sección)
//   GET  /api/territorio/planeacion/rutas
//   POST /api/territorio/planeacion/rutas                         { coords:[[lng,lat],…], fecha_ruta, brigada, responsable }
//   PUT  /api/territorio/planeacion/rutas/:id                     (mismos campos)
//   DELETE /api/territorio/planeacion/rutas/:id
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso, PERMISO_TERRITORIO, PERMISO_MODULOS } from "../middleware/auth.js";
import { consultaCampana, enCampana } from "../lib/campana.js";

const router = Router();
const lectura = [requiereAuth, requierePermiso("consultar")];
const edicion = [requiereAuth, requierePermiso(PERMISO_TERRITORIO)];   // admin y coordinadores
const soloAdmin = [requiereAuth, requierePermiso(PERMISO_MODULOS)];    // meta de votos: solo el admin (fase 6c)
const BASE = "/territorio/planeacion";
const TIPOS_VOTANTE = ["duro", "blando", "oposicion"];

class ErrorCaptura extends Error { constructor(m, s = 422) { super(m); this.status = s; } }
function responder(res, e, etiqueta) {
  if (e instanceof ErrorCaptura) return res.status(e.status).json({ ok: false, error: e.message });
  if (e.code === "P0001") return res.status(422).json({ ok: false, error: e.message });
  console.error(`✗ planeacion ${etiqueta}:`, e.message);
  return res.status(500).json({ ok: false, error: "No se pudo completar la operación" });
}
// Entero ≥ 0 o null (vacío). Lanza si no es válido.
function metaOpcional(v, nombre, max = 1_000_000) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > max) throw new ErrorCaptura(`${nombre} debe ser un entero entre 0 y ${max.toLocaleString("es-MX")}`);
  return n;
}
async function seccionDelAmbito(db, ambito, seccionId) {
  const r = await db.query(`SELECT 1 FROM ${SCHEMA}.secciones_de_ambito($1) WHERE seccion_id = $2`, [ambito, seccionId]);
  if (!r.rows.length) throw new ErrorCaptura("Esa sección no es del ámbito de la campaña");
}
const texto = (v, max = 120) => (v == null ? null : (String(v).trim().replace(/\s+/g, " ").slice(0, max) || null));

// ─────────────────────────────────────────────── lectura
router.get(BASE, ...lectura, async (req, res) => {
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.territorio_planeacion($1) AS p`, [req.contexto.ambito_id]);
    res.json({ ok: true, ...r.rows[0].p, puede_editar: req.contexto.permisos?.[PERMISO_TERRITORIO] === true });
  } catch (e) { responder(res, e, "lectura"); }
});

// ─────────────────────────────────────────────── promoción
async function actividadesActivas(db) {
  const r = await db.query(`SELECT id, nombre FROM ${SCHEMA}.campana_actividad_cat WHERE activo`);
  return new Map(r.rows.map((x) => [x.id, x.nombre]));
}
// { "<actividad_id>": número | null } → [[id, meta|null], …] validado contra el catálogo.
async function metasDeCuerpo(db, metas) {
  if (metas == null) return [];
  if (typeof metas !== "object" || Array.isArray(metas)) throw new ErrorCaptura("Las metas deben venir por actividad");
  const cat = await actividadesActivas(db);
  return Object.entries(metas).map(([k, v]) => {
    const id = Number.parseInt(k, 10);
    if (!cat.has(id)) throw new ErrorCaptura("Una de las actividades no existe en el catálogo");
    return [id, metaOpcional(v, `La meta de «${cat.get(id)}»`)];
  });
}
async function guardarMetasSeccion(db, camp, seccion, pares) {
  for (const [act, meta] of pares) {
    if (meta === null) {
      await db.query(`DELETE FROM ${SCHEMA}.campana_meta_tipo_seccion WHERE campana_id = $1 AND seccion_id = $2 AND actividad_id = $3`,
        [camp, seccion, act]);
    } else {
      await db.query(
        `INSERT INTO ${SCHEMA}.campana_meta_tipo_seccion (campana_id, seccion_id, actividad_id, meta, es_prueba)
         VALUES ($1,$2,$3,$4,false)
         ON CONFLICT (campana_id, seccion_id, actividad_id) DO UPDATE SET meta = EXCLUDED.meta, es_prueba = false`,
        [camp, seccion, act, meta]);
    }
  }
}

// Meta de una actividad (fase 6). Dos modos:
//   · por_seccion: meta base por sección (meta_seccion); la meta total es la suma de secciones.
//   · total:       meta total de la campaña (meta); se reparte por lista nominal con /repartir.
// Al pasar a «total» sin dar el total, arranca con la suma actual de las secciones.
const MODOS_META = ["por_seccion", "total"];
router.put(`${BASE}/tipos/:actividad_id`, ...edicion, async (req, res) => {
  try {
    const act = Number.parseInt(req.params.actividad_id, 10);
    const b = req.body || {};
    const cambiaModo = b.modo !== undefined;
    if (cambiaModo && !MODOS_META.includes(b.modo)) throw new ErrorCaptura("Modo de meta inválido");
    const cambiaBase = "meta_seccion" in b;
    const cambiaTotal = "meta" in b;
    if (!cambiaModo && !cambiaBase && !cambiaTotal) throw new ErrorCaptura("No hay nada que guardar");
    const metaSec = cambiaBase ? metaOpcional(b.meta_seccion, "La meta por sección") : null;
    let meta = cambiaTotal ? metaOpcional(b.meta, "La meta total") : null;
    const cat = await pool.query(`SELECT 1 FROM ${SCHEMA}.campana_actividad_cat WHERE id = $1 AND activo`, [act]);
    if (!cat.rows.length) throw new ErrorCaptura("Esa actividad no existe en el catálogo", 404);
    const camp = req.contexto.campana_id;
    let fijaTotal = cambiaTotal;
    if (cambiaModo && b.modo === "total" && !cambiaTotal) {
      const s = await pool.query(
        `SELECT coalesce(sum(meta) FILTER (WHERE meta > 0), 0)::int AS s FROM ${SCHEMA}.promocion_detalle($1) WHERE actividad_id = $2`,
        [camp, act]);
      meta = s.rows[0].s; fijaTotal = true;
    }
    await pool.query(
      `INSERT INTO ${SCHEMA}.campana_meta_tipo (campana_id, actividad_id, meta, meta_seccion, modo, es_semilla)
       VALUES ($1,$2,$3,$4,coalesce($5,'por_seccion'),false)
       ON CONFLICT (campana_id, actividad_id) DO UPDATE
         SET meta = CASE WHEN $6 THEN EXCLUDED.meta ELSE ${SCHEMA}.campana_meta_tipo.meta END,
             meta_seccion = CASE WHEN $7 THEN EXCLUDED.meta_seccion ELSE ${SCHEMA}.campana_meta_tipo.meta_seccion END,
             modo = CASE WHEN $5 IS NOT NULL THEN EXCLUDED.modo ELSE ${SCHEMA}.campana_meta_tipo.modo END,
             es_semilla = false`,
      [camp, act, meta, metaSec, cambiaModo ? b.modo : null, fijaTotal, cambiaBase]);
    await pool.query(
      `DELETE FROM ${SCHEMA}.campana_meta_tipo
        WHERE campana_id = $1 AND actividad_id = $2 AND meta IS NULL AND meta_seccion IS NULL AND modo = 'por_seccion'`,
      [camp, act]);
    res.json({ ok: true, meta });
  } catch (e) { responder(res, e, "tipo"); }
});

// Reparte la meta total de una actividad (modo total) entre las secciones por lista nominal.
// Reemplaza las metas propias de esa actividad en todas las secciones.
router.post(`${BASE}/tipos/:actividad_id/repartir`, ...edicion, async (req, res) => {
  try {
    const act = Number.parseInt(req.params.actividad_id, 10);
    const r = await pool.query(`SELECT ${SCHEMA}.promocion_repartir($1, $2) AS n`, [req.contexto.campana_id, act]);
    res.json({ ok: true, secciones: r.rows[0].n });
  } catch (e) {
    if (e.code === "22023") return res.status(422).json({ ok: false, error: "Primero pon la meta total de la actividad" });
    responder(res, e, "repartir");
  }
});

// Una sección: prioridad y/o metas propias por actividad.
router.put(`${BASE}/secciones/:seccion_id`, ...edicion, async (req, res) => {
  try {
    const sec = Number.parseInt(req.params.seccion_id, 10);
    const b = req.body || {};
    const { ambito_id: ambito, campana_id: camp } = req.contexto;
    const cambiaPrior = typeof b.prioritaria === "boolean";
    const cambiaMetaAnt = "meta_actividades" in b;   // pantalla anterior a la fase 6
    if (!cambiaPrior && !cambiaMetaAnt && b.metas == null) throw new ErrorCaptura("No hay nada que guardar");
    const metaAnt = cambiaMetaAnt ? metaOpcional(b.meta_actividades, "La meta de actividades", 100_000) : null;
    await enCampana(camp, async (db) => {
      await seccionDelAmbito(db, ambito, sec);
      const pares = await metasDeCuerpo(db, b.metas);
      if (cambiaPrior || cambiaMetaAnt) {
        await db.query(
          `INSERT INTO ${SCHEMA}.campana_meta_seccion (campana_id, ambito_id, seccion_id, meta_actividades, prioritaria, es_semilla)
           VALUES ($1,$2,$3,$4,$5,false)
           ON CONFLICT (campana_id, seccion_id) DO UPDATE
             SET meta_actividades = CASE WHEN $6 THEN EXCLUDED.meta_actividades ELSE ${SCHEMA}.campana_meta_seccion.meta_actividades END,
                 prioritaria = CASE WHEN $7 THEN EXCLUDED.prioritaria ELSE ${SCHEMA}.campana_meta_seccion.prioritaria END,
                 es_semilla = false`,
          [camp, ambito, sec, metaAnt, cambiaPrior ? b.prioritaria : false, cambiaMetaAnt, cambiaPrior]);
        await db.query(
          `DELETE FROM ${SCHEMA}.campana_meta_seccion
            WHERE campana_id = $1 AND seccion_id = $2 AND meta_actividades IS NULL AND NOT prioritaria`, [camp, sec]);
      }
      await guardarMetasSeccion(db, camp, sec, pares);
    });
    res.json({ ok: true });
  } catch (e) { responder(res, e, "seccion"); }
});

// En bloque: filtra por tipo de votante (lectura electoral de la campaña) y/o solo prioritarias,
// y cambia la prioridad y/o la meta propia de UNA actividad (null = volver a la meta base).
router.post(`${BASE}/secciones/bloque`, ...edicion, async (req, res) => {
  try {
    const f = req.body?.filtro || {};
    const c = req.body?.cambios || {};
    const tipo = f.tipo_votante ?? null;
    if (tipo !== null && !TIPOS_VOTANTE.includes(tipo)) throw new ErrorCaptura("Tipo de votante inválido");
    const soloPrior = f.solo_prioritarias === true;
    const cambiaPrior = typeof c.prioritaria === "boolean";
    const cambiaAct = c.actividad_id != null;
    const cambiaMetaAnt = "meta_actividades" in c;   // pantalla anterior a la fase 6
    if (!cambiaPrior && !cambiaAct && !cambiaMetaAnt) throw new ErrorCaptura("Indica qué cambiar: prioridad o meta");
    const metaAnt = cambiaMetaAnt ? metaOpcional(c.meta_actividades, "La meta de actividades", 100_000) : null;
    const { ambito_id: ambito, campana_id: camp } = req.contexto;
    const n = await enCampana(camp, async (db) => {
      const pares = cambiaAct ? await metasDeCuerpo(db, { [c.actividad_id]: c.meta ?? null }) : [];
      const obj = await db.query(
        `WITH lect AS (SELECT ${SCHEMA}.lectura_electoral_campana($1) AS l)
         SELECT s.id AS seccion_id
           FROM ${SCHEMA}.secciones_de_ambito($1) sa
           JOIN geo.secciones_vigentes s ON s.id = sa.seccion_id
           LEFT JOIN ${SCHEMA}.campana_meta_seccion m ON m.campana_id = $2 AND m.seccion_id = s.id
          WHERE ($3::text IS NULL OR ((SELECT l FROM lect) -> (s.seccion::text) ->> 'clasificacion') = $3)
            AND (NOT $4 OR coalesce(m.prioritaria, false))`,
        [ambito, camp, tipo, soloPrior]);
      const ids = obj.rows.map((x) => x.seccion_id);
      if (cambiaPrior || cambiaMetaAnt) {
        await db.query(
          `INSERT INTO ${SCHEMA}.campana_meta_seccion (campana_id, ambito_id, seccion_id, meta_actividades, prioritaria, es_semilla)
           SELECT $1, $2, x, $4, $5, false FROM unnest($3::int[]) x
           ON CONFLICT (campana_id, seccion_id) DO UPDATE
             SET meta_actividades = CASE WHEN $6 THEN EXCLUDED.meta_actividades ELSE ${SCHEMA}.campana_meta_seccion.meta_actividades END,
                 prioritaria = CASE WHEN $7 THEN EXCLUDED.prioritaria ELSE ${SCHEMA}.campana_meta_seccion.prioritaria END,
                 es_semilla = false`,
          [camp, ambito, ids, metaAnt, cambiaPrior ? c.prioritaria : false, cambiaMetaAnt, cambiaPrior]);
        await db.query(
          `DELETE FROM ${SCHEMA}.campana_meta_seccion
            WHERE campana_id = $1 AND seccion_id = ANY($2::int[]) AND meta_actividades IS NULL AND NOT prioritaria`, [camp, ids]);
      }
      if (pares.length) {
        const [act, meta] = pares[0];
        if (meta === null) {
          await db.query(`DELETE FROM ${SCHEMA}.campana_meta_tipo_seccion WHERE campana_id = $1 AND actividad_id = $2 AND seccion_id = ANY($3::int[])`,
            [camp, act, ids]);
        } else {
          await db.query(
            `INSERT INTO ${SCHEMA}.campana_meta_tipo_seccion (campana_id, seccion_id, actividad_id, meta, es_prueba)
             SELECT $1, x, $2, $3, false FROM unnest($4::int[]) x
             ON CONFLICT (campana_id, seccion_id, actividad_id) DO UPDATE SET meta = EXCLUDED.meta, es_prueba = false`,
            [camp, act, meta, ids]);
        }
      }
      return ids.length;
    });
    res.json({ ok: true, secciones: n });
  } catch (e) { responder(res, e, "bloque"); }
});

// ─────────────────────────────────────────────── movilización
// Cambiar de modo y/o capturar la meta global. Al pasar a 'global' sin meta, se toma la suma
// actual de las secciones para no perder nada. En 'por_seccion' el total se recalcula.
router.put(`${BASE}/movilizacion`, ...edicion, async (req, res) => {
  try {
    const modo = req.body?.modo;
    if (!["global", "por_seccion"].includes(modo)) throw new ErrorCaptura("Elige el modo: meta global o meta por sección");
    const global = metaOpcional(req.body?.meta_global, "La meta global", 10_000_000);
    const camp = req.contexto.campana_id;
    const total = await enCampana(camp, async (db) => {
      await db.query(`UPDATE ${SCHEMA}.campana SET movilizacion_modo = $2 WHERE id = $1`, [camp, modo]);
      if (modo === "global") {
        const valor = global ?? (await db.query(
          `SELECT coalesce(sum(meta), 0)::int AS s FROM ${SCHEMA}.movilizacion_meta WHERE campana_id = $1 AND nivel = 'seccion'`, [camp])).rows[0].s;
        await db.query(
          `INSERT INTO ${SCHEMA}.movilizacion_meta (campana_id, nivel, seccion_id, casilla_clave, meta, actualizado_en)
           VALUES ($1, 'ambito', NULL, NULL, $2, now())
           ON CONFLICT (campana_id, nivel, COALESCE(seccion_id, '-1'::integer), COALESCE(casilla_clave, ''::text))
           DO UPDATE SET meta = EXCLUDED.meta, actualizado_en = now()`, [camp, valor]);
      }
      return (await db.query(`SELECT ${SCHEMA}.movilizacion_sincronizar_total($1) AS t`, [camp])).rows[0].t;
    });
    res.json({ ok: true, meta_global: total });
  } catch (e) { responder(res, e, "movilizacion"); }
});

router.post(`${BASE}/movilizacion/repartir-secciones`, ...edicion, async (req, res) => {
  try {
    const camp = req.contexto.campana_id;
    const n = await enCampana(camp, async (db) => {
      const m = (await db.query(`SELECT movilizacion_modo FROM ${SCHEMA}.campana WHERE id = $1`, [camp])).rows[0];
      if (m?.movilizacion_modo !== "global") throw new ErrorCaptura("El reparto solo se usa con el modo «Meta global»");
      return (await db.query(`SELECT ${SCHEMA}.movilizacion_repartir_secciones($1) AS n`, [camp])).rows[0].n;
    });
    res.json({ ok: true, secciones: n });
  } catch (e) { responder(res, e, "repartir secciones"); }
});

router.put(`${BASE}/movilizacion/secciones/:seccion_id`, ...edicion, async (req, res) => {
  try {
    const sec = Number.parseInt(req.params.seccion_id, 10);
    const meta = metaOpcional(req.body?.meta, "La meta de la sección");
    const { ambito_id: ambito, campana_id: camp } = req.contexto;
    const total = await enCampana(camp, async (db) => {
      await seccionDelAmbito(db, ambito, sec);
      if (meta === null) {
        await db.query(`DELETE FROM ${SCHEMA}.movilizacion_meta WHERE campana_id = $1 AND nivel = 'seccion' AND seccion_id = $2`, [camp, sec]);
      } else {
        await db.query(
          `INSERT INTO ${SCHEMA}.movilizacion_meta (campana_id, nivel, seccion_id, casilla_clave, meta, actualizado_en)
           VALUES ($1, 'seccion', $2, NULL, $3, now())
           ON CONFLICT (campana_id, nivel, COALESCE(seccion_id, '-1'::integer), COALESCE(casilla_clave, ''::text))
           DO UPDATE SET meta = EXCLUDED.meta, actualizado_en = now()`, [camp, sec, meta]);
      }
      return (await db.query(`SELECT ${SCHEMA}.movilizacion_sincronizar_total($1) AS t`, [camp])).rows[0].t;
    });
    res.json({ ok: true, meta_global: total });
  } catch (e) { responder(res, e, "meta seccion"); }
});

router.post(`${BASE}/movilizacion/repartir-casillas`, ...edicion, async (req, res) => {
  try {
    const sec = req.body?.seccion_id == null ? null : Number.parseInt(req.body.seccion_id, 10);
    const { ambito_id: ambito, campana_id: camp } = req.contexto;
    const n = await enCampana(camp, async (db) => {
      if (sec !== null) await seccionDelAmbito(db, ambito, sec);
      return (await db.query(`SELECT ${SCHEMA}.movilizacion_repartir_casillas($1, $2) AS n`, [camp, sec])).rows[0].n;
    });
    res.json({ ok: true, casillas: n });
  } catch (e) { responder(res, e, "repartir casillas"); }
});

router.get(`${BASE}/movilizacion/casillas/:seccion_id`, ...lectura, async (req, res) => {
  try {
    const sec = Number.parseInt(req.params.seccion_id, 10);
    const { ambito_id: ambito, campana_id: camp } = req.contexto;
    await seccionDelAmbito(pool, ambito, sec);
    const r = await pool.query(
      `WITH proc AS (SELECT max(c.proceso) AS p FROM geo.casilla_ubicacion c JOIN ${SCHEMA}.ambito a ON a.id = $1 WHERE c.entidad = a.entidad_cve)
       SELECT c.casilla_clave, c.casilla_tipo, c.lista_nominal, c.domicilio, m.meta
         FROM geo.secciones_vigentes s
         JOIN geo.casilla_ubicacion c ON c.entidad = s.entidad AND c.seccion = s.seccion AND c.proceso = (SELECT p FROM proc)
         LEFT JOIN ${SCHEMA}.movilizacion_meta m ON m.campana_id = $2 AND m.nivel = 'casilla' AND m.seccion_id = s.id AND m.casilla_clave = c.casilla_clave
        WHERE s.id = $3 ORDER BY c.casilla_clave`, [ambito, camp, sec]);
    res.json({ ok: true, casillas: r.rows });
  } catch (e) { responder(res, e, "casillas"); }
});

router.put(`${BASE}/movilizacion/casillas`, ...edicion, async (req, res) => {
  try {
    const sec = Number.parseInt(req.body?.seccion_id, 10);
    const clave = texto(req.body?.casilla_clave, 40);
    const meta = metaOpcional(req.body?.meta, "La meta de la casilla", 100_000);
    const { ambito_id: ambito, campana_id: camp } = req.contexto;
    await seccionDelAmbito(pool, ambito, sec);
    const existe = await pool.query(
      `SELECT 1 FROM geo.secciones_vigentes s JOIN geo.casilla_ubicacion c ON c.entidad = s.entidad AND c.seccion = s.seccion
        WHERE s.id = $1 AND c.casilla_clave = $2 LIMIT 1`, [sec, clave]);
    if (!existe.rows.length) throw new ErrorCaptura("Esa casilla no es de la sección");
    if (meta === null) {
      await pool.query(`DELETE FROM ${SCHEMA}.movilizacion_meta WHERE campana_id = $1 AND nivel = 'casilla' AND seccion_id = $2 AND casilla_clave = $3`, [camp, sec, clave]);
    } else {
      await pool.query(
        `INSERT INTO ${SCHEMA}.movilizacion_meta (campana_id, nivel, seccion_id, casilla_clave, meta, actualizado_en)
         VALUES ($1, 'casilla', $2, $3, $4, now())
         ON CONFLICT (campana_id, nivel, COALESCE(seccion_id, '-1'::integer), COALESCE(casilla_clave, ''::text))
         DO UPDATE SET meta = EXCLUDED.meta, actualizado_en = now()`, [camp, sec, clave, meta]);
    }
    res.json({ ok: true });
  } catch (e) { responder(res, e, "meta casilla"); }
});

// ─────────────────────────────────────────────── meta de votos (fase 6c)
// Votantes esperados por sección (lista nominal × participación de la última elección del tipo),
// voto duro INDICATIVO (piso histórico del bloque del partido de la campaña), meta de votos
// (porcentaje o total, repartida por votantes esperados y ajustable por sección), lo que debe
// aportar la movilización y si su meta alcanza. La ven todos; la edita solo el admin.
router.get(`${BASE}/meta-votos`, ...lectura, async (req, res) => {
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.meta_votos($1) AS m`, [req.contexto.campana_id]);
    res.json({ ok: true, ...r.rows[0].m, puede_editar: req.contexto.permisos?.[PERMISO_MODULOS] === true });
  } catch (e) { responder(res, e, "meta de votos"); }
});

router.put(`${BASE}/meta-votos`, ...soloAdmin, async (req, res) => {
  const b = req.body || {};
  try {
    const camp = req.contexto.campana_id;
    if (b.modo === null) {
      await consultaCampana(req, `DELETE FROM ${SCHEMA}.campana_meta_votos WHERE campana_id = $1`, [camp]);
      return res.json({ ok: true });
    }
    if (!["porcentaje", "total"].includes(b.modo)) throw new ErrorCaptura("Elige porcentaje o número de votos");
    let pct = null, total = null;
    if (b.modo === "porcentaje") {
      pct = Number(b.porcentaje);
      if (!Number.isFinite(pct) || pct <= 0 || pct > 100) throw new ErrorCaptura("El porcentaje debe ser mayor que 0 y hasta 100");
      pct = Math.round(pct * 100) / 100;
    } else {
      total = Number(b.total);
      if (!Number.isInteger(total) || total <= 0 || total > 100_000_000) throw new ErrorCaptura("El número de votos debe ser un entero mayor que 0");
    }
    await consultaCampana(req,
      `INSERT INTO ${SCHEMA}.campana_meta_votos (campana_id, modo, porcentaje, total, actualizado_en)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (campana_id) DO UPDATE SET modo = EXCLUDED.modo, porcentaje = EXCLUDED.porcentaje,
         total = EXCLUDED.total, actualizado_en = now()`,
      [camp, b.modo, pct, total]);
    res.json({ ok: true });
  } catch (e) { responder(res, e, "meta de votos guardar"); }
});

// ─────────────────────────────────────────────── boleta del acta (fase 6 · 7c)
// Contendientes y opciones que trae el acta de casilla. Solo el admin la edita; se puede
// sugerir de la última elección del mismo cargo. No cambia si ya hay actas capturadas.
router.get(`${BASE}/boleta`, ...lectura, async (req, res) => {
  try {
    const camp = req.contexto.campana_id;
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.boleta_campana($1) AS b, ${SCHEMA}.defensa_simulacro($1) AS simulacro,
              (SELECT count(*)::int FROM ${SCHEMA}.jornada_acta WHERE campana_id = $1 AND NOT es_prueba) AS actas,
              (SELECT count(*)::int FROM ${SCHEMA}.jornada_acta WHERE campana_id = $1 AND es_prueba) AS actas_simulacro,
              (SELECT count(*)::int FROM ${SCHEMA}.jornada_incidencia WHERE campana_id = $1 AND es_prueba) AS incidencias_simulacro`, [camp]);
    const x = r.rows[0];
    res.json({ ok: true, contendientes: x.b, actas: x.actas, simulacro: x.simulacro,
      actas_simulacro: x.actas_simulacro, incidencias_simulacro: x.incidencias_simulacro,
      puede_editar: req.contexto.permisos?.[PERMISO_MODULOS] === true });
  } catch (e) { responder(res, e, "boleta"); }
});

router.get(`${BASE}/boleta/sugerida`, ...lectura, async (req, res) => {
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.boleta_sugerida($1) AS b`, [req.contexto.campana_id]);
    res.json({ ok: true, ...r.rows[0].b });
  } catch (e) { responder(res, e, "boleta sugerida"); }
});

// Simulacro de jornada (7d): mientras está activo, incidencias y actas se guardan como prueba
// y el tablero muestra solo el simulacro. Se borran con la limpieza de «Datos de prueba».
router.put(`${BASE}/simulacro`, ...soloAdmin, async (req, res) => {
  try {
    if (typeof req.body?.activo !== "boolean") throw new ErrorCaptura("Indica si el simulacro está activo");
    await consultaCampana(req, `UPDATE ${SCHEMA}.campana SET defensa_simulacro = $2 WHERE id = $1`,
      [req.contexto.campana_id, req.body.activo]);
    res.json({ ok: true, simulacro: req.body.activo });
  } catch (e) { responder(res, e, "simulacro"); }
});

router.put(`${BASE}/boleta`, ...soloAdmin, async (req, res) => {
  const lista = req.body?.contendientes;
  try {
    if (!Array.isArray(lista) || !lista.length) throw new ErrorCaptura("La boleta necesita al menos un contendiente");
    if (lista.length > 40) throw new ErrorCaptura("Demasiados contendientes (máximo 40)");
    const limpio = lista.map((c, i) => {
      const nombre = texto(c?.nombre, 80);
      if (!nombre) throw new ErrorCaptura(`El contendiente ${i + 1} no tiene nombre`);
      const color = typeof c?.color === "string" && /^#[0-9A-Fa-f]{6}$/.test(c.color) ? c.color : null;
      const opciones = (Array.isArray(c?.opciones) ? c.opciones : []).map((o) => texto(o, 40)).filter(Boolean);
      if (!opciones.length) throw new ErrorCaptura(`«${nombre}» no tiene opciones en la boleta`);
      return { nombre, color, es_propio: c?.es_propio === true, opciones };
    });
    if (limpio.filter((c) => c.es_propio).length > 1) throw new ErrorCaptura("Marca solo un contendiente como el propio");
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.boleta_guardar($1, $2::jsonb) AS b`,
      [req.contexto.campana_id, JSON.stringify(limpio)]);
    res.json({ ok: true, contendientes: r.rows[0].b });
  } catch (e) { responder(res, e, "boleta guardar"); }
});

router.put(`${BASE}/meta-votos/secciones/:seccion_id`, ...soloAdmin, async (req, res) => {
  const seccion = Number.parseInt(req.params.seccion_id, 10);
  try {
    if (!Number.isInteger(seccion)) throw new ErrorCaptura("Sección inválida");
    const meta = metaOpcional(req.body?.meta, "La meta de votos", 1_000_000);
    const { ambito_id: ambito, campana_id: camp } = req.contexto;
    await enCampana(camp, async (db) => {
      await seccionDelAmbito(db, ambito, seccion);
      if (meta === null) {
        await db.query(`DELETE FROM ${SCHEMA}.campana_meta_votos_seccion WHERE campana_id = $1 AND seccion_id = $2`, [camp, seccion]);
      } else {
        await db.query(
          `INSERT INTO ${SCHEMA}.campana_meta_votos_seccion (campana_id, seccion_id, meta) VALUES ($1, $2, $3)
           ON CONFLICT (campana_id, seccion_id) DO UPDATE SET meta = EXCLUDED.meta`, [camp, seccion, meta]);
      }
    });
    res.json({ ok: true });
  } catch (e) { responder(res, e, "meta de votos sección"); }
});

router.delete(`${BASE}/meta-votos/ajustes`, ...soloAdmin, async (req, res) => {
  try {
    const r = await consultaCampana(req, `DELETE FROM ${SCHEMA}.campana_meta_votos_seccion WHERE campana_id = $1`, [req.contexto.campana_id]);
    res.json({ ok: true, quitados: r.rowCount });
  } catch (e) { responder(res, e, "meta de votos ajustes"); }
});

// ─────────────────────────────────────────────── rutas
router.get(`${BASE}/rutas`, ...lectura, async (req, res) => {
  try {
    const camp = req.contexto.campana_id;
    const r = await pool.query(
      `SELECT jsonb_build_object('type', 'FeatureCollection', 'features', coalesce(jsonb_agg(jsonb_build_object(
                'type', 'Feature', 'geometry', ST_AsGeoJSON(r.geom, 6)::jsonb,
                'properties', jsonb_build_object('id', r.id, 'fecha_ruta', r.fecha_ruta, 'brigada', r.brigada,
                  'responsable', r.responsable, 'seccion', s.seccion, 'colonia', u.nombre, 'es_semilla', r.es_semilla,
                  'longitud_m', round(ST_Length(r.geom::geography)))) ORDER BY r.fecha_ruta DESC NULLS LAST, r.id DESC), '[]'::jsonb)) AS gj,
              (SELECT coalesce(jsonb_agg(DISTINCT x), '[]'::jsonb) FROM (
                 SELECT lider_brigada AS x FROM ${SCHEMA}.campana_actividad WHERE campana_id = $1 AND lider_brigada IS NOT NULL
                 UNION SELECT brigada FROM ${SCHEMA}.campana_ruta WHERE campana_id = $1 AND brigada IS NOT NULL) b) AS brigadas
         FROM ${SCHEMA}.campana_ruta r
         LEFT JOIN geo.secciones s ON s.id = r.seccion_id
         LEFT JOIN geo.unidad_territorial u ON u.id = r.colonia_id
        WHERE r.campana_id = $1`, [camp]);
    res.json({ ok: true, rutas: r.rows[0].gj, brigadas: r.rows[0].brigadas });
  } catch (e) { responder(res, e, "rutas"); }
});

function datosRuta(b) {
  const coords = Array.isArray(b.coords) ? b.coords : [];
  if (coords.length < 2) throw new ErrorCaptura("La ruta necesita al menos dos puntos");
  if (coords.length > 500) throw new ErrorCaptura("La ruta no puede tener más de 500 puntos");
  for (const p of coords) {
    const [x, y] = Array.isArray(p) ? p.map(Number) : [];
    if (!Number.isFinite(x) || !Number.isFinite(y) || x < -118.5 || x > -86 || y < 14 || y > 33) {
      throw new ErrorCaptura("Hay puntos de la ruta fuera de México");
    }
  }
  const fecha = texto(b.fecha_ruta, 10);
  if (fecha && !/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new ErrorCaptura("La fecha debe tener el formato AAAA-MM-DD");
  const brigada = texto(b.brigada);
  if (!brigada) throw new ErrorCaptura("Indica la brigada");
  return { geojson: JSON.stringify({ type: "LineString", coordinates: coords.map((p) => [Number(p[0]), Number(p[1])]) }),
           fecha, brigada, responsable: texto(b.responsable) };
}
// Sección y colonia de la ruta: las que más tramo recorren (dentro del ámbito).
const UBICAR = `
  , sec AS (SELECT s.id FROM geo.secciones_vigentes s JOIN ${SCHEMA}.secciones_de_ambito($AMB) sa ON sa.seccion_id = s.id, g
             WHERE ST_Intersects(s.geom, g.geom) ORDER BY ST_Length(ST_Intersection(s.geom, g.geom)) DESC LIMIT 1)
  , col AS (SELECT u.id FROM geo.unidad_territorial u, g WHERE ST_Intersects(u.geom, g.geom)
             ORDER BY ST_Length(ST_Intersection(u.geom, g.geom)) DESC LIMIT 1)`;

router.post(`${BASE}/rutas`, ...edicion, async (req, res) => {
  try {
    const d = datosRuta(req.body || {});
    const { ambito_id: ambito, campana_id: camp } = req.contexto;
    const r = await pool.query(
      `WITH g AS (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1), 4326) AS geom) ${UBICAR.replaceAll("$AMB", "$2")}
       INSERT INTO ${SCHEMA}.campana_ruta (campana_id, ambito_id, geom, fecha_ruta, seccion_id, colonia_id, brigada, responsable, es_semilla)
       SELECT $3, $2, g.geom, $4::date, (SELECT id FROM sec), (SELECT id FROM col), $5, $6, false FROM g
       WHERE EXISTS (SELECT 1 FROM sec)
       RETURNING id`,
      [d.geojson, ambito, camp, d.fecha, d.brigada, d.responsable]);
    if (!r.rows.length) throw new ErrorCaptura("La ruta no pasa por ninguna sección del ámbito de la campaña");
    res.json({ ok: true, id: r.rows[0].id });
  } catch (e) { responder(res, e, "crear ruta"); }
});

router.put(`${BASE}/rutas/:id`, ...edicion, async (req, res) => {
  try {
    const d = datosRuta(req.body || {});
    const { ambito_id: ambito, campana_id: camp } = req.contexto;
    const r = await pool.query(
      `WITH g AS (SELECT ST_SetSRID(ST_GeomFromGeoJSON($1), 4326) AS geom) ${UBICAR.replaceAll("$AMB", "$2")}
       UPDATE ${SCHEMA}.campana_ruta r SET geom = g.geom, fecha_ruta = $4::date, seccion_id = (SELECT id FROM sec),
              colonia_id = (SELECT id FROM col), brigada = $5, responsable = $6, es_semilla = false
         FROM g WHERE r.id = $7 AND r.campana_id = $3 AND EXISTS (SELECT 1 FROM sec)
       RETURNING r.id`,
      [d.geojson, ambito, camp, d.fecha, d.brigada, d.responsable, Number.parseInt(req.params.id, 10)]);
    if (!r.rows.length) throw new ErrorCaptura("La ruta no es de esta campaña o no pasa por su ámbito", 404);
    res.json({ ok: true });
  } catch (e) { responder(res, e, "editar ruta"); }
});

router.delete(`${BASE}/rutas/:id`, ...edicion, async (req, res) => {
  try {
    const r = await pool.query(`DELETE FROM ${SCHEMA}.campana_ruta WHERE id = $1 AND campana_id = $2 RETURNING id`,
      [Number.parseInt(req.params.id, 10), req.contexto.campana_id]);
    if (!r.rows.length) throw new ErrorCaptura("Esa ruta no es de esta campaña", 404);
    res.json({ ok: true });
  } catch (e) { responder(res, e, "borrar ruta"); }
});

export default router;
