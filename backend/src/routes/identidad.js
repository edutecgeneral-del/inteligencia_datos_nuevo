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
// GET /api/identidad?enlace=dl30-8 → identidad del enlace de entrada del cliente: /<ámbito>-<cliente>
//                                    (cliente con respaldo del ÁMBITO DEL ENLACE; trae cliente_id y ambito_id)
// GET /api/identidad?municipio=N   → identidad del ámbito (comportamiento original)
// GET /api/identidad?sesion=1      → identidad del cliente del usuario logueado
// GET /api/identidad?campana=N     → identidad del cliente de la campaña elegida en el tablero
//                                    (con sesión y acceso a la campaña; si no, como ?sesion=1)
// GET /api/identidad               → fallback a municipio 1 (GAM)
//
// Todas las respuestas llevan 'origen': 'cliente' (marca del cliente, Administración →
// Identidad gráfica) o 'ambito' (respaldo por territorio). El logo y el nombre visible del
// encabezado del tablero y el nombre bajo el logo del login solo se muestran con 'cliente'.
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
    origen: "cliente",
  };
}

// Identidad de la PLATAFORMA: la del login general (campaña360.agoraabierta.com.mx sin enlace de
// cliente) y la de cualquier caso sin cliente ni ámbito. Neutra a propósito: no muestra la marca
// de ningún cliente (antes caía en la del ámbito GAM). Sin logo ni textura → el login pone el
// nombre en texto y una franja lisa.
const IDENTIDAD_PLATAFORMA = Object.freeze({
  origen: "plataforma",
  nombre_display: "Campaña360",
  color_primario: "#2B3A4A",
  color_login: "#F4F5F7",
  color_acento: "#B08D57",
  logo_url: null,
  logo_login_url: null,
  textura_url: null,
});

router.get("/identidad", async (req, res) => {
  const clienteId = parseInt(req.query.cliente, 10);
  const municipioId = parseInt(req.query.municipio, 10);
  const campanaId = parseInt(req.query.campana, 10);
  const porSesion = req.query.sesion === "1" || Number.isInteger(campanaId);
  const enlace = typeof req.query.enlace === "string" ? req.query.enlace.trim().toLowerCase() : "";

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

    // 1a) Por ENLACE de entrada del cliente (/dl30-8) → su marca, o la del ámbito del enlace.
    //     Si el enlace no existe se sigue con lo demás (sesión o identidad por defecto).
    if (/^[a-z0-9]{1,30}-[0-9]{1,9}$/.test(enlace)) {
      try {
        const r = await pool.query(`SELECT ${SCHEMA}.identidad_enlace($1) AS ide`, [enlace]);
        if (r.rows[0]?.ide) return res.json({ ok: true, identidad: r.rows[0].ide });
      } catch (e) {
        // Sin la migración enlaces_cliente aún no existe identidad_enlace.
        console.error("✗ /api/identidad?enlace:", e.message);
      }
    }

    // 1b) Por CAMPAÑA elegida (con sesión y acceso a ella) → su cliente, con cascada a su ámbito.
    //     Así el superusuario, que no tiene membresía, ve la marca de la campaña que abre.
    if (Number.isInteger(campanaId) && campanaId > 0 && req.usuario?.id) {
      try {
        const r = await pool.query(
          `SELECT CASE WHEN (${SCHEMA}.usuario_permisos($1, $2)->>'tiene_acceso')::boolean
                       THEN ${SCHEMA}.identidad_campana($2) END AS ide`,
          [req.usuario.id, campanaId]
        );
        if (r.rows[0]?.ide) return res.json({ ok: true, identidad: r.rows[0].ide });
      } catch (e) {
        // Sin la migración admin_acceso_identidad aún no existe identidad_campana: se sigue
        // con la identidad de la sesión, como antes.
        console.error("✗ /api/identidad?campana:", e.message);
      }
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

    // 3) Por MUNICIPIO/ámbito explícito (?municipio=N). Sin nada que identifique a un cliente o
    //    ámbito → identidad neutra de la plataforma (ya no la de GAM).
    if (!(Number.isInteger(municipioId) && municipioId > 0)) {
      return res.json({ ok: true, identidad: IDENTIDAD_PLATAFORMA });
    }
    const mun = municipioId;
    const r = await pool.query(
      `SELECT municipio_id, nombre_display, color_primario, color_login,
              color_acento, logo_url, logo_login_url, textura_url
       FROM ${SCHEMA}.municipio_identidad
       WHERE municipio_id = $1 AND activo = true`,
      [mun]
    );
    if (!r.rows.length) return res.json({ ok: true, identidad: IDENTIDAD_PLATAFORMA });
    res.json({ ok: true, identidad: { ...r.rows[0], origen: "ambito" } });
  } catch (err) {
    console.error("✗ /api/identidad:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
