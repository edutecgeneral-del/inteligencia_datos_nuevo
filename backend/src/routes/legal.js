// routes/legal.js
// MÓDULO 6 — CONTROL LEGAL, FISCALIZACIÓN Y DEFENSA (sexto eje del Tablero).
// Centro de control del blindaje jurídico: calendario, denuncias, fiscalización, presupuesto.
//
// Endpoints:
//   GET  /api/legal/monitor            → panorama de los 4 componentes + semáforo general
//   POST /api/legal/hito               → crear/editar hito del calendario
//   POST /api/legal/hito/estatus       → cambiar estatus de un hito
//   POST /api/legal/denuncia           → crear/editar denuncia
//   POST /api/legal/movimiento         → registrar ingreso/gasto
//   POST /api/legal/presupuesto        → definir planeado por rubro
//   POST /api/legal/config             → tope de gastos / activar presupuesto
import { Router } from "express";
import { SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { consultaCampana } from "../lib/campana.js";
import { opcionesDe } from "./campana-catalogos.js";

const router = Router();

// ── Fase 1 (contexto de campaña) ──────────────────────────────────────────────
// La campaña elegida llega en la cabecera 'x-campana-id'. requierePermiso valida que el
// usuario tenga acceso a ella y deja req.contexto { campana_id, ambito_id, cliente_id,
// rol_sistema, permisos }. El ámbito SIEMPRE sale de la campaña (se ignoran ?ambito= y
// ?municipio=), y las consultas corren con consultaCampana() para que las funciones SQL
// que derivan la campaña del ámbito (territorio_campana_activa) usen la elegida.
const lectura   = [requiereAuth, requierePermiso("consultar")];
const escritura = [requiereAuth, requierePermiso("editar")];


// ---- Panorama (los 4 componentes) ----
router.get("/legal/monitor", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.legal_monitor($1) AS d`, [ambitoId]);
    res.json(r.rows[0].d || { estado: "sin_config" });
  } catch (err) {
    console.error("✗ /api/legal/monitor:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---- CALENDARIO: crear/editar hito ----
router.post("/legal/hito", ...escritura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const b = req.body || {};
  try {
    const campana = req.contexto.campana_id;
    if (b.id) {
      await consultaCampana(req,
        `UPDATE ${SCHEMA}.legal_hito SET titulo=$2, descripcion=$3, tipo=$4, categoria=$5,
           autoridad=$6, fecha_hito=$7, documentacion_requerida=$8, responsable=$9, estatus=$10
         WHERE id=$1 AND campana_id=$11`,
        [b.id, b.titulo, b.descripcion || null, b.tipo || "oficial", b.categoria || null,
         b.autoridad || null, b.fecha_hito, b.documentacion_requerida || null, b.responsable || null,
         b.estatus || "pendiente", campana]);
      return res.json({ ok: true, id: b.id });
    }
    const r = await consultaCampana(req,
      `INSERT INTO ${SCHEMA}.legal_hito (campana_id, ambito_id, titulo, descripcion, tipo, categoria,
         autoridad, fecha_hito, documentacion_requerida, responsable, estatus)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`,
      [campana, ambitoId, b.titulo, b.descripcion || null, b.tipo || "oficial", b.categoria || null,
       b.autoridad || null, b.fecha_hito, b.documentacion_requerida || null, b.responsable || null,
       b.estatus || "pendiente"]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (err) {
    console.error("✗ /api/legal/hito:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post("/legal/hito/estatus", ...escritura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { id, estatus } = req.body || {};
  try {
    const campana = req.contexto.campana_id;
    await consultaCampana(req, `UPDATE ${SCHEMA}.legal_hito SET estatus=$2 WHERE id=$1 AND campana_id=$3`,
      [id, estatus, campana]);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---- BATALLA LEGAL: crear/editar denuncia ----
router.post("/legal/denuncia", ...escritura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const b = req.body || {};
  try {
    const campana = req.contexto.campana_id;
    if (b.id) {
      await consultaCampana(req,
        `UPDATE ${SCHEMA}.legal_denuncia SET direccion=$2, folio=$3, fecha_presentacion=$4, autoridad=$5,
           contraparte=$6, motivo=$7, descripcion=$8, estatus_procesal=$9, plazo_respuesta=$10,
           riesgo=$11, responsable=$12, expediente_url=$13, actualizado_en=now()
         WHERE id=$1 AND campana_id=$14`,
        [b.id, b.direccion, b.folio || null, b.fecha_presentacion || null, b.autoridad || null,
         b.contraparte || null, b.motivo || null, b.descripcion || null, b.estatus_procesal || "en_tramite",
         b.plazo_respuesta || null, b.riesgo || null, b.responsable || null, b.expediente_url || null, campana]);
      return res.json({ ok: true, id: b.id });
    }
    const r = await consultaCampana(req,
      `INSERT INTO ${SCHEMA}.legal_denuncia (campana_id, ambito_id, direccion, folio, fecha_presentacion,
         autoridad, contraparte, motivo, descripcion, estatus_procesal, plazo_respuesta, riesgo, responsable, expediente_url)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14) RETURNING id`,
      [campana, ambitoId, b.direccion, b.folio || null, b.fecha_presentacion || null, b.autoridad || null,
       b.contraparte || null, b.motivo || null, b.descripcion || null, b.estatus_procesal || "en_tramite",
       b.plazo_respuesta || null, b.riesgo || null, b.responsable || null, b.expediente_url || null]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (err) {
    console.error("✗ /api/legal/denuncia:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---- FISCALIZACIÓN: registrar movimiento ----
// Fase 5e-1: se valida tipo, rubro (catálogo de la campaña), monto y fecha. Desde Agenda llega
// evento_id: el movimiento queda ligado al evento (props.evento_id) y no se registra dos veces.
router.post("/legal/movimiento", ...escritura, async (req, res) => {
  const b = req.body || {};
  const campana = req.contexto.campana_id;
  try {
    if (!["gasto", "ingreso"].includes(b.tipo)) return res.status(422).json({ ok: false, error: "Indica si es gasto o ingreso" });
    const monto = Number(b.monto);
    if (!Number.isFinite(monto) || monto <= 0 || monto > 1e10) return res.status(422).json({ ok: false, error: "El monto debe ser mayor a cero" });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(b.fecha_mov || "")) || Number.isNaN(new Date(b.fecha_mov).getTime())) {
      return res.status(422).json({ ok: false, error: "La fecha debe tener el formato AAAA-MM-DD" });
    }
    const concepto = b.concepto == null ? null : String(b.concepto).trim().slice(0, 300) || null;
    const rubros = await opcionesDe({ query: (q, p) => consultaCampana(req, q, p) }, campana, b.tipo === "gasto" ? "rubro_gasto" : "rubro_ingreso", { soloActivas: false });
    if (b.rubro && !rubros.has(b.rubro)) return res.status(422).json({ ok: false, error: "Elige un rubro de la lista" });
    if (b.id) {
      const u = await consultaCampana(req,
        `UPDATE ${SCHEMA}.legal_movimiento SET tipo=$2, rubro=$3, concepto=$4, monto=$5, fecha_mov=$6,
           comprobado=$7, comprobante_url=$8, reportado_sif=$9 WHERE id=$1 AND campana_id=$10`,
        [b.id, b.tipo, b.rubro || null, concepto, monto, b.fecha_mov,
         !!b.comprobado, b.comprobante_url || null, !!b.reportado_sif, campana]);
      if (!u.rowCount) return res.status(404).json({ ok: false, error: "El movimiento no existe en esta campaña." });
      return res.json({ ok: true, id: b.id });
    }
    let props = {};
    let origen = "manual";
    if (b.evento_id != null) {
      const eventoId = Number.parseInt(b.evento_id, 10) || 0;
      const ev = await consultaCampana(req, `SELECT 1 FROM ${SCHEMA}.agenda_evento WHERE id=$1 AND campana_id=$2`, [eventoId, campana]);
      if (!ev.rows.length) return res.status(404).json({ ok: false, error: "El evento no existe en esta campaña." });
      const ya = await consultaCampana(req, `SELECT 1 FROM ${SCHEMA}.legal_movimiento WHERE campana_id=$1 AND props->>'evento_id' = $2`, [campana, String(eventoId)]);
      if (ya.rows.length) return res.status(409).json({ ok: false, error: "El gasto de este evento ya está registrado en Fiscalización." });
      props = { evento_id: eventoId };
      origen = "agenda";
    }
    const r = await consultaCampana(req,
      `INSERT INTO ${SCHEMA}.legal_movimiento (campana_id, tipo, rubro, concepto, monto, fecha_mov,
         comprobado, comprobante_url, reportado_sif, origen_modulo, props)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11::jsonb) RETURNING id`,
      [campana, b.tipo, b.rubro || null, concepto, monto, b.fecha_mov,
       !!b.comprobado, b.comprobante_url || null, !!b.reportado_sif, origen, JSON.stringify(props)]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (err) {
    console.error("✗ /api/legal/movimiento:", err.message);
    res.status(500).json({ ok: false, error: "No se pudo guardar el movimiento" });
  }
});

// ---- PRESUPUESTO: definir planeado por rubro ----
router.post("/legal/presupuesto", ...escritura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const b = req.body || {};
  try {
    const campana = req.contexto.campana_id;
    await consultaCampana(req,
      `INSERT INTO ${SCHEMA}.legal_presupuesto (campana_id, rubro, planeado, nota)
       VALUES ($1,$2,$3,$4)
       ON CONFLICT (campana_id, rubro) DO UPDATE SET planeado=EXCLUDED.planeado, nota=EXCLUDED.nota`,
      [campana, b.rubro, b.planeado || 0, b.nota || null]);
    res.json({ ok: true });
  } catch (err) {
    console.error("✗ /api/legal/presupuesto:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---- CONFIG: tope de gastos / activar presupuesto ----
router.post("/legal/config", ...escritura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const b = req.body || {};
  try {
    const campana = req.contexto.campana_id;
    await consultaCampana(req,
      `INSERT INTO ${SCHEMA}.legal_fiscalizacion_config (campana_id, tope_gastos, umbral_amarillo, umbral_rojo, presupuesto_activo)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (campana_id) DO UPDATE SET tope_gastos=EXCLUDED.tope_gastos,
         umbral_amarillo=EXCLUDED.umbral_amarillo, umbral_rojo=EXCLUDED.umbral_rojo,
         presupuesto_activo=EXCLUDED.presupuesto_activo, actualizado_en=now()`,
      [campana, b.tope_gastos || null, b.umbral_amarillo || 80, b.umbral_rojo || 95, !!b.presupuesto_activo]);
    res.json({ ok: true });
  } catch (err) {
    console.error("✗ /api/legal/config:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
