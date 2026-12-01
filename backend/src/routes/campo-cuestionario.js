// routes/campo-cuestionario.js — Cuestionario de Inteligencia de campo (fase 8 · bloque 8c).
// Uno por campaña. Lo configuran el superusuario, el administrador y los coordinadores (permiso
// 'editar'); el resto lo consulta. Se edita en BORRADOR y se PUBLICA como versión nueva; la app de
// campo descarga la versión publicada (8d).
//
//   GET  /api/territorio/campo/cuestionario            borrador, publicado, catálogos y plantilla
//   PUT  /api/territorio/campo/cuestionario            { definicion }  guarda el borrador
//   POST /api/territorio/campo/cuestionario/publicar   publica el borrador como versión nueva
//   POST /api/territorio/campo/cuestionario/descartar  regresa el borrador a lo publicado
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso, PERMISO_TERRITORIO } from "../middleware/auth.js";
import { validarDefinicion, igual, ErrorCuestionario, TIPOS } from "../lib/cuestionario.js";

const router = Router();
const RUTA = "/territorio/campo/cuestionario";
const lectura = [requiereAuth, requierePermiso("consultar")];
const edicion = [requiereAuth, requierePermiso(PERMISO_TERRITORIO)]; // superusuario, administrador, coordinador

function responder(res, e, etiqueta) {
  if (e instanceof ErrorCuestionario) return res.status(422).json({ ok: false, error: e.message });
  console.error(`✗ cuestionario ${etiqueta}:`, e.message);
  return res.status(500).json({ ok: false, error: "No se pudo completar la operación" });
}

const plantilla = async (db) => (await db.query(
  `SELECT clave, orden, tipo, texto, columna_visita, opciones FROM ${SCHEMA}.campo_pregunta_base ORDER BY orden`)).rows;
const publicadas = async (db, camp) => (await db.query(
  `SELECT definicion FROM ${SCHEMA}.campo_cuestionario_version WHERE campana_id = $1 ORDER BY version`, [camp])).rows.map((r) => r.definicion);

async function estado(db, camp) {
  const [cu, pub, base] = await Promise.all([
    db.query(`SELECT borrador, actualizado_en, umbral_minimo,
                     (SELECT coalesce(nullif(btrim(u.nombre), ''), u.usuario) FROM ${SCHEMA}.usuarios u WHERE u.id = c.actualizado_por) AS actualizado_por
                FROM ${SCHEMA}.campo_cuestionario c WHERE campana_id = $1`, [camp]),
    db.query(`SELECT ${SCHEMA}.campo_cuestionario_publicado($1) AS p`, [camp]),
    plantilla(db),
  ]);
  const publicado = pub.rows[0].p;
  const borrador = cu.rows[0]?.borrador || publicado.definicion;
  // Se comparan normalizadas (mismo orden de campos), para no marcar cambios que no lo son.
  const norm = (d) => { try { return validarDefinicion(d, base, []); } catch { return d; } };
  const { umbral_minimo, ...actualizado } = cu.rows[0] || {};
  return { borrador, publicado, base, umbral: umbral_minimo ?? 10, actualizado: cu.rows[0] ? actualizado : null, hay_cambios: !igual(norm(borrador), norm(publicado.definicion)) };
}

