// routes/agenda.js
// MÓDULO 7 — AGENDA DEL CANDIDATO (séptimo eje del Tablero).
// Centro de mando operativo: calendario maestro, monitor de cumplimiento INE (72h),
// y panel de alertas. Coordina equipos y blinda legalmente cada evento.
//
// Endpoints:
//   GET  /api/agenda/monitor         → eventos del rango + estatus INE + alertas
//   POST /api/agenda/evento          → crear/editar evento
//   POST /api/agenda/evento/estatus  → cambiar estatus de preparación
//   POST /api/agenda/evento/reporte-ine → marcar reportado al INE (+ evidencia)
//   POST /api/agenda/evento/equipo   → asignar/confirmar área/equipo
//   POST /api/agenda/evento/tarea    → agregar/marcar tarea del checklist
//   DELETE /api/agenda/evento/:id    → eliminar evento
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth } from "../middleware/auth.js";

const router = Router();

function ambitoDe(req) {
  const m = req.usuario && req.usuario.municipio_id;
  return Number.isInteger(m) ? m : 1;
}
function resolverAmbito(req) {
  let ambitoId = ambitoDe(req);
  if ((req.usuario && req.usuario.rol) === "admin") {
    const a = parseInt(req.query.ambito, 10);
    if (Number.isInteger(a)) ambitoId = a;
  }
  return ambitoId;
}
async function campanaDe(ambitoId) {
  const r = await pool.query(`SELECT ${SCHEMA}.territorio_campana_activa($1) AS c`, [ambitoId]);
  return r.rows[0].c;
}

// ---- Monitor (calendario + INE + alertas) ----
router.get("/agenda/monitor", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const { desde, hasta } = req.query;
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.agenda_monitor($1,$2,$3) AS d`,
      [ambitoId, desde || null, hasta || null]);
    res.json(r.rows[0].d || { estado: "sin_config" });
  } catch (err) {
    console.error("✗ /api/agenda/monitor:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---- Crear / editar evento ----
router.post("/agenda/evento", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const b = req.body || {};
  try {
    const campana = await campanaDe(ambitoId);
    if (b.id) {
      await pool.query(
        `UPDATE ${SCHEMA}.agenda_evento SET titulo=$2, descripcion=$3, tipo=$4, lugar=$5, seccion=$6,
           inicio=$7, fin=$8, estatus_prep=$9, requiere_reporte_ine=$10, gasto_estimado=$11, actualizado_en=now()
         WHERE id=$1 AND campana_id=$12`,
        [b.id, b.titulo, b.descripcion || null, b.tipo || "mitin", b.lugar || null, b.seccion || null,
         b.inicio, b.fin || null, b.estatus_prep || "en_preparacion", b.requiere_reporte_ine !== false,
         b.gasto_estimado || null, campana]);
      return res.json({ ok: true, id: b.id });
    }
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.agenda_evento (campana_id, ambito_id, candidato_id, titulo, descripcion, tipo,
         lugar, seccion, inicio, fin, estatus_prep, requiere_reporte_ine, gasto_estimado)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`,
      [campana, ambitoId, b.candidato_id || null, b.titulo, b.descripcion || null, b.tipo || "mitin",
       b.lugar || null, b.seccion || null, b.inicio, b.fin || null, b.estatus_prep || "en_preparacion",
       b.requiere_reporte_ine !== false, b.gasto_estimado || null]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (err) {
    console.error("✗ /api/agenda/evento:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---- Cambiar estatus de preparación ----
router.post("/agenda/evento/estatus", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const { id, estatus_prep } = req.body || {};
  try {
    const campana = await campanaDe(ambitoId);
    await pool.query(`UPDATE ${SCHEMA}.agenda_evento SET estatus_prep=$2, actualizado_en=now() WHERE id=$1 AND campana_id=$3`,
      [id, estatus_prep, campana]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---- Marcar reportado al INE (cierra el ciclo legal) ----
router.post("/agenda/evento/reporte-ine", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const { id, evidencia_url } = req.body || {};
  try {
    const campana = await campanaDe(ambitoId);
    await pool.query(
      `UPDATE ${SCHEMA}.agenda_evento SET estatus_ine='enviado', fecha_reporte_ine=now(),
         evidencia_ine_url=$2, actualizado_en=now() WHERE id=$1 AND campana_id=$3`,
      [id, evidencia_url || null, campana]);
    res.json({ ok: true });
  } catch (err) {
    console.error("✗ /api/agenda/evento/reporte-ine:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---- Asignar / confirmar equipo (área) ----
router.post("/agenda/evento/equipo", requiereAuth, async (req, res) => {
  const b = req.body || {};
  try {
    if (b.id) {
      await pool.query(`UPDATE ${SCHEMA}.agenda_evento_equipo SET confirmado=$2, responsable=$3, nota=$4 WHERE id=$1`,
        [b.id, !!b.confirmado, b.responsable || null, b.nota || null]);
      return res.json({ ok: true, id: b.id });
    }
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.agenda_evento_equipo (evento_id, area, confirmado, responsable, nota)
       VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [b.evento_id, b.area, !!b.confirmado, b.responsable || null, b.nota || null]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (err) {
    console.error("✗ /api/agenda/evento/equipo:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---- Checklist: agregar o marcar tarea ----
router.post("/agenda/evento/tarea", requiereAuth, async (req, res) => {
  const b = req.body || {};
  try {
    if (b.id) {
      await pool.query(`UPDATE ${SCHEMA}.agenda_evento_tarea SET hecha=$2, tarea=coalesce($3,tarea) WHERE id=$1`,
        [b.id, !!b.hecha, b.tarea || null]);
      return res.json({ ok: true, id: b.id });
    }
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.agenda_evento_tarea (evento_id, area, tarea, hecha)
       VALUES ($1,$2,$3,$4) RETURNING id`,
      [b.evento_id, b.area || null, b.tarea, !!b.hecha]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (err) {
    console.error("✗ /api/agenda/evento/tarea:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---- Eliminar evento ----
router.delete("/agenda/evento/:id", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  try {
    const campana = await campanaDe(ambitoId);
    await pool.query(`DELETE FROM ${SCHEMA}.agenda_evento WHERE id=$1 AND campana_id=$2`,
      [parseInt(req.params.id, 10), campana]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
