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
import { SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { consultaCampana } from "../lib/campana.js";

const router = Router();

// ── Fase 1 (contexto de campaña) ──────────────────────────────────────────────
// La campaña elegida llega en la cabecera 'x-campana-id'. requierePermiso valida que el
// usuario tenga acceso a ella y deja req.contexto { campana_id, ambito_id, cliente_id,
// rol_sistema, permisos }. El ámbito SIEMPRE sale de la campaña (se ignoran ?ambito= y
// ?municipio=), y las consultas corren con consultaCampana() para que las funciones SQL
// que derivan la campaña del ámbito (territorio_campana_activa) usen la elegida.
const lectura   = [requiereAuth, requierePermiso("consultar")];
const escritura = [requiereAuth, requierePermiso("editar")];

// El evento debe pertenecer a la campaña elegida: evita tocar equipos o tareas de eventos
// de otra campaña conociendo solo su número.
async function eventoDeCampana(req, eventoId) {
  const id = parseInt(eventoId, 10);
  const r = await consultaCampana(req,
    `SELECT 1 FROM ${SCHEMA}.agenda_evento WHERE id=$1 AND campana_id=$2`,
    [Number.isInteger(id) ? id : 0, req.contexto.campana_id]);
  return r.rows.length > 0;
}
const SIN_EVENTO = { ok: false, error: "El evento no existe en esta campaña." };


// ---- Monitor (calendario + INE + alertas) ----
router.get("/agenda/monitor", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { desde, hasta } = req.query;
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.agenda_monitor($1,$2,$3) AS d`,
      [ambitoId, desde || null, hasta || null]);
    res.json(r.rows[0].d || { estado: "sin_config" });
  } catch (err) {
    console.error("✗ /api/agenda/monitor:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---- Crear / editar evento ----
router.post("/agenda/evento", ...escritura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const b = req.body || {};
  try {
    const campana = req.contexto.campana_id;
    if (b.id) {
      await consultaCampana(req,
        `UPDATE ${SCHEMA}.agenda_evento SET titulo=$2, descripcion=$3, tipo=$4, lugar=$5, seccion=$6,
           inicio=$7, fin=$8, estatus_prep=$9, requiere_reporte_ine=$10, gasto_estimado=$11, actualizado_en=now()
         WHERE id=$1 AND campana_id=$12`,
        [b.id, b.titulo, b.descripcion || null, b.tipo || "mitin", b.lugar || null, b.seccion || null,
         b.inicio, b.fin || null, b.estatus_prep || "en_preparacion", b.requiere_reporte_ine !== false,
         b.gasto_estimado || null, campana]);
      return res.json({ ok: true, id: b.id });
    }
    const r = await consultaCampana(req,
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
router.post("/agenda/evento/estatus", ...escritura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { id, estatus_prep } = req.body || {};
  try {
    const campana = req.contexto.campana_id;
    await consultaCampana(req, `UPDATE ${SCHEMA}.agenda_evento SET estatus_prep=$2, actualizado_en=now() WHERE id=$1 AND campana_id=$3`,
      [id, estatus_prep, campana]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---- Marcar reportado al INE (cierra el ciclo legal) ----
router.post("/agenda/evento/reporte-ine", ...escritura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { id, evidencia_url } = req.body || {};
  try {
    const campana = req.contexto.campana_id;
    await consultaCampana(req,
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
router.post("/agenda/evento/equipo", ...escritura, async (req, res) => {
  const b = req.body || {};
  try {
    if (b.id) {
      const u = await consultaCampana(req,
        `UPDATE ${SCHEMA}.agenda_evento_equipo q SET confirmado=$2, responsable=$3, nota=$4
           FROM ${SCHEMA}.agenda_evento e
          WHERE q.id=$1 AND e.id=q.evento_id AND e.campana_id=$5`,
        [b.id, !!b.confirmado, b.responsable || null, b.nota || null, req.contexto.campana_id]);
      if (!u.rowCount) return res.status(404).json(SIN_EVENTO);
      return res.json({ ok: true, id: b.id });
    }
    if (!(await eventoDeCampana(req, b.evento_id))) return res.status(404).json(SIN_EVENTO);
    const r = await consultaCampana(req,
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
router.post("/agenda/evento/tarea", ...escritura, async (req, res) => {
  const b = req.body || {};
  try {
    if (b.id) {
      const u = await consultaCampana(req,
        `UPDATE ${SCHEMA}.agenda_evento_tarea q SET hecha=$2, tarea=coalesce($3,q.tarea)
           FROM ${SCHEMA}.agenda_evento e
          WHERE q.id=$1 AND e.id=q.evento_id AND e.campana_id=$4`,
        [b.id, !!b.hecha, b.tarea || null, req.contexto.campana_id]);
      if (!u.rowCount) return res.status(404).json(SIN_EVENTO);
      return res.json({ ok: true, id: b.id });
    }
    if (!(await eventoDeCampana(req, b.evento_id))) return res.status(404).json(SIN_EVENTO);
    const r = await consultaCampana(req,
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
router.delete("/agenda/evento/:id", ...escritura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  try {
    const campana = req.contexto.campana_id;
    await consultaCampana(req, `DELETE FROM ${SCHEMA}.agenda_evento WHERE id=$1 AND campana_id=$2`,
      [parseInt(req.params.id, 10), campana]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
