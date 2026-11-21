// routes/digital.js
// MÓDULO 5 — MONITOREO DIGITAL (sistema de campañas).
// F1: GET /api/digital/menciones?ambito=N&dias=D → core.digital_menciones_config
// Los apartados siguientes agregan sus endpoints aquí (unicas, impulsores, temas, pauta, comparativo).
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso, PERMISO_MODULOS } from "../middleware/auth.js";
import { consultaCampana } from "../lib/campana.js";

const router = Router();

// ── Fase 1 (contexto de campaña) ──────────────────────────────────────────────
// La campaña elegida llega en la cabecera 'x-campana-id'. requierePermiso valida que el
// usuario tenga acceso a ella y deja req.contexto { campana_id, ambito_id, cliente_id,
// rol_sistema, permisos }. El ámbito SIEMPRE sale de la campaña (se ignoran ?ambito= y
// ?municipio=), y las consultas corren con consultaCampana() para que las funciones SQL
// que derivan la campaña del ámbito (territorio_campana_activa) usen la elegida.
const lectura   = [requiereAuth, requierePermiso("consultar")];
const escritura = [requiereAuth, requierePermiso(PERMISO_MODULOS)];   // fase 5f: solo el admin
const configuracion = [requiereAuth, requierePermiso("configurar")];   // antes: rol admin global

// Eventos de la campaña (Configuración → Eventos) que caen en el periodo [desde, hasta].
// Las gráficas de menciones los dibujan como líneas verticales (fase 5b).
async function eventosDelPeriodo(req, desde, hasta) {
  if (!desde || !hasta) return [];
  const r = await pool.query(
    `SELECT to_char(fecha, 'YYYY-MM-DD') AS fecha, etiqueta FROM ${SCHEMA}.monitoreo_evento
      WHERE campana_id = $1 AND fecha BETWEEN $2::date AND $3::date ORDER BY fecha, etiqueta`,
    [req.contexto.campana_id, String(desde).slice(0, 10), String(hasta).slice(0, 10)]);
  return r.rows;
}


