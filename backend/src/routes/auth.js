// routes/auth.js
// Autenticación propia (sin Supabase Auth). Sigue el patrón de los demás routers:
// importa pool/SCHEMA de db.js y devuelve JSON.
//
// Rutas (se montan bajo /api):
//   POST /api/auth/login    { usuario, password }  -> cookie de sesión + datos del usuario + contexto
//   POST /api/auth/logout                          -> borra la cookie
//   GET  /api/auth/me                              -> usuario de la sesión actual + contexto
//   GET  /api/auth/contexto                        -> relee el contexto (membresías/roles) sin re-login
//   GET  /api/auth/usuarios        (admin)         -> lista de usuarios
//   POST /api/auth/usuarios        (admin)         -> alta de usuario
//   PATCH /api/auth/usuarios/:id   (admin)         -> activar/desactivar, cambiar rol o contraseña
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { hashPassword, verifyPassword } from "../auth/password.js";
import { emitirToken, COOKIE_NOMBRE, opcionesCookie } from "../auth/token.js";
import { requiereAuth, requiereRol } from "../middleware/auth.js";

const router = Router();

// Bloqueo temporal tras varios intentos fallidos, para frenar fuerza bruta.
const MAX_INTENTOS = 5;
const BLOQUEO_MINUTOS = 15;

// Lo que se expone al cliente. Nunca el hash.
const publico = (u) => ({
  id: u.id,
  usuario: u.usuario,
  nombre: u.nombre,
  email: u.email,
  rol: u.rol,
  municipio_id: u.municipio_id,
  sistema: u.sistema,
  es_superusuario: u.es_superusuario,
  activo: u.activo,
  ultimo_acceso: u.ultimo_acceso,
});

// Contexto de roles/aislamiento del usuario (cliente, campañas, ámbito, perfil, permisos).
// Resuelto en la base por core.usuario_contexto. Si algo falla, devuelve null y el front
// cae al comportamiento por 'sistema' (compatibilidad con usuarios aún sin membresías).
// Fase 1: además trae 'campanas' (core.mis_campanas): las campañas que el usuario puede
// abrir, ya expandidas (membresía directa, alcance de cliente o admin global), con su rol
// y permisos. Es la base del selector de campaña del tablero.
async function contextoDe(usuarioId) {
  try {
    const r = await pool.query(
      `SELECT ${SCHEMA}.usuario_contexto($1) AS c, ${SCHEMA}.mis_campanas($1) AS campanas`,
      [usuarioId]);
    const fila = r.rows[0];
    if (!fila?.c) return null;
    return { ...fila.c, campanas: fila.campanas ?? [] };
  } catch (err) {
    console.error("✗ contextoDe:", err.message);
    return null;
  }
}

// ───────────────────────── login ─────────────────────────
router.post("/auth/login", async (req, res) => {
  const usuario = (req.body?.usuario || "").trim();
  const password = req.body?.password || "";

  if (!usuario || !password) {
    return res.status(400).json({ ok: false, error: "Usuario y contraseña son obligatorios" });
  }

  try {
    const r = await pool.query(
      `SELECT * FROM ${SCHEMA}.usuarios WHERE lower(usuario) = lower($1)`,
      [usuario]
    );
    const u = r.rows[0];

    // Mismo mensaje para usuario inexistente y contraseña incorrecta:
    // así no se puede averiguar qué usuarios existen.
    const credencialesInvalidas = () =>
      res.status(401).json({ ok: false, error: "Usuario o contraseña incorrectos" });

    if (!u) {
      // Se verifica igual contra un hash falso para que el tiempo de respuesta
      // no delate si el usuario existe o no.
      await verifyPassword(password, "scrypt$16384$8$1$AAAA$AAAA");
      return credencialesInvalidas();
    }

    if (!u.activo) {
      return res.status(403).json({ ok: false, error: "La cuenta está desactivada" });
    }

    if (u.bloqueado_hasta && new Date(u.bloqueado_hasta) > new Date()) {
      return res.status(429).json({
        ok: false,
        error: "Demasiados intentos fallidos. Inténtalo más tarde.",
      });
    }

    const valida = await verifyPassword(password, u.password_hash);

    if (!valida) {
      const intentos = u.intentos_fallidos + 1;
      const bloquear = intentos >= MAX_INTENTOS;
      await pool.query(
        `UPDATE ${SCHEMA}.usuarios
            SET intentos_fallidos = $1,
                bloqueado_hasta   = CASE WHEN $2 THEN now() + ($3 || ' minutes')::interval ELSE bloqueado_hasta END,
                actualizado_en    = now()
          WHERE id = $4`,
        [bloquear ? 0 : intentos, bloquear, String(BLOQUEO_MINUTOS), u.id]
      );
      return credencialesInvalidas();
    }

    await pool.query(
      `UPDATE ${SCHEMA}.usuarios
          SET intentos_fallidos = 0, bloqueado_hasta = NULL,
              ultimo_acceso = now(), actualizado_en = now()
        WHERE id = $1`,
      [u.id]
    );

    const token = emitirToken(u);
    res.cookie(COOKIE_NOMBRE, token, opcionesCookie());
    res.json({ ok: true, usuario: publico(u), contexto: await contextoDe(u.id) });
  } catch (err) {
    console.error("✗ /api/auth/login:", err.message);
    res.status(500).json({ ok: false, error: "Error al iniciar sesión" });
  }
});

