// routes/agenda.js
// MÓDULO 7 — AGENDA DEL CANDIDATO (séptimo eje del Tablero).
// Centro de mando operativo: calendario maestro, monitor de cumplimiento INE (72h),
// y panel de alertas. Coordina equipos y blinda legalmente cada evento.
//
// Fase 5 · bloque 5e-1: captura completa desde la pantalla, con validación. Captura el admin de
// la campaña (PERMISO_MODULOS; fase 5f: los coordinadores solo editan Territorio). Los tipos de evento y las áreas de equipo
// salen de los catálogos de la campaña (routes/campana-catalogos.js); el acuse del INE y otros
// documentos se suben como archivos privados (routes/archivos.js).
//
// Endpoints:
//   GET    /api/agenda/monitor?desde=&hasta=   → eventos del rango + estatus INE + alertas
//   POST   /api/agenda/evento                  → crear (sin id) o editar (con id)
//   DELETE /api/agenda/evento/:id              → borrar (con equipos, tareas y archivos)
//   POST   /api/agenda/evento/estatus          → { id, estatus_prep }
//   POST   /api/agenda/evento/reporte-ine      → { id, enviado } marca o desmarca el reporte al INE
//   POST   /api/agenda/evento/equipo           → { evento_id, area, responsable, nota, confirmado } o { id, … }
//   DELETE /api/agenda/evento/equipo/:id
//   POST   /api/agenda/evento/tarea            → { evento_id, tarea, area } o { id, hecha, tarea }
//   DELETE /api/agenda/evento/tarea/:id
import { Router } from "express";
import { SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso, PERMISO_MODULOS } from "../middleware/auth.js";
import { consultaCampana, enCampana } from "../lib/campana.js";
import { opcionesDe } from "./campana-catalogos.js";
import { quitarArchivosDe, borrarDelDisco } from "../lib/archivos.js";

const router = Router();

// La campaña elegida llega en la cabecera 'x-campana-id'. requierePermiso valida el acceso y deja
// req.contexto { campana_id, ambito_id, … }; el ámbito SIEMPRE sale de la campaña.
const lectura   = [requiereAuth, requierePermiso("consultar")];
const escritura = [requiereAuth, requierePermiso(PERMISO_MODULOS)];   // fase 5f: solo el admin
export const ESTATUS_PREP = ["en_preparacion", "listo", "ejecutado"];

class ErrorCaptura extends Error { constructor(m, s = 422) { super(m); this.status = s; } }
function responder(res, e, etiqueta) {
  if (e instanceof ErrorCaptura) return res.status(e.status).json({ ok: false, error: e.message });
  console.error(`✗ agenda ${etiqueta}:`, e.message);
  return res.status(500).json({ ok: false, error: "No se pudo completar la operación" });
}
const texto = (v, max, nombre) => {
  if (v == null) return null;
  const t = String(v).trim();
  if (t.length > max) throw new ErrorCaptura(`${nombre} puede tener hasta ${max} caracteres`);
  return t || null;
};
function fechaHora(v, nombre, requerida = false) {
  if (v == null || v === "") { if (requerida) throw new ErrorCaptura(`Falta ${nombre}`); return null; }
  const d = new Date(v);
  if (Number.isNaN(d.getTime()) || d.getFullYear() < 2000 || d.getFullYear() > 2100) throw new ErrorCaptura(`${nombre} no es una fecha válida`);
  return d.toISOString();
}
const id = (v) => { const n = Number.parseInt(v, 10); return Number.isInteger(n) && n > 0 ? n : 0; };

// El evento debe ser de la campaña elegida.
async function eventoDeCampana(db, campana, eventoId) {
  const r = await db.query(`SELECT * FROM ${SCHEMA}.agenda_evento WHERE id = $1 AND campana_id = $2`, [id(eventoId), campana]);
  if (!r.rows.length) throw new ErrorCaptura("El evento no existe en esta campaña.", 404);
  return r.rows[0];
}

