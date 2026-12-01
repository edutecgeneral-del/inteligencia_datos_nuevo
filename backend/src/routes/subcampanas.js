// routes/subcampanas.js — Subcampañas del Tracker (bloque S1).
//
// Una subcampaña es un tema que se sigue dentro de la campaña (Alcalde, Seguridad, Servicios…), sobre la
// conversación de Onclusive. Una mención entra si cumple CUALQUIERA de sus criterios:
//   · etiquetas de Onclusive (todas las redes, X incluida),
//   · palabras en el texto (nuestro lado; X no trae texto: ahí las aplica Onclusive en su servidor),
// y no tiene ninguna palabra excluida (donde hay texto). Todo amarrado a la campaña por su id.
//
//   GET    /api/campana-config/subcampanas            lista, conteos y etiquetas disponibles
//   POST   /api/campana-config/subcampanas            alta
//   PUT    /api/campana-config/subcampanas/:id        cambios (recalcula la asignación al momento)
//   DELETE /api/campana-config/subcampanas/:id        baja
//   POST   /api/campana-config/subcampanas/probar     ¿este texto entraría con estas palabras?
//   GET    /api/digital/tracker?desde&hasta&cadencia   el corte: universo, redes, días y una ficha por subcampaña
//   GET    /api/digital/tracker/publicaciones?desde&hasta&subcampana&plataforma&limite&offset   anexo
//
// Leer pide 'consultar'; cambiar, 'configurar'.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { consultaCampana } from "../lib/campana.js";

const router = Router();
const lectura = [requiereAuth, requierePermiso("consultar")];
const config = [requiereAuth, requierePermiso("configurar")];

class ErrorSub extends Error {
  constructor(m, status = 422) { super(m); this.status = status; }
}
function fallar(res, e, etiqueta) {
  if (e instanceof ErrorSub) return res.status(e.status).json({ ok: false, error: e.message });
  if (e.code === "23505") return res.status(422).json({ ok: false, error: "Ya hay una subcampaña con ese nombre" });
  console.error(`✗ subcampañas ${etiqueta}:`, e.message);
  return res.status(500).json({ ok: false, error: "No se pudo completar la operación" });
}
const txt = (v, max = 200) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
};
const lista = (v, max = 100) => {
  const crudos = Array.isArray(v) ? v : String(v || "").split(/\n/);
  const l = [...new Set(crudos.map((t) => txt(t, 80)).filter(Boolean))];
  if (l.length > max) throw new ErrorSub(`Máximo ${max} términos por lista`);
  return l;
};
const COLOR = /^#[0-9A-Fa-f]{6}$/;

function datos(b) {
  const nombre = txt(b.nombre, 60);
  if (!nombre) throw new ErrorSub("Escribe el nombre de la subcampaña");
  const color = txt(b.color, 7);
  if (color && !COLOR.test(color)) throw new ErrorSub("Color inválido");
  const orden = b.orden === undefined || b.orden === null || b.orden === "" ? 0 : Number(b.orden);
  if (!Number.isInteger(orden) || orden < 0 || orden > 999) throw new ErrorSub("Orden inválido");
  return {
    nombre, descripcion: txt(b.descripcion, 400), color, orden,
    palabras: lista(b.palabras), excluir: lista(b.excluir), etiquetas: lista(b.etiquetas, 200),
    activo: b.activo !== false,
  };
}

async function subDe(id, camp) {
  const r = await pool.query(`SELECT * FROM ${SCHEMA}.subcampana WHERE id = $1 AND campana_id = $2`, [Number(id), camp]);
  if (!r.rows[0]) throw new ErrorSub("Esa subcampaña no es de esta campaña", 404);
  return r.rows[0];
}

