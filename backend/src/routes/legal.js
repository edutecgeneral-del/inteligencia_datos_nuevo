// routes/legal.js
// MÓDULO 6 — CONTROL LEGAL, FISCALIZACIÓN Y DEFENSA (sexto eje del Tablero).
// Centro de control del blindaje jurídico: calendario, denuncias, fiscalización, presupuesto.
//
// Fase 5 · bloque 5e-2: captura completa desde la pantalla, con validación. Captura el admin de
// la campaña (PERMISO_MODULOS; fase 5f: los coordinadores solo editan Territorio). Los rubros salen de los catálogos de la campaña;
// evidencias, expedientes, comprobantes y facturas XML se suben como archivos privados.
//
// Endpoints:
//   GET    /api/legal/monitor              → panorama + listas completas para capturar
//   POST   /api/legal/hito                 → crear (sin id) o editar (con id)
//   POST   /api/legal/hito/estatus         → { id, estatus }
//   DELETE /api/legal/hito/:id
//   POST   /api/legal/denuncia             → crear o editar
//   DELETE /api/legal/denuncia/:id
//   POST   /api/legal/movimiento           → registrar o editar ingreso/gasto (desde Agenda llega evento_id)
//   POST   /api/legal/movimiento/marcas    → { id, comprobado?, reportado_sif? }
//   DELETE /api/legal/movimiento/:id
//   POST   /api/legal/presupuesto          → { rubro, planeado, nota } (crea o actualiza el rubro)
//   DELETE /api/legal/presupuesto/:id
//   POST   /api/legal/config               → { tope_gastos, umbral_amarillo, umbral_rojo, presupuesto_activo }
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

export const TIPOS_HITO = ["oficial", "fiscalizacion", "interno"];
export const ESTATUS_HITO = ["pendiente", "en_proceso", "cumplido", "vencido"];
export const DIRECCIONES = ["presentada", "recibida"];
export const ESTATUS_DENUNCIA = ["en_tramite", "resuelta_favorable", "resuelta_desfavorable", "desechada"];
export const RIESGOS = ["verde", "amarillo", "rojo"];

class ErrorCaptura extends Error { constructor(m, s = 422) { super(m); this.status = s; } }
function responder(res, e, etiqueta) {
  if (e instanceof ErrorCaptura) return res.status(e.status).json({ ok: false, error: e.message });
  console.error(`✗ legal ${etiqueta}:`, e.message);
  return res.status(500).json({ ok: false, error: "No se pudo completar la operación" });
}
const texto = (v, max, nombre) => {
  if (v == null) return null;
  const t = String(v).trim();
  if (t.length > max) throw new ErrorCaptura(`${nombre} puede tener hasta ${max} caracteres`);
  return t || null;
};
function fecha(v, nombre, requerida = false) {
  if (v == null || v === "") { if (requerida) throw new ErrorCaptura(`Falta ${nombre}`); return null; }
  const s = String(v).slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s) || Number.isNaN(new Date(`${s}T12:00:00Z`).getTime())) {
    throw new ErrorCaptura(`${nombre[0].toUpperCase()}${nombre.slice(1)} debe tener el formato AAAA-MM-DD`);
  }
  return s;
}
function monto(v, nombre, { requerido = false, cero = true } = {}) {
  if (v == null || v === "") { if (requerido) throw new ErrorCaptura(`Falta ${nombre}`); return null; }
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || (!cero && n === 0) || n > 1e11) throw new ErrorCaptura(`${nombre} debe ser un monto ${cero ? "de cero o más" : "mayor a cero"}`);
  return Math.round(n * 100) / 100;
}
const unoDe = (v, lista, msg) => { if (!lista.includes(v)) throw new ErrorCaptura(msg); return v; };
const id = (v) => { const n = Number.parseInt(v, 10); return Number.isInteger(n) && n > 0 ? n : 0; };

