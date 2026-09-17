// routes/identidad.js
// Identidad gráfica. La leen los tres frontends: gestión, campañas, monitoreo, captura.
//
// DOS niveles de identidad:
//   - Por MUNICIPIO/ámbito (core.municipio_identidad) — como siempre.
//   - Por CLIENTE (core.cliente_identidad) — la marca del cliente, con cascada a ámbito
//     vía core.resolver_identidad. Un cliente ve SU marca (p. ej. Morena) en todo el sistema.
//
// Endpoint PÚBLICO a propósito: el login lo consulta ANTES de autenticar
// (?municipio=N o ?cliente=N). Solo expone identidad visual pública, nada sensible.
//
// GET /api/identidad?cliente=N     → identidad del cliente (cascada a su ámbito)
// GET /api/identidad?municipio=N   → identidad del ámbito (comportamiento original)
// GET /api/identidad?sesion=1      → identidad del cliente del usuario logueado
// GET /api/identidad               → fallback a municipio 1 (GAM)
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";

const router = Router();

// Normaliza la salida de cliente_identidad al mismo shape que consume el frontend.
function formaCliente(row) {
  return {
    cliente_id: row.cliente_id,
    nombre_display: row.nombre_display,
    color_primario: row.color_primario,
    color_secundario: row.color_secundario,
    color_login: row.color_login,
    color_acento: row.color_acento,
    logo_url: row.logo_url,
    logo_login_url: row.logo_login_url,
    textura_url: row.textura_url,
    tipografia: row.tipografia,
    tipografia_url: row.tipografia_url,
  };
}

router.get("/identidad", async (req, res) => {
  const clienteId = parseInt(req.query.cliente, 10);
  const municipioId = parseInt(req.query.municipio, 10);
  const porSesion = req.query.sesion === "1";

  try {
    // 1) Por CLIENTE explícito → resolver con cascada (cliente → ámbito)
    if (Number.isInteger(clienteId) && clienteId > 0) {
      const r = await pool.query(
        `SELECT ci.*, ci.cliente_id
         FROM ${SCHEMA}.cliente_identidad ci
         WHERE ci.cliente_id = $1 AND ci.activo = true`,
        [clienteId]
      );
      if (r.rows.length) return res.json({ ok: true, identidad: formaCliente(r.rows[0]) });
      // si el cliente no tiene identidad propia, caemos a su ámbito abajo (necesita resolver ámbito)
    }

    // 2) Por SESIÓN → resolver la identidad del usuario logueado (cliente con cascada)
    if (porSesion && req.usuario && req.usuario.id) {
      const r = await pool.query(
        `SELECT ${SCHEMA}.resolver_identidad($1) AS ide`,
        [req.usuario.id]
      );
      if (r.rows.length && r.rows[0].ide) {
        return res.json({ ok: true, identidad: r.rows[0].ide });
      }
    }

    // 3) Por MUNICIPIO/ámbito (comportamiento original) — o fallback a 1
    const mun = Number.isInteger(municipioId) && municipioId > 0 ? municipioId : 1;
    const r = await pool.query(
      `SELECT municipio_id, nombre_display, color_primario, color_login,
              color_acento, logo_url, logo_login_url, textura_url
       FROM ${SCHEMA}.municipio_identidad
       WHERE municipio_id = $1 AND activo = true`,
      [mun]
    );
    if (!r.rows.length) {
      return res.status(404).json({ ok: false, error: "Sin identidad configurada" });
    }
    res.json({ ok: true, identidad: r.rows[0] });
  } catch (err) {
    console.error("✗ /api/identidad:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