router.get("/campana-config/subcampanas", ...lectura, async (req, res) => {
  try {
    const camp = req.contexto.campana_id;
    const [subs, etq, x] = await Promise.all([
      pool.query(
        `SELECT s.id, s.nombre, s.descripcion, s.palabras, s.excluir, s.etiquetas, s.color, s.orden, s.activo,
                s.x_revisar, s.x_mensaje, s.actualizado_en, s.actualizado_por,
                coalesce(m.total, 0)::int AS menciones, coalesce(m.por_etiqueta, 0)::int AS por_etiqueta,
                coalesce(m.por_palabra, 0)::int AS por_palabra, coalesce(m.por_onclusive, 0)::int AS por_onclusive
           FROM ${SCHEMA}.subcampana s
           LEFT JOIN (SELECT subcampana_id, count(*) total,
                             count(*) FILTER (WHERE via = 'etiqueta') por_etiqueta,
                             count(*) FILTER (WHERE via = 'palabra') por_palabra,
                             count(*) FILTER (WHERE via = 'onclusive') por_onclusive
                        FROM ${SCHEMA}.subcampana_mencion GROUP BY 1) m ON m.subcampana_id = s.id
          WHERE s.campana_id = $1 ORDER BY s.orden, s.id`, [camp]),
      // Etiquetas que trae Onclusive en la conversación de esta campaña (para elegirlas de una lista)
      pool.query(
        `SELECT e AS etiqueta, count(*)::int AS menciones
           FROM ${SCHEMA}.conversacion c, unnest(c.etiquetas) e
          WHERE c.campana_id = $1 GROUP BY 1 ORDER BY 2 DESC, 1 LIMIT 300`, [camp]),
      pool.query(
        `SELECT count(*)::int AS total, count(*) FILTER (WHERE sin_texto)::int AS x_sin_texto
           FROM ${SCHEMA}.conversacion WHERE campana_id = $1`, [camp]),
    ]);
    res.json({
      ok: true, subcampanas: subs.rows, etiquetas: etq.rows, conversacion: x.rows[0],
      puede_configurar: req.contexto.permisos?.configurar === true,
    });
  } catch (e) { fallar(res, e, "listar"); }
});