// ---- Monitor (calendario + INE + alertas) ----
router.get("/agenda/monitor", ...lectura, async (req, res) => {
  try {
    const desde = fechaHora(req.query.desde, "La fecha inicial");
    const hasta = fechaHora(req.query.hasta, "La fecha final");
    if (desde && hasta && new Date(hasta) - new Date(desde) > 62 * 86400000) throw new ErrorCaptura("El rango puede ser de hasta 62 días");
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.agenda_monitor($1,$2,$3) AS d`, [req.contexto.ambito_id, desde, hasta]);
    res.json({ ...(r.rows[0].d || { estado: "sin_config" }), puede_editar: req.contexto.permisos?.[PERMISO_MODULOS] === true });
  } catch (e) { responder(res, e, "monitor"); }
});

// ---- Crear / editar evento ----
router.post("/agenda/evento", ...escritura, async (req, res) => {
  const b = req.body || {};
  const { campana_id: campana, ambito_id: ambito } = req.contexto;
  try {
    const titulo = texto(b.titulo, 200, "El título");
    if (!titulo) throw new ErrorCaptura("Escribe el título del evento");
    const inicio = fechaHora(b.inicio, "la fecha y hora de inicio", true);
    const fin = fechaHora(b.fin, "La hora de término");
    if (fin && new Date(fin) < new Date(inicio)) throw new ErrorCaptura("El término no puede ser antes del inicio");
    const estatus = b.estatus_prep || "en_preparacion";
    if (!ESTATUS_PREP.includes(estatus)) throw new ErrorCaptura("Estatus de preparación inválido");
    let gasto = null;
    if (b.gasto_estimado != null && b.gasto_estimado !== "") {
      gasto = Number(b.gasto_estimado);
      if (!Number.isFinite(gasto) || gasto < 0 || gasto > 1e10) throw new ErrorCaptura("El gasto estimado debe ser un monto positivo");
      gasto = Math.round(gasto * 100) / 100;
    }
    const salida = await enCampana(campana, async (db) => {
      const actual = b.id ? await eventoDeCampana(db, campana, b.id) : null;
      const tipos = await opcionesDe(db, campana, "tipo_evento");
      const tipo = b.tipo || actual?.tipo;
      if (!tipo || (!tipos.has(tipo) && tipo !== actual?.tipo)) throw new ErrorCaptura("Elige un tipo de evento de la lista");
      let seccion = null;
      if (b.seccion != null && String(b.seccion).trim() !== "") {
        const s = Number.parseInt(String(b.seccion).trim(), 10);
        const ok = Number.isInteger(s) && (await db.query(
          `SELECT 1 FROM ${SCHEMA}.secciones_de_ambito($1) sa JOIN geo.secciones_vigentes v ON v.id = sa.seccion_id WHERE v.seccion = $2`,
          [ambito, s])).rows.length;
        if (!ok) throw new ErrorCaptura("Esa sección no es del ámbito de la campaña");
        seccion = String(s);
      }
      const valores = [titulo, texto(b.descripcion, 2000, "La descripción"), tipo, texto(b.lugar, 200, "El lugar"), seccion,
        inicio, fin, estatus, b.requiere_reporte_ine !== false, gasto];
      if (actual) {
        await db.query(
          `UPDATE ${SCHEMA}.agenda_evento SET titulo=$1, descripcion=$2, tipo=$3, lugar=$4, seccion=$5, inicio=$6, fin=$7,
             estatus_prep=$8, requiere_reporte_ine=$9, gasto_estimado=$10, actualizado_en=now()
           WHERE id=$11 AND campana_id=$12`, [...valores, actual.id, campana]);
        return actual.id;
      }
      const r = await db.query(
        `INSERT INTO ${SCHEMA}.agenda_evento (titulo, descripcion, tipo, lugar, seccion, inicio, fin, estatus_prep,
           requiere_reporte_ine, gasto_estimado, campana_id, ambito_id, estatus_ine)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, CASE WHEN $9 THEN 'pendiente' ELSE 'no_aplica' END) RETURNING id`,
        [...valores, campana, ambito]);
      return r.rows[0].id;
    });
    res.json({ ok: true, id: salida });
  } catch (e) { responder(res, e, "evento"); }
});

// ---- Borrar evento (equipos y tareas se van en cascada; los archivos, aquí) ----
router.delete("/agenda/evento/:id", ...escritura, async (req, res) => {
  const campana = req.contexto.campana_id;
  try {
    const rutas = await enCampana(campana, async (db) => {
      const ev = await eventoDeCampana(db, campana, req.params.id);
      const r = await quitarArchivosDe(db, SCHEMA, campana, "agenda_evento", ev.id);
      await db.query(`DELETE FROM ${SCHEMA}.agenda_evento WHERE id = $1 AND campana_id = $2`, [ev.id, campana]);
      return r;
    });
    borrarDelDisco(rutas);
    res.json({ ok: true });
  } catch (e) { responder(res, e, "borrar evento"); }
});

// ---- Cambiar estatus de preparación ----
router.post("/agenda/evento/estatus", ...escritura, async (req, res) => {
  const { id: eid, estatus_prep } = req.body || {};
  try {
    if (!ESTATUS_PREP.includes(estatus_prep)) throw new ErrorCaptura("Estatus de preparación inválido");
    const r = await consultaCampana(req,
      `UPDATE ${SCHEMA}.agenda_evento SET estatus_prep=$2, actualizado_en=now() WHERE id=$1 AND campana_id=$3`,
      [id(eid), estatus_prep, req.contexto.campana_id]);
    if (!r.rowCount) throw new ErrorCaptura("El evento no existe en esta campaña.", 404);
    res.json({ ok: true });
  } catch (e) { responder(res, e, "estatus"); }
});

// ---- Marcar / desmarcar el reporte al INE (el acuse se sube como archivo rol 'acuse_ine') ----
router.post("/agenda/evento/reporte-ine", ...escritura, async (req, res) => {
  const b = req.body || {};
  try {
    const enviado = b.enviado !== false;
    const r = await consultaCampana(req,
      `UPDATE ${SCHEMA}.agenda_evento
          SET estatus_ine = CASE WHEN $2 THEN 'enviado' ELSE 'pendiente' END,
              fecha_reporte_ine = CASE WHEN $2 THEN now() ELSE NULL END, actualizado_en = now()
        WHERE id = $1 AND campana_id = $3 AND requiere_reporte_ine`,
      [id(b.id), enviado, req.contexto.campana_id]);
    if (!r.rowCount) throw new ErrorCaptura("El evento no existe en esta campaña o no requiere reporte al INE.", 404);
    res.json({ ok: true });
  } catch (e) { responder(res, e, "reporte INE"); }
});

// ---- Equipos (áreas) del evento ----
router.post("/agenda/evento/equipo", ...escritura, async (req, res) => {
  const b = req.body || {};
  const campana = req.contexto.campana_id;
  try {
    const responsable = texto(b.responsable, 120, "El responsable");
    const nota = texto(b.nota, 300, "La nota");
    const salida = await enCampana(campana, async (db) => {
      if (b.id) {
        const u = await db.query(
          `UPDATE ${SCHEMA}.agenda_evento_equipo q SET confirmado=$2, responsable=$3, nota=$4
             FROM ${SCHEMA}.agenda_evento e WHERE q.id=$1 AND e.id=q.evento_id AND e.campana_id=$5 RETURNING q.id`,
          [id(b.id), !!b.confirmado, responsable, nota, campana]);
        if (!u.rowCount) throw new ErrorCaptura("El evento no existe en esta campaña.", 404);
        return u.rows[0].id;
      }
      const ev = await eventoDeCampana(db, campana, b.evento_id);
      const areas = await opcionesDe(db, campana, "area_equipo");
      if (!areas.has(b.area)) throw new ErrorCaptura("Elige un área de la lista");
      const ya = await db.query(`SELECT 1 FROM ${SCHEMA}.agenda_evento_equipo WHERE evento_id=$1 AND area=$2`, [ev.id, b.area]);
      if (ya.rows.length) throw new ErrorCaptura("Esa área ya está en el evento");
      const r = await db.query(
        `INSERT INTO ${SCHEMA}.agenda_evento_equipo (evento_id, area, confirmado, responsable, nota) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
        [ev.id, b.area, !!b.confirmado, responsable, nota]);
      return r.rows[0].id;
    });
    res.json({ ok: true, id: salida });
  } catch (e) { responder(res, e, "equipo"); }
});

