// lib/candado.js — Candado de GPS de la APP DE CAMPO (fase 8 · bloque 8b).
//
// Regla (José): en la app de campo solo se captura si el GPS del TELÉFONO está dentro del
// ámbito de la campaña, con la tolerancia de core.candado_tolerancia_m() (500 m). Aplica igual
// en simulacro. Desde el TABLERO no hay candado.
//
// El candado vive en el levantamiento: el teléfono no deja capturar fuera. El servidor vuelve a
// revisar cada captura con la misma regla:
//   · dentro                          → sigue al registro normal.
//   · fuera y el teléfono la validó   → caso raro (contorno viejo en el teléfono): NO se pierde,
//     (gps.verificado === true)         queda en core.captura_revision para que la acepte o la
//                                       descarte un coordinador. Responde ok para vaciar la cola.
//   · fuera sin validar               → 422 (app vieja o alterada).
//
// ¿Quién es "app de campo"? La sesión abierta con código (token via:'campo') y, por seguridad,
// cualquier capturista: un capturista nunca usa el tablero.
import { pool, SCHEMA } from "../db.js";

export const esCampo = (req) => req.usuario?.via === "campo" || req.contexto?.rol_sistema === "capturista";

const num = (v) => (v === null || v === undefined || v === "" ? NaN : Number(v));

/** Lee la ubicación del teléfono que manda la app (gps), o la del registro si no viene. */
function ubicacion(body) {
  const g = body?.gps;
  if (g && Number.isFinite(num(g.lat)) && Number.isFinite(num(g.lon))) {
    return { lat: num(g.lat), lon: num(g.lon), precision: Number.isFinite(num(g.precision)) ? num(g.precision) : null,
      verificado: g.verificado === true, capturado_en: g.capturado_en || null, delTelefono: true };
  }
  if (Number.isFinite(num(body?.lat)) && Number.isFinite(num(body?.lon))) {
    return { lat: num(body.lat), lon: num(body.lon), precision: null, verificado: false, capturado_en: null, delTelefono: false };
  }
  return null;
}

const metros = (m) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`);

/** Middleware: va justo antes del manejador de cada ruta de captura de campo. */
export function candadoCampo(modulo) {
  return async (req, res, next) => {
    if (!esCampo(req)) return next();
    const ctx = req.contexto || {};
    const u = ubicacion(req.body);
    if (!u) {
      return res.status(422).json({ ok: false, candado: "sin_gps",
        error: "Se necesita la ubicación del teléfono para capturar. Activa el GPS e inténtalo de nuevo." });
    }
    try {
      const r = (await pool.query(`SELECT ${SCHEMA}.captura_en_ambito($1, $2, $3) AS v`, [ctx.ambito_id, u.lat, u.lon])).rows[0].v;
      if (r?.dentro) return next();

      if (u.verificado) {
        const sim = await pool.query(`SELECT coalesce(defensa_simulacro, false) AS s FROM ${SCHEMA}.campana WHERE id = $1`, [ctx.campana_id]);
        await pool.query(
          `INSERT INTO ${SCHEMA}.captura_revision
             (campana_id, ambito_id, membresia_id, usuario_id, modulo, ruta, params, cuerpo, contexto,
              lat, lon, precision_m, distancia_m, capturado_en, es_prueba)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)`,
          [ctx.campana_id, ctx.ambito_id, ctx.membresia_id ?? null, req.usuario?.id ?? null, modulo,
           req.route?.path || req.path, JSON.stringify(req.params || {}), JSON.stringify(req.body || {}),
           JSON.stringify({ ...ctx }), u.lat, u.lon, u.precision, r?.distancia_m ?? null,
           u.capturado_en, sim.rows[0]?.s === true]);
        return res.json({ ok: true, en_revision: true,
          mensaje: "La captura quedó para revisión de tu coordinador: el servidor la ubicó fuera del ámbito." });
      }
      const dist = r?.distancia_m != null ? ` (a ${metros(r.distancia_m)} del límite; la tolerancia es de ${r.tolerancia_m} m)` : "";
      return res.status(422).json({ ok: false, candado: "fuera", distancia_m: r?.distancia_m ?? null,
        error: `Estás fuera del ámbito de tu campaña${dist}. Solo se puede capturar dentro.` });
    } catch (e) {
      console.error("✗ candado:", e.message);
      return res.status(500).json({ ok: false, error: "No se pudo validar la ubicación" });
    }
  };
}