router.post("/campana-config/subcampanas", ...config, async (req, res) => {
  try {
    const camp = req.contexto.campana_id;
    const d = datos(req.body || {});
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.subcampana (campana_id, nombre, descripcion, palabras, excluir, etiquetas, color, orden, activo,
                                         x_revisar, actualizado_por)
       VALUES ($1,$2,$3,$4,$5,$6,$7,
               coalesce(nullif($8, 0), (SELECT coalesce(max(orden), 0) + 1 FROM ${SCHEMA}.subcampana WHERE campana_id = $1)),
               $9, true, $10)
       RETURNING id`,
      [camp, d.nombre, d.descripcion, d.palabras, d.excluir, d.etiquetas, d.color, d.orden, d.activo, req.usuario.usuario]);
    const id = r.rows[0].id;
    const a = await pool.query(`SELECT ${SCHEMA}.subcampana_asignar($1, $2) AS n`, [camp, id]);
    res.json({ ok: true, id, asignadas: a.rows[0].n });
  } catch (e) { fallar(res, e, "alta"); }
});

router.put("/campana-config/subcampanas/:id", ...config, async (req, res) => {
  try {
    const camp = req.contexto.campana_id;
    const previa = await subDe(req.params.id, camp);
    const d = datos(req.body || {});
    const igual = (a, b) => JSON.stringify(a || []) === JSON.stringify(b || []);
    // Si cambian palabras o exclusiones, hay que volver a preguntarle a Onclusive por X (todo el histórico).
    const revisarX = !igual(previa.palabras, d.palabras) || !igual(previa.excluir, d.excluir) || (!previa.activo && d.activo);
    await pool.query(
      `UPDATE ${SCHEMA}.subcampana SET nombre = $3, descripcion = $4, palabras = $5, excluir = $6, etiquetas = $7,
              color = $8, orden = $9, activo = $10, x_revisar = x_revisar OR $11,
              x_mensaje = CASE WHEN $11 THEN 'Pendiente: la siguiente corrida de Onclusive revisa X con las palabras nuevas' ELSE x_mensaje END,
              actualizado_en = now(), actualizado_por = $12
        WHERE id = $1 AND campana_id = $2`,
      [previa.id, camp, d.nombre, d.descripcion, d.palabras, d.excluir, d.etiquetas, d.color, d.orden, d.activo,
       revisarX, req.usuario.usuario]);
    let asignadas = 0;
    if (d.activo) {
      const a = await pool.query(`SELECT ${SCHEMA}.subcampana_asignar($1, $2) AS n`, [camp, previa.id]);
      asignadas = a.rows[0].n;
    } else {
      await pool.query(`DELETE FROM ${SCHEMA}.subcampana_mencion WHERE subcampana_id = $1`, [previa.id]);
    }
    res.json({ ok: true, asignadas, x_pendiente: revisarX && d.palabras.length > 0 });
  } catch (e) { fallar(res, e, "guardar"); }
});

router.delete("/campana-config/subcampanas/:id", ...config, async (req, res) => {
  try {
    const camp = req.contexto.campana_id;
    const s = await subDe(req.params.id, camp);
    await pool.query(`DELETE FROM ${SCHEMA}.subcampana WHERE id = $1 AND campana_id = $2`, [s.id, camp]);
    res.json({ ok: true });
  } catch (e) { fallar(res, e, "baja"); }
});

router.post("/campana-config/subcampanas/probar", ...lectura, async (req, res) => {
  try {
    const texto = txt(req.body?.texto, 5000);
    if (!texto) throw new ErrorSub("Escribe o pega un texto para probar");
    const palabras = lista(req.body?.palabras), excluir = lista(req.body?.excluir);
    const r = await pool.query(
      `SELECT ${SCHEMA}.subcampana_tiene(t, $2) AS tiene, ${SCHEMA}.subcampana_tiene(t, $3) AS excluida
         FROM (SELECT ${SCHEMA}.subcampana_txt($1) AS t) x`, [texto, palabras, excluir]);
    const { tiene, excluida } = r.rows[0];
    res.json({
      ok: true, entra: tiene && !excluida,
      motivo: excluida ? "tiene una palabra excluida" : tiene ? null : "no aparece ninguna de las palabras",
    });
  } catch (e) { fallar(res, e, "probar"); }
});

// ─────────────────────────────────────────── Tracker (lectura)
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const fecha = (v) => (v && FECHA.test(String(v)) ? String(v) : null);
// En la cadencia mensual la referencia es el mes calendario anterior; en las demás, el periodo anterior
// de la misma duración (lo calcula la base).
export function referenciaDesde(cadencia, desde) {
  if (cadencia !== "mes" || !desde) return null;
  const [y, m] = desde.split("-").map(Number);
  return m === 1 ? `${y - 1}-12-01` : `${y}-${String(m - 1).padStart(2, "0")}-01`;
}

router.get("/digital/tracker", ...lectura, async (req, res) => {
  try {
    const desde = fecha(req.query.desde), hasta = fecha(req.query.hasta);
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.tracker_subcampanas($1, $2::date, $3::date, $4::date) AS d`,
      [req.contexto.ambito_id, desde, hasta, referenciaDesde(req.query.cadencia, desde)]);
    res.json({ ok: true, ...r.rows[0].d, puede_configurar: req.contexto.permisos?.configurar === true });
  } catch (e) { fallar(res, e, "tracker"); }
});

router.get("/digital/tracker/publicaciones", ...lectura, async (req, res) => {
  try {
    const desde = fecha(req.query.desde), hasta = fecha(req.query.hasta);
    if (!desde || !hasta) throw new ErrorSub("Faltan las fechas del corte");
    const sub = Number.parseInt(req.query.subcampana, 10);
    const lim = Number.parseInt(req.query.limite, 10), off = Number.parseInt(req.query.offset, 10);
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.tracker_publicaciones($1, $2::date, $3::date, $4, $5, $6, $7) AS d`,
      [req.contexto.ambito_id, desde, hasta, Number.isInteger(sub) ? sub : null, txt(req.query.plataforma, 40),
       Number.isInteger(lim) ? lim : 50, Number.isInteger(off) ? off : 0]);
    res.json({ ok: true, ...r.rows[0].d });
  } catch (e) { fallar(res, e, "tracker publicaciones"); }
});

export default router;