// Apartado 1: Menciones totales (candidato vs oposición)
router.get("/digital/menciones", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const dias = parseInt(req.query.dias, 10);
  try {
    const r = await consultaCampana(req,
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
router.get("/digital/unicas", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const dias = parseInt(req.query.dias, 10);
  try {
    const r = await consultaCampana(req,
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
router.get("/digital/comparativo", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const dias = parseInt(req.query.dias, 10);
  try {
    const r = await consultaCampana(req,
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
router.get("/digital/pauta", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const dias = parseInt(req.query.dias, 10);
  try {
    const r = await consultaCampana(req,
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
router.get("/digital/impulsores", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const dias = parseInt(req.query.dias, 10);
  try {
    const r = await consultaCampana(req,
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
router.get("/digital/temas", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const dias = parseInt(req.query.dias, 10);
  try {
    const r = await consultaCampana(req,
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
// Aprobar un tema de debate es configuración de la campaña (reclasifica sus menciones).
router.post("/digital/temas/aprobar", ...configuracion, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { clave, nombre, color } = req.body || {};
  if (!clave) return res.status(400).json({ ok: false, error: "Falta la clave del tema" });
  try {
    const r = await consultaCampana(req,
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
router.get("/digital/monitor", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { vista, candidato_id, desde, hasta, plataforma, sentimiento, tema_id, tipo, origen } = req.query;
  const orden = req.query.orden === "engagement" ? "engagement" : "reciente";
  const exportar = req.query.export === "csv";
  const limite = exportar ? 5000 : (Number.isInteger(parseInt(req.query.limite, 10)) ? parseInt(req.query.limite, 10) : 50);
  const offset = exportar ? 0 : (Number.isInteger(parseInt(req.query.offset, 10)) ? parseInt(req.query.offset, 10) : 0);
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);

  try {
    const r = await consultaCampana(req,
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
    if (data.ventana) data.eventos = await eventosDelPeriodo(req, data.ventana.desde, data.ventana.hasta);
    res.json(data);
  } catch (err) {
    console.error("✗ /api/digital/monitor:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Apartado 8 (legado): feed — se mantiene por compatibilidad.
router.get("/digital/feed", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { desde, hasta, plataforma, sentimiento, tipo, origen } = req.query;
  const orden = req.query.orden === "engagement" ? "engagement" : "reciente";
  const temaId = parseInt(req.query.tema_id, 10);
  const exportar = req.query.export === "csv";
  const limite = exportar ? 5000 : (Number.isInteger(parseInt(req.query.limite, 10)) ? parseInt(req.query.limite, 10) : 50);
  const offset = exportar ? 0 : (Number.isInteger(parseInt(req.query.offset, 10)) ? parseInt(req.query.offset, 10) : 0);

  try {
    const r = await consultaCampana(req,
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

// ===== VISTA REPORTE — Sección 1: Resumen ejecutivo (cuadro comparativo temporal) =====
// Filas: menciones, alcance, impresiones, sentimiento pos/neg/neu.
// Columnas: periodos según granularidad (hora|dia|semana|mes|anio), con tope por granularidad.
router.get("/digital/reporte/resumen-temporal", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { candidato_id, desde, hasta, granularidad, plataforma, origen, tipo, sentimiento, tema_id } = req.query;
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.reporte_resumen_temporal($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS d`,
      [ambitoId, pi(candidato_id), desde || null, hasta || null, granularidad || "dia",
       plataforma || null, origen || null, tipo || null, sentimiento || null, pi(tema_id)]
    );
    res.json(r.rows[0].d || { columnas: [] });
  } catch (err) {
    console.error("✗ /api/digital/reporte/resumen-temporal:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Vista Reporte — Sección 1: Resumen ejecutivo (cifras principales + desglose)
router.get("/digital/reporte/cifras", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { candidato_id, desde, hasta, plataforma, origen, tipo, sentimiento, tema_id } = req.query;
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.reporte_resumen_cifras($1,$2,$3,$4,$5,$6,$7,$8,$9) AS d`,
      [ambitoId, pi(candidato_id), desde || null, hasta || null,
       plataforma || null, origen || null, tipo || null, sentimiento || null, pi(tema_id)]
    );
    res.json(r.rows[0].d || {});
  } catch (err) {
    console.error("✗ /api/digital/reporte/cifras:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Vista Reporte — Distribución por plataforma (con cambio vs periodo anterior)
router.get("/digital/reporte/plataformas", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { candidato_id, desde, hasta, plataforma, origen, tipo, sentimiento, tema_id } = req.query;
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.reporte_plataformas($1,$2,$3,$4,$5,$6,$7,$8,$9) AS d`,
      [ambitoId, pi(candidato_id), desde || null, hasta || null,
       plataforma || null, origen || null, tipo || null, sentimiento || null, pi(tema_id)]
    );
    res.json(r.rows[0].d || {});
  } catch (err) {
    console.error("✗ /api/digital/reporte/plataformas:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Vista Reporte — Volumen de menciones + picos con tema detonante
router.get("/digital/reporte/volumen-picos", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { candidato_id, desde, hasta, plataforma, origen, tipo, sentimiento, tema_id } = req.query;
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.reporte_volumen_picos($1,$2,$3,$4,$5,$6,$7,$8,$9) AS d`,
      [ambitoId, pi(candidato_id), desde || null, hasta || null,
       plataforma || null, origen || null, tipo || null, sentimiento || null, pi(tema_id)]
    );
    const d = r.rows[0].d || {};
    // Periodo: el del filtro; si no hay, el que cubre la serie.
    const fechas = (d.serie || []).map((x) => String(x.fecha)).sort();
    d.eventos = await eventosDelPeriodo(req, desde || fechas[0], hasta || fechas[fechas.length - 1]);
    res.json(d);
  } catch (err) {
    console.error("✗ /api/digital/reporte/volumen-picos:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Vista Reporte / Gestión de temas — Fase B: curación de temas descubiertos
router.get("/digital/temas-curar", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.temas_para_curar($1) AS d`, [ambitoId]);
    res.json(r.rows[0].d || { estado: "sin_temas" });
  } catch (err) {
    console.error("\u2717 /api/digital/temas-curar:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Acción de curación (renombrar/aprobar/descartar/fusionar/mapear_debate)
router.post("/digital/temas-curar", ...escritura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { tema_id, accion, nombre, destino, tema_debate_id } = req.body || {};
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  if (!tema_id || !accion) return res.status(400).json({ ok: false, error: "Falta tema_id o accion" });
  try {
    // El tema (y el destino, al fusionar) deben ser de la campaña elegida: tema_curar
    // reasigna menciones por id de tema sin filtrar por campaña.
    const ids = [pi(tema_id), pi(destino)].filter((x) => x != null);
    const v = await consultaCampana(req,
      `SELECT count(*)::int AS n FROM ${SCHEMA}.tema_emergente WHERE id = ANY($1::bigint[]) AND campana_id = $2`,
      [ids, req.contexto.campana_id]);
    if (v.rows[0].n !== ids.length) {
      return res.status(404).json({ ok: false, error: "El tema no existe en esta campaña." });
    }
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.tema_curar($1,$2,$3,$4,$5,$6) AS d`,
      [ambitoId, pi(tema_id), accion, nombre || null, pi(destino), pi(tema_debate_id)]
    );
    res.json(r.rows[0].d || { ok: false });
  } catch (err) {
    console.error("\u2717 /api/digital/temas-curar POST:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Reporte / Fase C — Actores asociados (co-menciones) con clasificación
router.get("/digital/actores", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { candidato_id, desde, hasta, plataforma, limite } = req.query;
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.reporte_actores_asociados($1,$2,$3,$4,$5,$6) AS d`,
      [ambitoId, pi(candidato_id), desde || null, hasta || null, plataforma || null,
       pi(limite) || 15]
    );
    res.json(r.rows[0].d || {});
  } catch (err) {
    console.error("\u2717 /api/digital/actores:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Curar un actor (etiquetar su tipo)
router.post("/digital/actores/curar", ...escritura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { handle, tipo, nombre } = req.body || {};
  if (!handle || !tipo) return res.status(400).json({ ok: false, error: "Falta handle o tipo" });
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.actor_curar($1,$2,$3,$4) AS d`,
      [ambitoId, handle, tipo, nombre || null]);
    res.json(r.rows[0].d || { ok: false });
  } catch (err) {
    console.error("\u2717 /api/digital/actores/curar:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Reporte / Fase C — Co-ocurrencia tema<->actor (qué actores se asocian a cada tema)
router.get("/digital/tema-actor", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { candidato_id, desde, hasta, min } = req.query;
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.reporte_tema_actor($1,$2,$3,$4,$5) AS d`,
      [ambitoId, pi(candidato_id), desde || null, hasta || null, pi(min) || 3]
    );
    res.json(r.rows[0].d || {});
  } catch (err) {
    console.error("\u2717 /api/digital/tema-actor:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Ver todas las menciones de un tema (para curar: leer la conversación completa)
router.get("/digital/tema-menciones", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { tema_id, limite, offset } = req.query;
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  if (!tema_id) return res.status(400).json({ ok: false, error: "Falta tema_id" });
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.tema_menciones($1,$2,$3,$4) AS d`,
      [ambitoId, pi(tema_id), pi(limite) || 30, pi(offset) || 0]
    );
    res.json(r.rows[0].d || { total: 0, menciones: [] });
  } catch (err) {
    console.error("\u2717 /api/digital/tema-menciones:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Reporte — Comparativo de conversación por candidato (columnas = candidatos, periodo puntual)
router.get("/digital/reporte/comparativo-candidatos", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { desde, hasta, granularidad, periodo, plataforma, origen, tipo, sentimiento, tema_id } = req.query;
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.reporte_comparativo_candidatos($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS d`,
      [ambitoId, desde || null, hasta || null, granularidad || "dia", periodo || null,
       plataforma || null, origen || null, tipo || null, sentimiento || null, pi(tema_id)]
    );
    res.json(r.rows[0].d || {});
  } catch (err) {
    console.error("\u2717 /api/digital/reporte/comparativo-candidatos:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Reporte — Principales temas y co-ocurrencias
router.get("/digital/reporte/temas-coocurrencia", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { desde, hasta, plataforma, limite } = req.query;
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.reporte_temas_coocurrencia($1,$2,$3,$4,$5) AS d`,
      [ambitoId, desde || null, hasta || null, plataforma || null, pi(limite) || 5]
    );
    res.json(r.rows[0].d || { estado: "sin_temas" });
  } catch (err) {
    console.error("\u2717 /api/digital/reporte/temas-coocurrencia:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Reporte — Nube de palabras y emojis
router.get("/digital/reporte/nube", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { desde, hasta, plataforma, candidato_id, origen, tipo, sentimiento, tema_id } = req.query;
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.reporte_nube($1,$2,$3,$4,$5,$6,$7,$8,$9) AS d`,
      [ambitoId, desde || null, hasta || null, plataforma || null, pi(candidato_id),
       origen || null, tipo || null, sentimiento || null, pi(tema_id)]
    );
    res.json(r.rows[0].d || {});
  } catch (err) {
    console.error("\u2717 /api/digital/reporte/nube:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Reporte — Principales cuentas y medios impulsores (por alcance)
router.get("/digital/reporte/impulsores", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { desde, hasta, plataforma, candidato_id, origen, tipo, sentimiento, tema_id, limite } = req.query;
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.reporte_impulsores($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS d`,
      [ambitoId, desde || null, hasta || null, plataforma || null, pi(candidato_id),
       origen || null, tipo || null, sentimiento || null, pi(tema_id), pi(limite) || 10]
    );
    res.json(r.rows[0].d || {});
  } catch (err) {
    console.error("\u2717 /api/digital/reporte/impulsores:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Reporte — Menciones de una cuenta/medio específico (para el modal de impulsores)
router.get("/digital/cuenta-menciones", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { autor, desde, hasta, limite, offset } = req.query;
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  if (!autor) return res.status(400).json({ ok: false, error: "Falta autor" });
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.cuenta_menciones($1,$2,$3,$4,$5,$6) AS d`,
      [ambitoId, autor, desde || null, hasta || null, pi(limite) || 30, pi(offset) || 0]
    );
    res.json(r.rows[0].d || { total: 0, menciones: [] });
  } catch (err) {
    console.error("\u2717 /api/digital/cuenta-menciones:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// Reporte — Contenidos de mayor impacto (top por engagement, 6 métricas)
router.get("/digital/reporte/contenidos-impacto", ...lectura, async (req, res) => {
  const ambitoId = req.contexto.ambito_id;
  const { desde, hasta, plataforma, candidato_id, origen, tipo, sentimiento, tema_id, limite } = req.query;
  const pi = (x) => (Number.isInteger(parseInt(x, 10)) ? parseInt(x, 10) : null);
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.reporte_contenidos_impacto($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) AS d`,
      [ambitoId, desde || null, hasta || null, plataforma || null, pi(candidato_id),
       origen || null, tipo || null, sentimiento || null, pi(tema_id), pi(limite) || 8]
    );
    res.json(r.rows[0].d || {});
  } catch (err) {
    console.error("\u2717 /api/digital/reporte/contenidos-impacto:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
