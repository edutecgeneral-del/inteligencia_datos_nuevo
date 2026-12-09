// routes/acceso-codigo.js
// Acceso de capturistas en campo mediante CÓDIGO (sin usuario/contraseña).
// El código vive en core.membresia.codigo_acceso. Al validarlo, se emite el MISMO
// token de sesión que el login normal (para el usuario dueño de la membresía),
// de modo que el resto del sistema de sesión/permisos funciona igual.
//
// La maquinaria de PIN queda preparada: si la membresía tuviera pin_hash, se exige
// el PIN además del código. Hoy pin_hash es NULL para todos, así que solo pide código.
//
// Rutas (bajo /api):
//   POST /api/acceso/codigo  { codigo, pin? }  -> cookie + contexto del capturista (con módulos)
//   GET  /api/acceso/me                         -> retoma la sesión de capturista viva
//   POST /api/acceso/salir                      -> borra la cookie
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { verifyPassword } from "../auth/password.js";
import { emitirToken, verificarToken, COOKIE_NOMBRE, opcionesCookie } from "../auth/token.js";
import { MENSAJE_SIN_ACCESO } from "../middleware/auth.js";

const router = Router();

// Normaliza el código: quita espacios/guiones y pasa a mayúsculas.
function normalizaCodigo(raw) {
  return String(raw || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
}

// Lee la cookie de sesión sin depender de cookie-parser.
function leerCookie(req, nombre) {
  const crudo = req.headers.cookie;
  if (!crudo) return null;
  for (const parte of crudo.split(";")) {
    const [k, ...v] = parte.trim().split("=");
    if (k === nombre) return decodeURIComponent(v.join("="));
  }
  return null;
}

// Arma el contexto del capturista (con sus módulos) a partir de su membresía.
// Se usa tanto en el acceso por código como al retomar sesión.
// Modelo: el perfil DESTACA un módulo principal, pero la captura está abierta a
// TODOS los módulos del catálogo (core.modulo_captura). Por eso devolvemos el
// catálogo completo, no los módulos de la membresía.
async function contextoCapturista(usuarioId) {
  const r = await pool.query(
    `SELECT m.id AS membresia_id, m.campana_id,
            COALESCE(c.ambito_id, m.ambito_id) AS ambito_id,  -- el ámbito sale de la CAMPAÑA (fase 1)
            m.perfil, m.rol_sistema,
            m.activo AS memb_activa, u.nombre, u.activo AS user_activo,
            c.nombre AS campana_nombre,
            pc.modulo_principal
       FROM ${SCHEMA}.membresia m
       JOIN ${SCHEMA}.usuarios u ON u.id = m.usuario_id
       LEFT JOIN ${SCHEMA}.campana c ON c.id = m.campana_id
       LEFT JOIN ${SCHEMA}.perfil_campana pc ON pc.clave = m.perfil
      WHERE m.usuario_id = $1 AND m.producto = 'campanas'
      ORDER BY m.creado_en DESC
      LIMIT 1`,
    [usuarioId]
  );
  const row = r.rows[0];
  if (!row || !row.memb_activa || !row.user_activo) return null;

  // Cliente inactivo o campaña archivada (Administración): la app de campo ya no captura.
  if (row.campana_id) {
    const p = (await pool.query(`SELECT ${SCHEMA}.usuario_permisos($1, $2) AS ctx`, [usuarioId, row.campana_id])).rows[0]?.ctx;
    if (!p?.tiene_acceso || !p.permisos?.capturar) {
      const motivo = p?.motivo || (p?.solo_lectura ? "campana_archivada" : null);
      if (motivo) return { bloqueo: MENSAJE_SIN_ACCESO[motivo] || "Sin acceso a esta campaña", motivo };
    }
  }

  // Módulos de captura que este ROL puede ver. Los de "campo" son para todos
  // (rol_minimo capturista); los de "gestion" (rutas, metas) solo si el orden del
  // rol del usuario alcanza el rol_minimo del módulo. Todo configurable en el catálogo.
  // Los que piden casilla (Defensa del voto) solo aparecen si tiene casillas asignadas.
  const cat = await pool.query(
    `SELECT clave, nombre, orden, tipo FROM ${SCHEMA}.modulos_captura_de($1, $2)`,
    [row.rol_sistema, row.membresia_id]
  );

  return {
    nombre: row.nombre,
    membresia_id: row.membresia_id,
    campana_id: row.campana_id,
    campana: row.campana_nombre,
    ambito_id: row.ambito_id,
    perfil: row.perfil,
    rol_sistema: row.rol_sistema,
    modulo_principal: row.modulo_principal || null,   // el que se destaca
    modulos: cat.rows.map((x) => x.clave),            // los permitidos por rol (compat)
    catalogo: cat.rows,                                // [{clave,nombre,orden,tipo}] para el selector
  };
}

// Contexto de captura para la CAMPAÑA ELEGIDA en el tablero (fase 1).
// La puerta de plataforma (módulo Captura dentro del tablero) manda 'x-campana-id':
// el acceso y el rol salen de core.usuario_permisos para esa campaña (membresía directa,
// de alcance de cliente o admin global), no de la membresía más reciente.
async function contextoCapturistaEnCampana(usuarioId, campanaId) {
  const p = (await pool.query(
    `SELECT ${SCHEMA}.usuario_permisos($1, $2) AS ctx,
            (SELECT nombre FROM ${SCHEMA}.usuarios WHERE id = $1) AS nombre,
            (SELECT nombre FROM ${SCHEMA}.campana WHERE id = $2) AS campana`,
    [usuarioId, campanaId])).rows[0];
  const ctx = p?.ctx;
  if (!ctx?.tiene_acceso || !ctx.permisos?.capturar) return null;
  const cat = await pool.query(
    `SELECT clave, nombre, orden, tipo FROM ${SCHEMA}.modulos_captura_de($1, $2)`,
    [ctx.rol_sistema, ctx.membresia_id ?? null]);
  return {
    nombre: p.nombre,
    membresia_id: ctx.membresia_id ?? null,
    campana_id: campanaId,
    campana: p.campana,
    ambito_id: ctx.ambito_id,
    perfil: ctx.perfil ?? null,
    rol_sistema: ctx.rol_sistema,
    modulo_principal: null,
    modulos: cat.rows.map((x) => x.clave),
    catalogo: cat.rows,
  };
}

// ───────────────────── acceso por código ─────────────────────
router.post("/acceso/codigo", async (req, res) => {
  const codigo = normalizaCodigo(req.body?.codigo);
  const pin = req.body?.pin || null;

  if (!codigo || codigo.length !== 8) {
    return res.status(400).json({ ok: false, error: "Ingresa tu código de 8 caracteres" });
  }

  try {
    const r = await pool.query(
      `SELECT m.usuario_id, m.pin_hash, m.activo AS memb_activa,
              u.id AS uid, u.usuario, u.nombre, u.rol, u.municipio_id, u.activo AS user_activo
         FROM ${SCHEMA}.membresia m
         JOIN ${SCHEMA}.usuarios u ON u.id = m.usuario_id
        WHERE m.codigo_acceso = $1`,
      [codigo]
    );
    const row = r.rows[0];
    const invalido = () =>
      res.status(401).json({ ok: false, error: "Código no válido o inactivo" });

    if (!row || !row.memb_activa || !row.user_activo) return invalido();

    // Maquinaria de PIN (inactiva mientras pin_hash sea NULL).
    if (row.pin_hash) {
      if (!pin) return res.status(401).json({ ok: false, error: "Este código requiere PIN" });
      const pinOk = await verifyPassword(String(pin), row.pin_hash);
      if (!pinOk) return res.status(401).json({ ok: false, error: "PIN incorrecto" });
    }

    // El contexto se arma antes de abrir sesión: si la campaña está archivada o el
    // cliente inactivo, no se entrega cookie.
    const capturista = await contextoCapturista(row.uid);
    if (!capturista) return invalido();
    if (capturista.bloqueo) {
      return res.status(403).json({ ok: false, error: capturista.bloqueo, motivo: capturista.motivo });
    }

    const token = emitirToken({
      id: row.uid, usuario: row.usuario, rol: row.rol, municipio_id: row.municipio_id, via: "campo",
    });
    res.cookie(COOKIE_NOMBRE, token, opcionesCookie());
    pool.query(`UPDATE ${SCHEMA}.usuarios SET ultimo_acceso = now() WHERE id = $1`, [row.uid])
      .catch(() => {});

    res.json({ ok: true, capturista });
  } catch (e) {
    console.error("✗ acceso/codigo:", e.message);
    res.status(500).json({ ok: false, error: "Error al validar el código" });
  }
});

// ───────────────────── retomar sesión ─────────────────────
router.get("/acceso/me", async (req, res) => {
  const payload = verificarToken(leerCookie(req, COOKIE_NOMBRE));
  if (!payload) return res.json({ ok: false });
  // Con campaña elegida (tablero) → contexto de esa campaña; sin ella (app de campo,
  // entrada por código) → la membresía del capturista, como siempre.
  const campanaId = parseInt(req.headers["x-campana-id"] || req.query?.campana_id, 10);
  try {
    const capturista = Number.isInteger(campanaId)
      ? await contextoCapturistaEnCampana(payload.sub, campanaId)
      : await contextoCapturista(payload.sub);
    if (!capturista) return res.json({ ok: false });
    if (capturista.bloqueo) return res.json({ ok: false, error: capturista.bloqueo, motivo: capturista.motivo });
    res.json({ ok: true, capturista, modulos: capturista.modulos });
  } catch (e) {
    console.error("✗ acceso/me:", e.message);
    res.json({ ok: false });
  }
});

// ───────────────────── salir ─────────────────────
router.post("/acceso/salir", (_req, res) => {
  res.clearCookie(COOKIE_NOMBRE, opcionesCookie());
  res.json({ ok: true });
});

export default router;