router.delete("/agenda/evento/equipo/:id", ...escritura, async (req, res) => {
  try {
    const r = await consultaCampana(req,
      `DELETE FROM ${SCHEMA}.agenda_evento_equipo q USING ${SCHEMA}.agenda_evento e
        WHERE q.id=$1 AND e.id=q.evento_id AND e.campana_id=$2`, [id(req.params.id), req.contexto.campana_id]);
    if (!r.rowCount) throw new ErrorCaptura("El evento no existe en esta campaña.", 404);
    res.json({ ok: true });
  } catch (e) { responder(res, e, "quitar equipo"); }
});

// ---- Checklist de tareas ----
router.post("/agenda/evento/tarea", ...escritura, async (req, res) => {
  const b = req.body || {};
  const campana = req.contexto.campana_id;
  try {
    const tarea = texto(b.tarea, 200, "La tarea");
    const salida = await enCampana(campana, async (db) => {
      if (b.id) {
        const u = await db.query(
          `UPDATE ${SCHEMA}.agenda_evento_tarea q SET hecha=$2, tarea=coalesce($3,q.tarea)
             FROM ${SCHEMA}.agenda_evento e WHERE q.id=$1 AND e.id=q.evento_id AND e.campana_id=$4 RETURNING q.id`,
          [id(b.id), !!b.hecha, tarea, campana]);
        if (!u.rowCount) throw new ErrorCaptura("El evento no existe en esta campaña.", 404);
        return u.rows[0].id;
      }
      if (!tarea) throw new ErrorCaptura("Escribe la tarea");
      const ev = await eventoDeCampana(db, campana, b.evento_id);
      let area = null;
      if (b.area) {
        if (!(await opcionesDe(db, campana, "area_equipo")).has(b.area)) throw new ErrorCaptura("Elige un área de la lista");
        area = b.area;
      }
      const r = await db.query(
        `INSERT INTO ${SCHEMA}.agenda_evento_tarea (evento_id, area, tarea, hecha) VALUES ($1,$2,$3,$4) RETURNING id`,
        [ev.id, area, tarea, !!b.hecha]);
      return r.rows[0].id;
    });
    res.json({ ok: true, id: salida });
  } catch (e) { responder(res, e, "tarea"); }
});

router.delete("/agenda/evento/tarea/:id", ...escritura, async (req, res) => {
  try {
    const r = await consultaCampana(req,
      `DELETE FROM ${SCHEMA}.agenda_evento_tarea q USING ${SCHEMA}.agenda_evento e
        WHERE q.id=$1 AND e.id=q.evento_id AND e.campana_id=$2`, [id(req.params.id), req.contexto.campana_id]);
    if (!r.rowCount) throw new ErrorCaptura("El evento no existe en esta campaña.", 404);
    res.json({ ok: true });
  } catch (e) { responder(res, e, "quitar tarea"); }
});

export default router;