// ---- Panorama ----
router.get("/legal/monitor", ...lectura, async (req, res) => {
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.legal_monitor($1) AS d`, [req.contexto.ambito_id]);
    res.json({ ...(r.rows[0].d || { estado: "sin_config" }), puede_editar: req.contexto.permisos?.[PERMISO_MODULOS] === true });
  } catch (e) { responder(res, e, "monitor"); }
});

// ---- CALENDARIO: hitos ----
router.post("/legal/hito", ...escritura, async (req, res) => {
  const b = req.body || {};
  const { campana_id: campana, ambito_id: ambito } = req.contexto;
  try {
    const titulo = texto(b.titulo, 200, "El título");
    if (!titulo) throw new ErrorCaptura("Escribe el título del hito");
    const valores = [
      titulo, texto(b.descripcion, 2000, "La descripción"),
      unoDe(b.tipo || "oficial", TIPOS_HITO, "Tipo de hito inválido"),
      texto(b.categoria, 60, "La categoría"), texto(b.autoridad, 120, "La autoridad"),
      fecha(b.fecha_hito, "la fecha del hito", true),
      texto(b.documentacion_requerida, 1000, "La documentación requerida"), texto(b.responsable, 120, "El responsable"),
      unoDe(b.estatus || "pendiente", ESTATUS_HITO, "Estatus inválido"),
    ];
    if (b.id) {
      const r = await consultaCampana(req,
        `UPDATE ${SCHEMA}.legal_hito SET titulo=$1, descripcion=$2, tipo=$3, categoria=$4, autoridad=$5, fecha_hito=$6,
           documentacion_requerida=$7, responsable=$8, estatus=$9 WHERE id=$10 AND campana_id=$11`,
        [...valores, id(b.id), campana]);
      if (!r.rowCount) throw new ErrorCaptura("El hito no existe en esta campaña.", 404);
      return res.json({ ok: true, id: id(b.id) });
    }
    const r = await consultaCampana(req,
      `INSERT INTO ${SCHEMA}.legal_hito (titulo, descripcion, tipo, categoria, autoridad, fecha_hito,
         documentacion_requerida, responsable, estatus, campana_id, ambito_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id`, [...valores, campana, ambito]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (e) { responder(res, e, "hito"); }
});

router.post("/legal/hito/estatus", ...escritura, async (req, res) => {
  const { id: hid, estatus } = req.body || {};
  try {
    unoDe(estatus, ESTATUS_HITO, "Estatus inválido");
    const r = await consultaCampana(req, `UPDATE ${SCHEMA}.legal_hito SET estatus=$2 WHERE id=$1 AND campana_id=$3`,
      [id(hid), estatus, req.contexto.campana_id]);
    if (!r.rowCount) throw new ErrorCaptura("El hito no existe en esta campaña.", 404);
    res.json({ ok: true });
  } catch (e) { responder(res, e, "estatus hito"); }
});

// Borra un registro y sus archivos (las filas en la transacción; los archivos del disco al final).
async function borrarConArchivos(req, tabla, entidad, registroId) {
  const campana = req.contexto.campana_id;
  const rutas = await enCampana(campana, async (db) => {
    const r = await db.query(`DELETE FROM ${SCHEMA}.${tabla} WHERE id = $1 AND campana_id = $2`, [id(registroId), campana]);
    if (!r.rowCount) throw new ErrorCaptura("El registro no existe en esta campaña.", 404);
    return quitarArchivosDe(db, SCHEMA, campana, entidad, id(registroId));
  });
  borrarDelDisco(rutas);
}

router.delete("/legal/hito/:id", ...escritura, async (req, res) => {
  try { await borrarConArchivos(req, "legal_hito", "legal_hito", req.params.id); res.json({ ok: true }); }
  catch (e) { responder(res, e, "borrar hito"); }
});

// ---- BATALLA LEGAL: denuncias ----
// expediente_url (liga anterior a los archivos privados) ya no se edita: se conserva tal cual.
router.post("/legal/denuncia", ...escritura, async (req, res) => {
  const b = req.body || {};
  const { campana_id: campana, ambito_id: ambito } = req.contexto;
  try {
    const motivo = texto(b.motivo, 200, "El motivo");
    if (!motivo) throw new ErrorCaptura("Escribe el motivo de la denuncia");
    const riesgo = b.riesgo == null || b.riesgo === "" ? null : unoDe(b.riesgo, RIESGOS, "Riesgo inválido");
    const valores = [
      unoDe(b.direccion, DIRECCIONES, "Indica si la denuncia es presentada o recibida"),
      texto(b.folio, 80, "El folio"), fecha(b.fecha_presentacion, "la fecha de presentación"),
      texto(b.autoridad, 120, "La autoridad"), texto(b.contraparte, 200, "La contraparte"), motivo,
      texto(b.descripcion, 3000, "La descripción"),
      unoDe(b.estatus_procesal || "en_tramite", ESTATUS_DENUNCIA, "Estatus procesal inválido"),
      fecha(b.plazo_respuesta, "el plazo de respuesta"), riesgo, texto(b.responsable, 120, "El responsable"),
    ];
    if (b.id) {
      const r = await consultaCampana(req,
        `UPDATE ${SCHEMA}.legal_denuncia SET direccion=$1, folio=$2, fecha_presentacion=$3, autoridad=$4, contraparte=$5,
           motivo=$6, descripcion=$7, estatus_procesal=$8, plazo_respuesta=$9, riesgo=$10, responsable=$11, actualizado_en=now()
         WHERE id=$12 AND campana_id=$13`, [...valores, id(b.id), campana]);
      if (!r.rowCount) throw new ErrorCaptura("La denuncia no existe en esta campaña.", 404);
      return res.json({ ok: true, id: id(b.id) });
    }
    const r = await consultaCampana(req,
      `INSERT INTO ${SCHEMA}.legal_denuncia (direccion, folio, fecha_presentacion, autoridad, contraparte, motivo, descripcion,
         estatus_procesal, plazo_respuesta, riesgo, responsable, campana_id, ambito_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING id`, [...valores, campana, ambito]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (e) { responder(res, e, "denuncia"); }
});

router.delete("/legal/denuncia/:id", ...escritura, async (req, res) => {
  try { await borrarConArchivos(req, "legal_denuncia", "legal_denuncia", req.params.id); res.json({ ok: true }); }
  catch (e) { responder(res, e, "borrar denuncia"); }
});

// ---- FISCALIZACIÓN: movimientos ----
// Desde Agenda llega evento_id: el movimiento queda ligado al evento (props.evento_id) y no se
// registra dos veces. comprobante_url (liga anterior) ya no se edita: se conserva tal cual.
router.post("/legal/movimiento", ...escritura, async (req, res) => {
  const b = req.body || {};
  const campana = req.contexto.campana_id;
  try {
    const tipo = unoDe(b.tipo, ["gasto", "ingreso"], "Indica si es gasto o ingreso");
    const valores = [tipo, null, texto(b.concepto, 300, "El concepto"), monto(b.monto, "El monto", { requerido: true, cero: false }),
      fecha(b.fecha_mov, "la fecha", true), !!b.comprobado, !!b.reportado_sif];
    const salida = await enCampana(campana, async (db) => {
      if (b.rubro) {
        const rubros = await opcionesDe(db, campana, tipo === "gasto" ? "rubro_gasto" : "rubro_ingreso", { soloActivas: false });
        if (!rubros.has(b.rubro)) throw new ErrorCaptura("Elige un rubro de la lista");
        valores[1] = b.rubro;
      }
      if (b.id) {
        const r = await db.query(
          `UPDATE ${SCHEMA}.legal_movimiento SET tipo=$1, rubro=$2, concepto=$3, monto=$4, fecha_mov=$5, comprobado=$6, reportado_sif=$7
            WHERE id=$8 AND campana_id=$9`, [...valores, id(b.id), campana]);
        if (!r.rowCount) throw new ErrorCaptura("El movimiento no existe en esta campaña.", 404);
        return id(b.id);
      }
      let props = {};
      let origen = "manual";
      if (b.evento_id != null) {
        const eventoId = id(b.evento_id);
        const ev = await db.query(`SELECT 1 FROM ${SCHEMA}.agenda_evento WHERE id=$1 AND campana_id=$2`, [eventoId, campana]);
        if (!ev.rows.length) throw new ErrorCaptura("El evento no existe en esta campaña.", 404);
        const ya = await db.query(`SELECT 1 FROM ${SCHEMA}.legal_movimiento WHERE campana_id=$1 AND props->>'evento_id' = $2`, [campana, String(eventoId)]);
        if (ya.rows.length) throw new ErrorCaptura("El gasto de este evento ya está registrado en Fiscalización.", 409);
        props = { evento_id: eventoId };
        origen = "agenda";
      }
      const r = await db.query(
        `INSERT INTO ${SCHEMA}.legal_movimiento (tipo, rubro, concepto, monto, fecha_mov, comprobado, reportado_sif, campana_id, origen_modulo, props)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb) RETURNING id`, [...valores, campana, origen, JSON.stringify(props)]);
      return r.rows[0].id;
    });
    res.json({ ok: true, id: salida });
  } catch (e) { responder(res, e, "movimiento"); }
});

router.post("/legal/movimiento/marcas", ...escritura, async (req, res) => {
  const b = req.body || {};
  try {
    if (!("comprobado" in b) && !("reportado_sif" in b)) throw new ErrorCaptura("Indica qué marcar");
    const r = await consultaCampana(req,
      `UPDATE ${SCHEMA}.legal_movimiento SET comprobado = coalesce($2, comprobado), reportado_sif = coalesce($3, reportado_sif)
        WHERE id=$1 AND campana_id=$4`,
      [id(b.id), "comprobado" in b ? !!b.comprobado : null, "reportado_sif" in b ? !!b.reportado_sif : null, req.contexto.campana_id]);
    if (!r.rowCount) throw new ErrorCaptura("El movimiento no existe en esta campaña.", 404);
    res.json({ ok: true });
  } catch (e) { responder(res, e, "marcas"); }
});

router.delete("/legal/movimiento/:id", ...escritura, async (req, res) => {
  try { await borrarConArchivos(req, "legal_movimiento", "legal_movimiento", req.params.id); res.json({ ok: true }); }
  catch (e) { responder(res, e, "borrar movimiento"); }
});

// ---- PRESUPUESTO: planeado por rubro de gasto ----
router.post("/legal/presupuesto", ...escritura, async (req, res) => {
  const b = req.body || {};
  const campana = req.contexto.campana_id;
  try {
    const planeado = monto(b.planeado, "El monto planeado", { requerido: true });
    const nota = texto(b.nota, 300, "La nota");
    await enCampana(campana, async (db) => {
      const rubros = await opcionesDe(db, campana, "rubro_gasto", { soloActivas: false });
      if (!rubros.has(b.rubro)) throw new ErrorCaptura("Elige un rubro de gasto de la lista");
      await db.query(
        `INSERT INTO ${SCHEMA}.legal_presupuesto (campana_id, rubro, planeado, nota) VALUES ($1,$2,$3,$4)
         ON CONFLICT (campana_id, rubro) DO UPDATE SET planeado=EXCLUDED.planeado, nota=EXCLUDED.nota`,
        [campana, b.rubro, planeado, nota]);
    });
    res.json({ ok: true });
  } catch (e) { responder(res, e, "presupuesto"); }
});

router.delete("/legal/presupuesto/:id", ...escritura, async (req, res) => {
  try {
    const r = await consultaCampana(req, `DELETE FROM ${SCHEMA}.legal_presupuesto WHERE id=$1 AND campana_id=$2`,
      [id(req.params.id), req.contexto.campana_id]);
    if (!r.rowCount) throw new ErrorCaptura("Ese rubro no está en el presupuesto de esta campaña.", 404);
    res.json({ ok: true });
  } catch (e) { responder(res, e, "borrar presupuesto"); }
});

// ---- CONFIG: tope de gastos, umbrales del termómetro y presupuesto ----
router.post("/legal/config", ...escritura, async (req, res) => {
  const b = req.body || {};
  try {
    const tope = monto(b.tope_gastos, "El tope de gastos");
    const ama = b.umbral_amarillo == null || b.umbral_amarillo === "" ? 80 : Number(b.umbral_amarillo);
    const rojo = b.umbral_rojo == null || b.umbral_rojo === "" ? 95 : Number(b.umbral_rojo);
    if (!Number.isFinite(ama) || !Number.isFinite(rojo) || ama <= 0 || rojo > 100 || ama >= rojo) {
      throw new ErrorCaptura("Los umbrales deben estar entre 1 y 100, y el amarillo debe ser menor que el rojo");
    }
    await consultaCampana(req,
      `INSERT INTO ${SCHEMA}.legal_fiscalizacion_config (campana_id, tope_gastos, umbral_amarillo, umbral_rojo, presupuesto_activo)
       VALUES ($1,$2,$3,$4,$5)
       ON CONFLICT (campana_id) DO UPDATE SET tope_gastos=EXCLUDED.tope_gastos, umbral_amarillo=EXCLUDED.umbral_amarillo,
         umbral_rojo=EXCLUDED.umbral_rojo, presupuesto_activo=EXCLUDED.presupuesto_activo, actualizado_en=now()`,
      [req.contexto.campana_id, tope, ama, rojo, !!b.presupuesto_activo]);
    res.json({ ok: true });
  } catch (e) { responder(res, e, "config"); }
});

export default router;