router.get(RUTA, ...lectura, async (req, res) => {
  const camp = req.contexto.campana_id;
  try {
    const [e, cand, temas, ver] = await Promise.all([
      estado(pool, camp),
      pool.query(`SELECT id, nombre, partido, color, es_postulante FROM ${SCHEMA}.candidato
                   WHERE campana_id = $1 AND activo ORDER BY es_postulante DESC, es_candidato DESC, orden NULLS LAST, nombre`, [camp]),
      pool.query(`SELECT id, clave, nombre, color FROM ${SCHEMA}.tema_debate WHERE campana_id = $1 AND activo ORDER BY orden NULLS LAST, nombre`, [camp]),
      pool.query(`SELECT version, publicado_en,
                         (SELECT coalesce(nullif(btrim(u.nombre), ''), u.usuario) FROM ${SCHEMA}.usuarios u WHERE u.id = v.publicado_por) AS publicado_por
                    FROM ${SCHEMA}.campo_cuestionario_version v WHERE campana_id = $1 ORDER BY version DESC LIMIT 20`, [camp]),
    ]);
    const propio = cand.rows.find((c) => c.es_postulante);
    res.json({
      ok: true, ...e, versiones: ver.rows, tipos: TIPOS,
      candidato_propio: propio?.nombre || null,
      catalogos: { candidatos: cand.rows, temas: temas.rows },
      puede_editar: req.contexto.permisos?.[PERMISO_TERRITORIO] === true,
    });
  } catch (e) { responder(res, e, "lectura"); }
});

router.put(RUTA, ...edicion, async (req, res) => {
  const camp = req.contexto.campana_id;
  try {
    const def = validarDefinicion(req.body?.definicion, await plantilla(pool), await publicadas(pool, camp));
    await pool.query(
      `INSERT INTO ${SCHEMA}.campo_cuestionario (campana_id, borrador, actualizado_en, actualizado_por)
       VALUES ($1, $2, now(), $3)
       ON CONFLICT (campana_id) DO UPDATE SET borrador = EXCLUDED.borrador, actualizado_en = now(), actualizado_por = EXCLUDED.actualizado_por`,
      [camp, JSON.stringify(def), req.usuario.id]);
    res.json({ ok: true, ...(await estado(pool, camp)) });
  } catch (e) { responder(res, e, "guardar"); }
});

router.post(`${RUTA}/publicar`, ...edicion, async (req, res) => {
  const camp = req.contexto.campana_id;
  const db = await pool.connect();
  try {
    await db.query("BEGIN");
    await db.query(`SELECT pg_advisory_xact_lock(hashtext('campo_cuestionario'), $1)`, [camp]);
    const e = await estado(db, camp);
    if (!e.hay_cambios) { await db.query("ROLLBACK"); return res.status(409).json({ ok: false, error: "No hay cambios por publicar" }); }
    // Se vuelve a validar contra la plantilla y lo ya publicado (por si cambió algo).
    const def = validarDefinicion(e.borrador, await plantilla(db), await publicadas(db, camp));
    const version = (e.publicado.version || 0) + 1;
    await db.query(
      `INSERT INTO ${SCHEMA}.campo_cuestionario_version (campana_id, version, definicion, publicado_por) VALUES ($1, $2, $3, $4)`,
      [camp, version, JSON.stringify(def), req.usuario.id]);
    await db.query(
      `INSERT INTO ${SCHEMA}.campo_cuestionario (campana_id, borrador, version_publicada, actualizado_en, actualizado_por)
       VALUES ($1, $2, $3, now(), $4)
       ON CONFLICT (campana_id) DO UPDATE SET borrador = EXCLUDED.borrador, version_publicada = EXCLUDED.version_publicada`,
      [camp, JSON.stringify(def), version, req.usuario.id]);
    await db.query("COMMIT");
    res.json({ ok: true, version, ...(await estado(pool, camp)) });
  } catch (e) {
    await db.query("ROLLBACK").catch(() => {});
    responder(res, e, "publicar");
  } finally { db.release(); }
});

router.post(`${RUTA}/descartar`, ...edicion, async (req, res) => {
  const camp = req.contexto.campana_id;
  try {
    await pool.query(
      `UPDATE ${SCHEMA}.campo_cuestionario
          SET borrador = (${SCHEMA}.campo_cuestionario_publicado($1) -> 'definicion'), actualizado_en = now(), actualizado_por = $2
        WHERE campana_id = $1`, [camp, req.usuario.id]);
    res.json({ ok: true, ...(await estado(pool, camp)) });
  } catch (e) { responder(res, e, "descartar"); }
});

export default router;
