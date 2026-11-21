// routes/territorio-planeacion.js — Planeación de Territorio (fase 5 · bloque 5d).
//
// La captura el admin de la campaña y los coordinadores (permiso 'editar'); el resto consulta.
//   Promoción:   metas por tipo de actividad, meta y prioridad por sección (también en bloque)
//   Movilización: dos modos —'global' (se captura el total y se reparte por lista nominal) o
//                'por_seccion' (se captura cada sección y el total es la suma)— y metas por casilla
//   Rutas:       plan de recorridos dibujado en el mapa (fecha, brigada, responsable)
//
//   GET  /api/territorio/planeacion
//   PUT  /api/territorio/planeacion/tipos/:actividad_id          { meta, meta_seccion }
//   PUT  /api/territorio/planeacion/secciones/:seccion_id        { meta_actividades, prioritaria }
//   POST /api/territorio/planeacion/secciones/bloque             { filtro:{tipo_votante, solo_prioritarias}, cambios:{prioritaria, meta_actividades} }
//   PUT  /api/territorio/planeacion/movilizacion                 { modo, meta_global }
//   POST /api/territorio/planeacion/movilizacion/repartir-secciones
//   PUT  /api/territorio/planeacion/movilizacion/secciones/:seccion_id   { meta }
//   POST /api/territorio/planeacion/movilizacion/repartir-casillas      { seccion_id? }
//   GET  /api/territorio/planeacion/movilizacion/casillas/:seccion_id
//   PUT  /api/territorio/planeacion/movilizacion/casillas         { seccion_id, casilla_clave, meta }
//   GET  /api/territorio/planeacion/rutas
//   POST /api/territorio/planeacion/rutas                         { coords:[[lng,lat],…], fecha_ruta, brigada, responsable }
//   PUT  /api/territorio/planeacion/rutas/:id                     (mismos campos)
//   DELETE /api/territorio/planeacion/rutas/:id
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso, PERMISO_TERRITORIO } from "../middleware/auth.js";
import { consultaCampana, enCampana } from "../lib/campana.js";

const router = Router();
const lectura = [requiereAuth, requierePermiso("consultar")];
const edicion = [requiereAuth, requierePermiso(PERMISO_TERRITORIO)];   // admin y coordinadores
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
router.put(`${BASE}/tipos/:actividad_id`, ...edicion, async (req, res) => {
  try {
    const act = Number.parseInt(req.params.actividad_id, 10);
    const meta = metaOpcional(req.body?.meta, "La meta total");
    const metaSec = metaOpcional(req.body?.meta_seccion, "La meta por sección", 100_000);
    const cat = await pool.query(`SELECT 1 FROM ${SCHEMA}.campana_actividad_cat WHERE id = $1 AND activo`, [act]);
    if (!cat.rows.length) throw new ErrorCaptura("Esa actividad no existe en el catálogo", 404);
    if (meta === null && metaSec === null) {
      await pool.query(`DELETE FROM ${SCHEMA}.campana_meta_tipo WHERE campana_id = $1 AND actividad_id = $2`, [req.contexto.campana_id, act]);
    } else {
      await pool.query(
        `INSERT INTO ${SCHEMA}.campana_meta_tipo (campana_id, actividad_id, meta, meta_seccion, es_semilla)
         VALUES ($1,$2,$3,$4,false)
         ON CONFLICT (campana_id, actividad_id) DO UPDATE SET meta = EXCLUDED.meta, meta_seccion = EXCLUDED.meta_seccion, es_semilla = false`,
        [req.contexto.campana_id, act, meta, metaSec]);
    }
    res.json({ ok: true });
  } catch (e) { responder(res, e, "tipo"); }
});

router.put(`${BASE}/secciones/:seccion_id`, ...edicion, async (req, res) => {
  try {
    const sec = Number.parseInt(req.params.seccion_id, 10);
    const meta = metaOpcional(req.body?.meta_actividades, "La meta de actividades", 100_000);
    const prior = req.body?.prioritaria === true;
    await seccionDelAmbito(pool, req.contexto.ambito_id, sec);
    if (meta === null && !prior) {
      await pool.query(`DELETE FROM ${SCHEMA}.campana_meta_seccion WHERE campana_id = $1 AND seccion_id = $2`, [req.contexto.campana_id, sec]);
    } else {
      await pool.query(
        `INSERT INTO ${SCHEMA}.campana_meta_seccion (campana_id, ambito_id, seccion_id, meta_actividades, prioritaria, es_semilla)
         VALUES ($1,$2,$3,$4,$5,false)
         ON CONFLICT (campana_id, seccion_id) DO UPDATE SET meta_actividades = EXCLUDED.meta_actividades,
           prioritaria = EXCLUDED.prioritaria, es_semilla = false`,
        [req.contexto.campana_id, req.contexto.ambito_id, sec, meta, prior]);
    }
    res.json({ ok: true });
  } catch (e) { responder(res, e, "seccion"); }
});

// En bloque: filtra por tipo de votante (lectura electoral de la campaña) y/o solo prioritarias,
// y cambia prioridad y/o meta. Lo que no se manda en `cambios` se conserva.
router.post(`${BASE}/secciones/bloque`, ...edicion, async (req, res) => {
  try {
    const f = req.body?.filtro || {};
    const c = req.body?.cambios || {};
    const tipo = f.tipo_votante ?? null;
    if (tipo !== null && !TIPOS_VOTANTE.includes(tipo)) throw new ErrorCaptura("Tipo de votante inválido");
    const soloPrior = f.solo_prioritarias === true;
    const cambiaPrior = typeof c.prioritaria === "boolean";
    const cambiaMeta = "meta_actividades" in c;
    const meta = cambiaMeta ? metaOpcional(c.meta_actividades, "La meta de actividades", 100_000) : null;
    if (!cambiaPrior && !cambiaMeta) throw new ErrorCaptura("Indica qué cambiar: prioridad o meta");
    const { ambito_id: ambito, campana_id: camp } = req.contexto;
    const r = await consultaCampana(req,
      `WITH lect AS (SELECT ${SCHEMA}.lectura_electoral_campana($1) AS l),
       objetivo AS (
         SELECT s.id AS seccion_id, m.meta_actividades, coalesce(m.prioritaria, false) AS prioritaria
           FROM ${SCHEMA}.secciones_de_ambito($1) sa
           JOIN geo.secciones_vigentes s ON s.id = sa.seccion_id
           LEFT JOIN ${SCHEMA}.campana_meta_seccion m ON m.campana_id = $2 AND m.seccion_id = s.id
          WHERE ($3::text IS NULL OR ((SELECT l FROM lect) -> (s.seccion::text) ->> 'clasificacion') = $3)
            AND (NOT $4 OR coalesce(m.prioritaria, false)))
       INSERT INTO ${SCHEMA}.campana_meta_seccion (campana_id, ambito_id, seccion_id, meta_actividades, prioritaria, es_semilla)
       SELECT $2, $1, seccion_id,
              CASE WHEN $5 THEN $6::int ELSE meta_actividades END,
              CASE WHEN $7 THEN $8::boolean ELSE prioritaria END, false
         FROM objetivo
       ON CONFLICT (campana_id, seccion_id) DO UPDATE SET meta_actividades = EXCLUDED.meta_actividades,
         prioritaria = EXCLUDED.prioritaria, es_semilla = false
       RETURNING seccion_id`,
      [ambito, camp, tipo, soloPrior, cambiaMeta, meta, cambiaPrior, cambiaPrior ? c.prioritaria : false]);
    res.json({ ok: true, secciones: r.rowCount });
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