// ───────────────────────── logout ─────────────────────────
router.post("/auth/logout", (req, res) => {
  res.clearCookie(COOKIE_NOMBRE, { ...opcionesCookie(), maxAge: undefined });
  res.json({ ok: true });
});

// ───────────────────── sesión actual ─────────────────────
// El front la llama al cargar para saber si ya hay sesión.
router.get("/auth/me", requiereAuth, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT * FROM ${SCHEMA}.usuarios WHERE id = $1 AND activo = true`,
      [req.usuario.id]
    );
    if (!r.rows.length) {
      return res.status(401).json({ ok: false, error: "Sesión no válida" });
    }
    res.json({ ok: true, usuario: publico(r.rows[0]), contexto: await contextoDe(req.usuario.id) });
  } catch (err) {
    console.error("✗ /api/auth/me:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ───────────────────── contexto (roles) ──────────────────
// Relee las membresías/permisos del usuario sin rehacer login (p. ej. tras cambiar de campaña).
router.get("/auth/contexto", requiereAuth, async (req, res) => {
  const contexto = await contextoDe(req.usuario.id);
  if (!contexto) return res.status(500).json({ ok: false, error: "No se pudo resolver el contexto" });
  res.json({ ok: true, contexto });
});

// ─────────────── administración de usuarios ───────────────
router.get("/auth/usuarios", requiereAuth, requiereRol("admin"), async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT * FROM ${SCHEMA}.usuarios ORDER BY creado_en DESC`
    );
    res.json({ ok: true, usuarios: r.rows.map(publico) });
  } catch (err) {
    console.error("✗ GET /api/auth/usuarios:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.post("/auth/usuarios", requiereAuth, requiereRol("admin"), async (req, res) => {
  const { usuario, password, nombre = null, email = null, rol = "usuario", sistema = "gestion" } = req.body || {};

  if (!usuario || !password) {
    return res.status(400).json({ ok: false, error: "Usuario y contraseña son obligatorios" });
  }
  if (String(password).length < 10) {
    return res.status(400).json({ ok: false, error: "La contraseña debe tener al menos 10 caracteres" });
  }
  if (!["admin", "usuario"].includes(rol)) {
    return res.status(400).json({ ok: false, error: "Rol no válido" });
  }
  if (!["gestion", "campanas"].includes(sistema)) {
    return res.status(400).json({ ok: false, error: "Sistema no válido" });
  }

  try {
    const hash = await hashPassword(password);
    const municipioId = parseInt(req.body?.municipio_id, 10) || req.usuario.municipio_id || 1;
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.usuarios (usuario, nombre, email, password_hash, rol, municipio_id, sistema)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING *`,
      [usuario.trim(), nombre, email, hash, rol, municipioId, sistema]
    );
    res.status(201).json({ ok: true, usuario: publico(r.rows[0]) });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ ok: false, error: "Ese usuario o correo ya existe" });
    }
    console.error("✗ POST /api/auth/usuarios:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

router.patch("/auth/usuarios/:id", requiereAuth, requiereRol("admin"), async (req, res) => {
  const id = parseInt(req.params.id, 10);
  if (!id) return res.status(400).json({ ok: false, error: "Id no válido" });

  const { activo, rol, password, nombre, email } = req.body || {};
  const campos = [];
  const valores = [];
  let i = 1;

  if (activo !== undefined) { campos.push(`activo = $${i++}`); valores.push(!!activo); }
  if (nombre !== undefined) { campos.push(`nombre = $${i++}`); valores.push(nombre); }
  if (email !== undefined)  { campos.push(`email  = $${i++}`); valores.push(email); }

  if (rol !== undefined) {
    if (!["admin", "usuario"].includes(rol)) {
      return res.status(400).json({ ok: false, error: "Rol no válido" });
    }
    campos.push(`rol = $${i++}`); valores.push(rol);
  }

  if (password !== undefined) {
    if (String(password).length < 10) {
      return res.status(400).json({ ok: false, error: "La contraseña debe tener al menos 10 caracteres" });
    }
    campos.push(`password_hash = $${i++}`); valores.push(await hashPassword(password));
    // Al cambiar la contraseña se levanta cualquier bloqueo previo.
    campos.push(`intentos_fallidos = 0`, `bloqueado_hasta = NULL`);
  }

  if (!campos.length) {
    return res.status(400).json({ ok: false, error: "Nada que actualizar" });
  }

  // Evita que un admin se desactive o se degrade a sí mismo y deje el sistema sin admin.
  if (id === req.usuario.id && (activo === false || rol === "usuario")) {
    return res.status(400).json({ ok: false, error: "No puedes quitarte a ti mismo el acceso de administrador" });
  }

  try {
    campos.push(`actualizado_en = now()`);
    valores.push(id);
    const r = await pool.query(
      `UPDATE ${SCHEMA}.usuarios SET ${campos.join(", ")} WHERE id = $${i} RETURNING *`,
      valores
    );
    if (!r.rows.length) return res.status(404).json({ ok: false, error: "Usuario no encontrado" });
    res.json({ ok: true, usuario: publico(r.rows[0]) });
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ ok: false, error: "Ese usuario o correo ya existe" });
    }
    console.error("✗ PATCH /api/auth/usuarios:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
