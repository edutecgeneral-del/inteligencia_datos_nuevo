// routes/digital.js
// MÓDULO 5 — MONITOREO DIGITAL (sistema de campañas).
// F1: GET /api/digital/menciones?ambito=N&dias=D → core.digital_menciones_config
// Los apartados siguientes agregan sus endpoints aquí (unicas, impulsores, temas, pauta, comparativo).
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth } from "../middleware/auth.js";

const router = Router();

function ambitoDe(req) {
  const m = req.usuario && req.usuario.municipio_id;
  return Number.isInteger(m) ? m : 1;
}
function esSuperusuario(req) {
  return (req.usuario && req.usuario.rol) === "admin";
}
function resolverAmbito(req) {
  let ambitoId = ambitoDe(req);
  if (esSuperusuario(req)) {
    const a = parseInt(req.query.ambito, 10);
    if (Number.isInteger(a)) ambitoId = a;
  }
  return ambitoId;
}

// Apartado 1: Menciones totales (candidato vs oposición)
router.get("/digital/menciones", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const dias = parseInt(req.query.dias, 10);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.digital_menciones_config($1, $2) AS cfg`,
      [ambitoId, Number.isInteger(dias) ? dias : null]
    );
    res.json(r.rows[0].cfg || { estado: "sin_config" });
  } catch (err) {
    console.error("✗ /api/digital/menciones:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Apartado 2: Menciones únicas (usuarios únicos, ratio, retención, vocerías)
router.get("/digital/unicas", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const dias = parseInt(req.query.dias, 10);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.digital_unicas_config($1, $2) AS cfg`,
      [ambitoId, Number.isInteger(dias) ? dias : null]
    );
    res.json(r.rows[0].cfg || { estado: "sin_config" });
  } catch (err) {
    console.error("✗ /api/digital/unicas:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Apartado 6: Panel comparativo integrador
router.get("/digital/comparativo", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const dias = parseInt(req.query.dias, 10);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.digital_comparativo_config($1, $2) AS cfg`,
      [ambitoId, Number.isInteger(dias) ? dias : null]
    );
    res.json(r.rows[0].cfg || { estado: "sin_config" });
  } catch (err) {
    console.error("✗ /api/digital/comparativo:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Apartado 5: Erosión y pauta
router.get("/digital/pauta", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const dias = parseInt(req.query.dias, 10);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.digital_pauta_config($1, $2) AS cfg`,
      [ambitoId, Number.isInteger(dias) ? dias : null]
    );
    res.json(r.rows[0].cfg || { estado: "sin_config" });
  } catch (err) {
    console.error("✗ /api/digital/pauta:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Apartado 3: Visitas y principales impulsores
router.get("/digital/impulsores", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const dias = parseInt(req.query.dias, 10);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.digital_impulsores_config($1, $2) AS cfg`,
      [ambitoId, Number.isInteger(dias) ? dias : null]
    );
    res.json(r.rows[0].cfg || { estado: "sin_config" });
  } catch (err) {
    console.error("✗ /api/digital/impulsores:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Apartado 4: Líneas de comunicación (temas)
router.get("/digital/temas", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const dias = parseInt(req.query.dias, 10);
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.digital_temas_config($1, $2) AS cfg`,
      [ambitoId, Number.isInteger(dias) ? dias : null]
    );
    res.json(r.rows[0].cfg || { estado: "sin_config" });
  } catch (err) {
    console.error("✗ /api/digital/temas:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Aprobar un tema emergente → lo agrega a la taxonomía (solo admin)
router.post("/digital/temas/aprobar", requiereAuth, async (req, res) => {
  if ((req.usuario && req.usuario.rol) !== "admin") {
    return res.status(403).json({ ok: false, error: "Requiere rol admin" });
  }
  const ambitoId = resolverAmbito(req);
  const { clave, nombre, color } = req.body || {};
  if (!clave) return res.status(400).json({ ok: false, error: "Falta la clave del tema" });
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.digital_aprobar_tema($1, $2, $3, $4) AS res`,
      [ambitoId, clave, nombre || null, color || null]
    );
    res.json(r.rows[0].res);
  } catch (err) {
    console.error("✗ /api/digital/temas/aprobar:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Motor unificado del monitoreo: Panorama + Detalle con filtros compartidos.
// Una sola fuente de verdad; ambas vistas siempre coinciden. Incluye export=csv.
router.get("/digital/monitor", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const { vista, candidato_id, desde, hasta, plataforma, sentimiento, tema_id, tipo, origen } = req.query;
  const orden = req.query.orden === "engagement" ? "engagement" : "reciente";
  const exportar = req.query.export === "csv";
  const limite = exportar ? 5000 : (Number.isInteger(parseInt(req.query.limite, 10)) ? parseInt(req.query.limite, 10) : 50);
  const offset = exportar ? 0 : (Number.isInteger(parseInt(req.query.offset, 10)) ? parseInt(req.query.offset, 10) : 0);
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);

  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.digital_monitor($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) AS d`,
      [ambitoId, exportar ? "detalle" : (vista || "ambos"), pi(candidato_id),
       desde || null, hasta || null, plataforma || null, sentimiento || null,
       pi(tema_id), tipo || null, origen || null, orden, limite, offset]
    );
    const data = r.rows[0].d || { estado: "sin_config" };

    if (exportar) {
      const filas = (data.detalle && data.detalle.menciones) || [];
      const cols = ["fecha_mx","plataforma","origen","tipo","autor","sentimiento","tema","likes","retweets","replies","engagement","texto","url"];
      const esc = (v) => { if (v == null) return ""; const s = String(v).replace(/"/g, '""'); return /[",\n]/.test(s) ? `"${s}"` : s; };
      const csv = [cols.join(",")].concat(filas.map((f) => cols.map((c) => esc(f[c])).join(","))).join("\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition", `attachment; filename="monitoreo_${desde || "inicio"}_${hasta || "hoy"}.csv"`);
      return res.send("\ufeff" + csv);
    }
    res.json(data);
  } catch (err) {
    console.error("✗ /api/digital/monitor:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Apartado 8 (legado): feed — se mantiene por compatibilidad.
router.get("/digital/feed", requiereAuth, async (req, res) => {
  const ambitoId = resolverAmbito(req);
  const { desde, hasta, plataforma, sentimiento, tipo, origen } = req.query;
  const orden = req.query.orden === "engagement" ? "engagement" : "reciente";
  const temaId = parseInt(req.query.tema_id, 10);
  const exportar = req.query.export === "csv";
  const limite = exportar ? 5000 : (Number.isInteger(parseInt(req.query.limite, 10)) ? parseInt(req.query.limite, 10) : 50);
  const offset = exportar ? 0 : (Number.isInteger(parseInt(req.query.offset, 10)) ? parseInt(req.query.offset, 10) : 0);

  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.digital_feed_config($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) AS cfg`,
      [ambitoId,
       desde || null,
       hasta || null,
       plataforma || null,
       sentimiento || null,
       Number.isInteger(temaId) ? temaId : null,
       tipo || null,
       origen || null,
       orden,
       limite,
       offset]
    );
    const data = r.rows[0].cfg || { estado: "sin_config" };

    // Modo exportación a CSV (para trazabilidad / reportes)
    if (exportar) {
      const filas = data.menciones || [];
      const cols = ["fecha_mx","plataforma","origen","tipo","autor","sentimiento","tema","likes","retweets","replies","engagement","texto","url"];
      const esc = (v) => {
        if (v === null || v === undefined) return "";
        const s = String(v).replace(/"/g, '""');
        return /[",\n]/.test(s) ? `"${s}"` : s;
      };
      const csv = [cols.join(",")]
        .concat(filas.map((f) => cols.map((c) => esc(f[c])).join(",")))
        .join("\n");
      res.setHeader("Content-Type", "text/csv; charset=utf-8");
      res.setHeader("Content-Disposition",
        `attachment; filename="publicaciones_${desde || "inicio"}_${hasta || "hoy"}.csv"`);
      return res.send("\ufeff" + csv); // BOM: Excel lee bien los acentos
    }

    res.json(data);
  } catch (err) {
    console.error("✗ /api/digital/feed:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
