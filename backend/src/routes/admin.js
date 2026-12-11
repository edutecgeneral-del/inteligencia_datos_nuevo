// routes/admin.js — Administración del tablero de Campañas (fase 5 · bloque 5a).
//
// Solo para el SUPERUSUARIO (o admin global, mismo criterio que core.usuario_permisos).
// Da de alta y edita:
//   · clientes (nombre, activo, límites de admins/coordinadores)
//   · su identidad gráfica (colores, tipografía, logo, logo del login, textura)
//   · sus campañas (ámbito existente, elección, partido de referencia, umbrales, archivo)
//   · el admin de cada campaña (usuario nuevo o uno existente del mismo cliente)
//
// Los ámbitos NO se dan de alta aquí: llevan su cartografía y se cargan en la base.
//
//   GET  /api/admin/catalogos                 ámbitos, elecciones, partidos
//   GET  /api/admin/clientes                  clientes + identidad + campañas + admins + enlaces de entrada
//   POST /api/admin/clientes                  crear cliente
//   PUT  /api/admin/clientes/:id              editar cliente
//   PUT  /api/admin/clientes/:id/identidad    guardar identidad (imágenes como data URL)
//   POST /api/admin/clientes/:id/identidad/copiar  { desde }  copia independiente de la identidad de otro cliente
//   GET  /api/admin/clientes/:id/admins       usuarios que ya administran campañas del cliente
//   POST /api/admin/campanas                  crear campaña (+ su admin)
//   PUT  /api/admin/campanas/:id              editar campaña (partido/umbrales piden confirmación)
//   POST /api/admin/campanas/:id/archivar     { modo: 'solo_lectura' | 'oculta' }
//   POST /api/admin/campanas/:id/reactivar
//   POST /api/admin/campanas/:id/admins       agregar admin (nuevo o existente)
//   POST /api/admin/membresias/:id/quitar     desactivar a un admin de una campaña
//   GET  /api/admin/superusuarios                superusuarios (acceso total)
//   POST /api/admin/superusuarios                dar de alta un superusuario (contraseña temporal)
//   POST /api/admin/superusuarios/:id/estado     activar / desactivar (nunca a sí mismo ni al último)
//   POST /api/admin/superusuarios/:id/contrasena nueva contraseña temporal
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requiereSuperusuario } from "../middleware/auth.js";
import { asignarContrasena } from "../lib/credenciales.js";
import { guardarImagenIdentidad, copiarImagenIdentidad } from "../lib/fotos.js";
import { PANEL_POR_DEFECTO } from "./campana-config.js";

const router = Router();
const soloSuper = [requiereAuth, requiereSuperusuario];

// — utilidades —
const HEX = /^#[0-9a-f]{6}$/i;
const USUARIO_VALIDO = /^[a-z0-9._-]{4,40}$/;

function entero(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isInteger(n) ? n : NaN;
}
function numero(v) {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : NaN;
}
function texto(v) {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s === "" ? null : s;
}
function fecha(v) {
  const s = texto(v);
  if (s === null) return null;
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s : "invalida";
}
class ErrorCaptura extends Error {
  constructor(mensaje, status = 422, extra = {}) { super(mensaje); this.status = status; this.extra = extra; }
}
function responderError(res, e, etiqueta) {
  if (e instanceof ErrorCaptura) return res.status(e.status).json({ ok: false, error: e.message, ...e.extra });
  if (e.code === "23505") return res.status(409).json({ ok: false, error: "Ya existe un registro con ese nombre" });
  if (e.code === "23514") return res.status(422).json({ ok: false, error: "Los datos no cumplen las reglas (revisa los umbrales)" });
  console.error(`✗ admin ${etiqueta}:`, e.message);
  return res.status(500).json({ ok: false, error: "No se pudo completar la operación" });
}
async function enTransaccion(fn) {
  const c = await pool.connect();
  try {
    await c.query("BEGIN");
    const r = await fn(c);
    await c.query("COMMIT");
    return r;
  } catch (e) {
    try { await c.query("ROLLBACK"); } catch { /* conexión cerrada */ }
    throw e;
  } finally {
    c.release();
  }
}

// ─────────────────────────────────────────────────────────── catálogos
router.get("/admin/catalogos", ...soloSuper, async (_req, res) => {
  try {
    const [ambitos, elecciones, partidos] = await Promise.all([
      pool.query(`SELECT id, nombre, nivel, entidad_cve FROM ${SCHEMA}.ambito ORDER BY nombre`),
      pool.query(
        `SELECT e.id, e.tipo, e.cargo, e.entidad, e.municipio, e.proceso_id,
                p.nombre AS proceso, p.anio, p.ambito AS ambito_proceso
           FROM ${SCHEMA}.eleccion e LEFT JOIN ${SCHEMA}.proceso_electoral p ON p.id = e.proceso_id
          ORDER BY p.anio DESC NULLS LAST, e.cargo`),
      pool.query(`SELECT siglas, nombre FROM ${SCHEMA}.partido WHERE vigente ORDER BY id`),
    ]);
    res.json({ ok: true, ambitos: ambitos.rows, elecciones: elecciones.rows, partidos: partidos.rows });
  } catch (e) { responderError(res, e, "catalogos"); }
});

// ─────────────────────────────────────────────────────────── clientes
router.get("/admin/clientes", ...soloSuper, async (_req, res) => {
  try {
    const r = await pool.query(`
      SELECT c.id, c.nombre, c.activo, c.max_admins, c.max_coordinadores, c.creado_en,
             to_jsonb(ci) - 'cliente_id' AS identidad,
             COALESCE((
               SELECT jsonb_agg(jsonb_build_object(
                        'id', ca.id, 'nombre', ca.nombre, 'ambito_id', ca.ambito_id, 'ambito', a.nombre,
                        'eleccion_id', ca.eleccion_id, 'proceso_id', ca.proceso_id, 'anio', ca.anio,
                        'fecha_eleccion', ca.fecha_eleccion, 'partido_ancla', ca.partido_ancla,
                        'etiqueta_bloque', ca.etiqueta_bloque, 'umbral_duro', ca.umbral_duro,
                        'umbral_oposicion', ca.umbral_oposicion,
                        'estado', ca.estado, 'activa', ca.activa, 'archivado_modo', ca.archivado_modo,
                        'es_semilla', ca.es_semilla,
                        'admins', COALESCE((
                          SELECT jsonb_agg(jsonb_build_object('membresia_id', m.id, 'usuario_id', u.id,
                                   'usuario', u.usuario, 'nombre', u.nombre) ORDER BY u.nombre)
                            FROM ${SCHEMA}.membresia m JOIN ${SCHEMA}.usuarios u ON u.id = m.usuario_id
                           WHERE m.campana_id = ca.id AND m.rol_sistema = 'admin_cliente'
                             AND m.activo AND m.eliminado IS NOT TRUE), '[]'::jsonb),
                        'miembros', (SELECT count(*) FROM ${SCHEMA}.membresia m
                                      WHERE m.campana_id = ca.id AND m.activo AND m.eliminado IS NOT TRUE)
                      ) ORDER BY ca.estado, ca.creado_en DESC)
                 FROM ${SCHEMA}.campana ca JOIN ${SCHEMA}.ambito a ON a.id = ca.ambito_id
                WHERE ca.cliente_id = c.id), '[]'::jsonb) AS campanas,
             -- Enlaces de entrada: uno por ámbito donde el cliente tiene campañas visibles.
             COALESCE((
               SELECT jsonb_agg(jsonb_build_object('ambito_id', e.id, 'ambito', e.nombre, 'ruta', e.ruta) ORDER BY e.nombre)
                 FROM (SELECT DISTINCT a.id, a.nombre, a.slug || '-' || c.id AS ruta
                         FROM ${SCHEMA}.campana ca JOIN ${SCHEMA}.ambito a ON a.id = ca.ambito_id
                        WHERE ca.cliente_id = c.id
                          AND NOT (ca.estado = 'archivada' AND ca.archivado_modo = 'oculta')) e
             ), '[]'::jsonb) AS enlaces
        FROM ${SCHEMA}.cliente c
        LEFT JOIN ${SCHEMA}.cliente_identidad ci ON ci.cliente_id = c.id
       ORDER BY c.activo DESC, c.nombre`);
    res.json({ ok: true, clientes: r.rows });
  } catch (e) { responderError(res, e, "clientes"); }
});

function datosCliente(b) {
  const nombre = texto(b.nombre);
  const maxA = entero(b.max_admins), maxC = entero(b.max_coordinadores);
  if (!nombre) throw new ErrorCaptura("El nombre del cliente es obligatorio");
  if (Number.isNaN(maxA) || (maxA !== null && maxA < 1)) throw new ErrorCaptura("El límite de administradores debe ser un entero mayor a 0, o vacío");
  if (Number.isNaN(maxC) || (maxC !== null && maxC < 1)) throw new ErrorCaptura("El límite de coordinadores debe ser un entero mayor a 0, o vacío");
  return { nombre, activo: b.activo !== false, maxA, maxC };
}

router.post("/admin/clientes", ...soloSuper, async (req, res) => {
  try {
    const d = datosCliente(req.body || {});
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.cliente (nombre, activo, max_admins, max_coordinadores)
       VALUES ($1, $2, $3, $4) RETURNING id`, [d.nombre, d.activo, d.maxA, d.maxC]);
    res.json({ ok: true, id: r.rows[0].id });
  } catch (e) { responderError(res, e, "crear cliente"); }
});

router.put("/admin/clientes/:id", ...soloSuper, async (req, res) => {
  try {
    const id = entero(req.params.id);
    const d = datosCliente(req.body || {});
    const r = await pool.query(
      `UPDATE ${SCHEMA}.cliente SET nombre = $2, activo = $3, max_admins = $4, max_coordinadores = $5
        WHERE id = $1 RETURNING id`, [id, d.nombre, d.activo, d.maxA, d.maxC]);
    if (!r.rows.length) throw new ErrorCaptura("Cliente no encontrado", 404);
    res.json({ ok: true, id });
  } catch (e) { responderError(res, e, "editar cliente"); }
});

// Identidad: los colores se validan como #RRGGBB; cada imagen puede venir como
//   - data URL nueva  → se guarda y reemplaza
//   - null / ""       → se quita
//   - ausente         → se conserva la actual
const IMAGENES = { logo: "logo_url", logo_login: "logo_login_url", textura: "textura_url" };
const COLORES = ["color_primario", "color_secundario", "color_acento", "color_login"];

router.put("/admin/clientes/:id/identidad", ...soloSuper, async (req, res) => {
  try {
    const id = entero(req.params.id);
    const b = req.body || {};
    const cli = await pool.query(`SELECT 1 FROM ${SCHEMA}.cliente WHERE id = $1`, [id]);
    if (!cli.rows.length) throw new ErrorCaptura("Cliente no encontrado", 404);

    const actual = (await pool.query(`SELECT * FROM ${SCHEMA}.cliente_identidad WHERE cliente_id = $1`, [id])).rows[0] || {};
    const v = {
      nombre_display: texto(b.nombre_display),
      tipografia: texto(b.tipografia),
      tipografia_url: texto(b.tipografia_url),
      activo: b.activo !== false,
    };
    for (const k of COLORES) {
      const c = texto(b[k]);
      if (c !== null && !HEX.test(c)) throw new ErrorCaptura(`El color ${k.replace("color_", "")} debe tener el formato #RRGGBB`);
      v[k] = c;
    }
    if (v.tipografia_url && !/^https:\/\//i.test(v.tipografia_url)) {
      throw new ErrorCaptura("La URL de la tipografía debe empezar con https://");
    }
    for (const [campo, columna] of Object.entries(IMAGENES)) {
      if (!(campo in b)) { v[columna] = actual[columna] ?? null; continue; }
      const dato = b[campo];
      if (dato === null || dato === "") { v[columna] = null; continue; }
      if (typeof dato === "string" && !dato.startsWith("data:")) { v[columna] = actual[columna] ?? null; continue; }
      const g = guardarImagenIdentidad(dato, `identidad/cliente_${id}`, `${campo}_${Date.now()}`);
      if (g.error) throw new ErrorCaptura(`${campo.replace("_", " ")}: ${g.error}`);
      v[columna] = g.url;
    }
    await pool.query(
      `INSERT INTO ${SCHEMA}.cliente_identidad
         (cliente_id, nombre_display, color_primario, color_secundario, color_acento, color_login,
          logo_url, logo_login_url, textura_url, tipografia, tipografia_url, activo, actualizado_en)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12, now())
       ON CONFLICT (cliente_id) DO UPDATE SET
         nombre_display = EXCLUDED.nombre_display, color_primario = EXCLUDED.color_primario,
         color_secundario = EXCLUDED.color_secundario, color_acento = EXCLUDED.color_acento,
         color_login = EXCLUDED.color_login, logo_url = EXCLUDED.logo_url,
         logo_login_url = EXCLUDED.logo_login_url, textura_url = EXCLUDED.textura_url,
         tipografia = EXCLUDED.tipografia, tipografia_url = EXCLUDED.tipografia_url,
         activo = EXCLUDED.activo, actualizado_en = now()`,
      [id, v.nombre_display, v.color_primario, v.color_secundario, v.color_acento, v.color_login,
       v.logo_url, v.logo_login_url, v.textura_url, v.tipografia, v.tipografia_url, v.activo]);
    res.json({ ok: true, identidad: v });
  } catch (e) { responderError(res, e, "identidad"); }
});

// Copia la identidad gráfica de otro cliente como identidad PROPIA de este: colores, tipografía,
// logo, logo del login y textura. Las imágenes subidas se DUPLICAN en la carpeta de este cliente,
// así que después cada uno se puede cambiar sin afectar al otro. El nombre visible no se copia
// (se conserva el de este cliente). Reemplaza la identidad que tuviera.
router.post("/admin/clientes/:id/identidad/copiar", ...soloSuper, async (req, res) => {
  try {
    const id = entero(req.params.id);
    const desde = entero(req.body?.desde);
    if (!desde || desde === id) throw new ErrorCaptura("Elige otro cliente de origen");
    const cli = await pool.query(`SELECT 1 FROM ${SCHEMA}.cliente WHERE id = $1`, [id]);
    if (!cli.rows.length) throw new ErrorCaptura("Cliente no encontrado", 404);
    const src = (await pool.query(`SELECT * FROM ${SCHEMA}.cliente_identidad WHERE cliente_id = $1`, [desde])).rows[0];
    if (!src) throw new ErrorCaptura("Ese cliente no tiene identidad gráfica propia");
    const actual = (await pool.query(`SELECT nombre_display FROM ${SCHEMA}.cliente_identidad WHERE cliente_id = $1`, [id])).rows[0];

    const sello = Date.now();
    const v = {};
    for (const [campo, columna] of Object.entries(IMAGENES)) {
      const c = copiarImagenIdentidad(src[columna], `identidad/cliente_${id}`, `${campo}_copia_${sello}`);
      if (c.error) throw new ErrorCaptura(`${campo.replace("_", " ")}: ${c.error}`);
      v[columna] = c.url;
    }
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.cliente_identidad AS ci
         (cliente_id, nombre_display, color_primario, color_secundario, color_acento, color_login,
          logo_url, logo_login_url, textura_url, tipografia, tipografia_url, activo, actualizado_en)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,true, now())
       ON CONFLICT (cliente_id) DO UPDATE SET
         color_primario = EXCLUDED.color_primario, color_secundario = EXCLUDED.color_secundario,
         color_acento = EXCLUDED.color_acento, color_login = EXCLUDED.color_login,
         logo_url = EXCLUDED.logo_url, logo_login_url = EXCLUDED.logo_login_url,
         textura_url = EXCLUDED.textura_url, tipografia = EXCLUDED.tipografia,
         tipografia_url = EXCLUDED.tipografia_url, activo = true, actualizado_en = now()
       RETURNING to_jsonb(ci.*) - 'cliente_id' AS identidad`,
      [id, actual?.nombre_display ?? null, src.color_primario, src.color_secundario, src.color_acento,
       src.color_login, v.logo_url, v.logo_login_url, v.textura_url, src.tipografia, src.tipografia_url]);
    res.json({ ok: true, identidad: r.rows[0].identidad });
  } catch (e) { responderError(res, e, "copiar identidad"); }
});

// Usuarios que ya administran alguna campaña del cliente (para reutilizarlos).
router.get("/admin/clientes/:id/admins", ...soloSuper, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT DISTINCT u.id AS usuario_id, u.usuario, u.nombre
         FROM ${SCHEMA}.membresia m
         JOIN ${SCHEMA}.campana ca ON ca.id = m.campana_id
         JOIN ${SCHEMA}.usuarios u ON u.id = m.usuario_id AND u.activo
        WHERE ca.cliente_id = $1 AND m.rol_sistema = 'admin_cliente' AND m.activo AND m.eliminado IS NOT TRUE
        ORDER BY u.nombre`, [entero(req.params.id)]);
    res.json({ ok: true, admins: r.rows });
  } catch (e) { responderError(res, e, "admins del cliente"); }
});

// ─────────────────────────────────────────────────────────── campañas
// Valida y normaliza los datos de una campaña contra los catálogos.
async function datosCampana(db, b, { ambitoId }) {
  const nombre = texto(b.nombre);
  if (!nombre) throw new ErrorCaptura("El nombre de la campaña es obligatorio");

  const amb = (await db.query(`SELECT id, entidad_cve FROM ${SCHEMA}.ambito WHERE id = $1`, [ambitoId])).rows[0];
  if (!amb) throw new ErrorCaptura("El ámbito no existe (los ámbitos se dan de alta en la base)");

  const eleccionId = entero(b.eleccion_id);
  if (!eleccionId) throw new ErrorCaptura("Elige el tipo de elección");
  const el = (await db.query(`SELECT id, entidad, proceso_id FROM ${SCHEMA}.eleccion WHERE id = $1`, [eleccionId])).rows[0];
  if (!el) throw new ErrorCaptura("La elección no existe");
  if (el.entidad != null && amb.entidad_cve != null && Number(el.entidad) !== Number(amb.entidad_cve)) {
    throw new ErrorCaptura("La elección es de otra entidad que el ámbito");
  }

  const partido = texto(b.partido_ancla)?.toUpperCase() ?? null;
  if (!partido) throw new ErrorCaptura("Elige el partido de referencia");
  const p = await db.query(`SELECT 1 FROM ${SCHEMA}.partido WHERE upper(siglas) = $1`, [partido]);
  if (!p.rows.length) throw new ErrorCaptura("Ese partido no está en el catálogo");
  const etiqueta = texto(b.etiqueta_bloque) ?? `${partido} y su coalición`;

  const ud = numero(b.umbral_duro), uo = numero(b.umbral_oposicion);
  if (ud === null || uo === null || Number.isNaN(ud) || Number.isNaN(uo)) throw new ErrorCaptura("Captura los dos umbrales");
  if (!(ud > 0 && ud <= 100 && uo >= 0 && uo < ud)) {
    throw new ErrorCaptura("Los umbrales deben estar entre 0 y 100 y el de oposición debe ser menor que el duro");
  }

  const anio = entero(b.anio);
  if (Number.isNaN(anio) || (anio !== null && (anio < 2000 || anio > 2100))) throw new ErrorCaptura("El año no es válido");
  const fe = fecha(b.fecha_eleccion);
  if (fe === "invalida") throw new ErrorCaptura("La fecha de la elección debe tener el formato AAAA-MM-DD");

  return { nombre, eleccionId, procesoId: el.proceso_id, partido, etiqueta, ud, uo, anio, fe };
}

// Límite de admins del cliente (usuarios distintos con rol admin_cliente activo).
async function validarLimiteAdmins(db, clienteId, usuarioNuevoId = null) {
  const r = await db.query(
    `SELECT c.max_admins,
            (SELECT count(DISTINCT m.usuario_id) FROM ${SCHEMA}.membresia m JOIN ${SCHEMA}.campana ca ON ca.id = m.campana_id
              WHERE ca.cliente_id = c.id AND m.rol_sistema = 'admin_cliente' AND m.activo AND m.eliminado IS NOT TRUE) AS n,
            EXISTS (SELECT 1 FROM ${SCHEMA}.membresia m JOIN ${SCHEMA}.campana ca ON ca.id = m.campana_id
              WHERE ca.cliente_id = c.id AND m.usuario_id = $2 AND m.rol_sistema = 'admin_cliente'
                AND m.activo AND m.eliminado IS NOT TRUE) AS ya_cuenta
       FROM ${SCHEMA}.cliente c WHERE c.id = $1`, [clienteId, usuarioNuevoId]);
  const x = r.rows[0];
  if (x?.max_admins != null && !x.ya_cuenta && Number(x.n) >= Number(x.max_admins)) {
    throw new ErrorCaptura(`El cliente ya tiene ${x.n} administrador(es) y su límite es ${x.max_admins}`);
  }
}

// Agrega un admin a la campaña. a = { modo:'nuevo', nombre, apellido_pat, apellido_mat, telefono, usuario }
//                                   | { modo:'existente', usuario_id }
// Devuelve { membresia_id, usuario_id, usuario, password? } (password solo si es nuevo).
async function agregarAdmin(db, campana, a) {
  if (!a || !["nuevo", "existente"].includes(a.modo)) throw new ErrorCaptura("Indica el administrador de la campaña");

  if (a.modo === "existente") {
    const uid = entero(a.usuario_id);
    const u = (await db.query(`SELECT id, usuario FROM ${SCHEMA}.usuarios WHERE id = $1 AND activo`, [uid])).rows[0];
    if (!u) throw new ErrorCaptura("Ese usuario no existe o está inactivo");
    // Solo se reutilizan admins del mismo cliente (no se mezclan clientes).
    const mismo = await db.query(
      `SELECT 1 FROM ${SCHEMA}.membresia m JOIN ${SCHEMA}.campana ca ON ca.id = m.campana_id
        WHERE m.usuario_id = $1 AND ca.cliente_id = $2 AND m.rol_sistema = 'admin_cliente' AND m.activo
          AND m.eliminado IS NOT TRUE LIMIT 1`, [uid, campana.cliente_id]);
    if (!mismo.rows.length) throw new ErrorCaptura("Solo puedes reutilizar administradores que ya administran otra campaña de este cliente");
    const ya = await db.query(
      `SELECT 1 FROM ${SCHEMA}.membresia WHERE usuario_id = $1 AND campana_id = $2 AND activo AND eliminado IS NOT TRUE`,
      [uid, campana.id]);
    if (ya.rows.length) throw new ErrorCaptura("Ese usuario ya pertenece a esta campaña");
    await validarLimiteAdmins(db, campana.cliente_id, uid);
    const m = await db.query(
      `INSERT INTO ${SCHEMA}.membresia (usuario_id, cliente_id, producto, campana_id, ambito_id, rol_sistema,
                                        activo, creado_en, codigo_acceso)
       VALUES ($1, $2, 'campanas', $3, $4, 'admin_cliente', true, now(), ${SCHEMA}.generar_codigo_acceso())
       RETURNING id`, [uid, campana.cliente_id, campana.id, campana.ambito_id]);
    await db.query(`UPDATE ${SCHEMA}.usuarios SET sistema = 'campanas' WHERE id = $1`, [uid]);
    return { membresia_id: m.rows[0].id, usuario_id: uid, usuario: u.usuario };
  }

  // nuevo
  const nombre = texto(a.nombre), apPat = texto(a.apellido_pat);
  if (!nombre || !apPat) throw new ErrorCaptura("El administrador necesita nombre y apellido paterno");
  const login = texto(a.usuario)?.toLowerCase() ?? null;
  if (login && !USUARIO_VALIDO.test(login)) {
    throw new ErrorCaptura("El usuario debe tener de 4 a 40 caracteres: letras minúsculas, números, punto, guion o guion bajo");
  }
  if (login) {
    const dup = await db.query(`SELECT 1 FROM ${SCHEMA}.usuarios WHERE lower(usuario) = $1`, [login]);
    if (dup.rows.length) throw new ErrorCaptura("Ese nombre de usuario ya está ocupado", 409);
  }
  await validarLimiteAdmins(db, campana.cliente_id);
  const r = await db.query(
    `SELECT ${SCHEMA}.alta_capturista($1,$2,$3,$4,$5,$6,$7,NULL,NULL,NULL,'admin_cliente',NULL,NULL) AS r`,
    [campana.cliente_id, campana.id, campana.ambito_id, nombre, apPat, texto(a.apellido_mat), texto(a.telefono)]);
  const salida = r.rows[0].r;
  if (!salida.ok) throw new ErrorCaptura(salida.error || "No se pudo crear el admin");
  if (login) await db.query(`UPDATE ${SCHEMA}.usuarios SET usuario = $1 WHERE id = $2`, [login, salida.usuario_id]);
  const cred = await asignarContrasena(db, salida.usuario_id);
  return { membresia_id: salida.membresia_id, usuario_id: salida.usuario_id, usuario: cred.usuario,
           password: cred.password, nombre: salida.nombre };
}

router.post("/admin/campanas", ...soloSuper, async (req, res) => {
  try {
    const b = req.body || {};
    const salida = await enTransaccion(async (db) => {
      const clienteId = entero(b.cliente_id);
      const cli = (await db.query(`SELECT id, activo FROM ${SCHEMA}.cliente WHERE id = $1`, [clienteId])).rows[0];
      if (!cli) throw new ErrorCaptura("Cliente no encontrado", 404);
      const ambitoId = entero(b.ambito_id);
      const d = await datosCampana(db, b, { ambitoId });
      const ins = await db.query(
        `INSERT INTO ${SCHEMA}.campana (cliente_id, ambito_id, proceso_id, eleccion_id, anio, nombre, fecha_eleccion,
                                        partido_ancla, etiqueta_bloque, umbral_duro, umbral_oposicion,
                                        activa, estado, es_semilla)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11, true, 'activa', false)
         RETURNING id, cliente_id, ambito_id`,
        [clienteId, ambitoId, d.procesoId, d.eleccionId, d.anio, d.nombre, d.fe, d.partido, d.etiqueta,
         d.ud, d.uo]);
      const campana = ins.rows[0];
      // Configuración base del panel de Digital (fase 5b). La ingesta no se crea aquí:
      // queda para la fase de Onclusive Social, así una campaña nueva no gasta llamadas a APIs.
      const P = PANEL_POR_DEFECTO;
      await db.query(
        `INSERT INTO ${SCHEMA}.monitoreo_config (campana_id, ambito_id, periodos, periodo_default, plataformas, umbrales, actualizacion)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6::jsonb,$7) ON CONFLICT (campana_id) DO NOTHING`,
        [campana.id, campana.ambito_id, P.periodos, P.periodo_default, JSON.stringify(P.plataformas),
         JSON.stringify(P.umbrales), P.actualizacion]);
      const admin = await agregarAdmin(db, campana, b.admin);
      return { campana_id: campana.id, admin };
    });
    res.json({ ok: true, ...salida });
  } catch (e) { responderError(res, e, "crear campaña"); }
});

router.put("/admin/campanas/:id", ...soloSuper, async (req, res) => {
  try {
    const id = entero(req.params.id);
    const b = req.body || {};
    const salida = await enTransaccion(async (db) => {
      const ca = (await db.query(`SELECT * FROM ${SCHEMA}.campana WHERE id = $1 FOR UPDATE`, [id])).rows[0];
      if (!ca) throw new ErrorCaptura("Campaña no encontrada", 404);
      // El ámbito y el cliente no se cambian: los datos capturados ya cuelgan de ellos.
      if (b.ambito_id != null && entero(b.ambito_id) !== ca.ambito_id) throw new ErrorCaptura("El ámbito de una campaña no se puede cambiar");
      if (b.cliente_id != null && entero(b.cliente_id) !== ca.cliente_id) throw new ErrorCaptura("El cliente de una campaña no se puede cambiar");
      const d = await datosCampana(db, b, { ambitoId: ca.ambito_id });

      const cambiaLectura = d.partido !== ca.partido_ancla || d.etiqueta !== ca.etiqueta_bloque
        || Number(d.ud) !== Number(ca.umbral_duro) || Number(d.uo) !== Number(ca.umbral_oposicion)
        || d.eleccionId !== ca.eleccion_id;
      if (cambiaLectura && b.confirmar_reclasificar !== true) {
        throw new ErrorCaptura(
          "Cambiar el partido, la elección o los umbrales reclasifica todas las secciones de la campaña. Confirma para continuar.",
          409, { requiere_confirmacion: true });
      }
      await db.query(
        `UPDATE ${SCHEMA}.campana SET nombre=$2, eleccion_id=$3, proceso_id=$4, anio=$5, fecha_eleccion=$6,
                partido_ancla=$7, etiqueta_bloque=$8, umbral_duro=$9, umbral_oposicion=$10
          WHERE id = $1`,
        [id, d.nombre, d.eleccionId, d.procesoId, d.anio, d.fe, d.partido, d.etiqueta, d.ud, d.uo]);
      return { reclasificada: cambiaLectura };
    });
    res.json({ ok: true, id, ...salida });
  } catch (e) { responderError(res, e, "editar campaña"); }
});

router.post("/admin/campanas/:id/archivar", ...soloSuper, async (req, res) => {
  try {
    const modo = req.body?.modo;
    if (!["solo_lectura", "oculta"].includes(modo)) throw new ErrorCaptura("Elige cómo archivarla: solo lectura u oculta");
    const r = await pool.query(
      `UPDATE ${SCHEMA}.campana SET estado = 'archivada', activa = false, archivado_modo = $2
        WHERE id = $1 RETURNING id`, [entero(req.params.id), modo]);
    if (!r.rows.length) throw new ErrorCaptura("Campaña no encontrada", 404);
    res.json({ ok: true });
  } catch (e) { responderError(res, e, "archivar"); }
});

router.post("/admin/campanas/:id/reactivar", ...soloSuper, async (req, res) => {
  try {
    const r = await pool.query(
      `UPDATE ${SCHEMA}.campana SET estado = 'activa', activa = true, archivado_modo = NULL
        WHERE id = $1 RETURNING id`, [entero(req.params.id)]);
    if (!r.rows.length) throw new ErrorCaptura("Campaña no encontrada", 404);
    res.json({ ok: true });
  } catch (e) { responderError(res, e, "reactivar"); }
});

router.post("/admin/campanas/:id/admins", ...soloSuper, async (req, res) => {
  try {
    const id = entero(req.params.id);
    const admin = await enTransaccion(async (db) => {
      const ca = (await db.query(`SELECT id, cliente_id, ambito_id FROM ${SCHEMA}.campana WHERE id = $1`, [id])).rows[0];
      if (!ca) throw new ErrorCaptura("Campaña no encontrada", 404);
      return agregarAdmin(db, ca, req.body);
    });
    res.json({ ok: true, admin });
  } catch (e) { responderError(res, e, "agregar admin"); }
});

router.post("/admin/membresias/:id/quitar", ...soloSuper, async (req, res) => {
  try {
    const id = entero(req.params.id);
    const r = await enTransaccion(async (db) => {
      const m = (await db.query(
        `SELECT id, campana_id FROM ${SCHEMA}.membresia WHERE id = $1 AND rol_sistema = 'admin_cliente' AND activo`, [id])).rows[0];
      if (!m) throw new ErrorCaptura("Ese administrador no está activo en la campaña", 404);
      const quedan = await db.query(
        `SELECT count(*)::int AS n FROM ${SCHEMA}.membresia
          WHERE campana_id = $1 AND rol_sistema = 'admin_cliente' AND activo AND eliminado IS NOT TRUE AND id <> $2`,
        [m.campana_id, id]);
      if (quedan.rows[0].n === 0) throw new ErrorCaptura("La campaña se quedaría sin administrador; agrega otro antes de quitar este");
      await db.query(`UPDATE ${SCHEMA}.membresia SET activo = false WHERE id = $1`, [id]);
      return { campana_id: m.campana_id };
    });
    res.json({ ok: true, ...r });
  } catch (e) { responderError(res, e, "quitar admin"); }
});

// ─────────────────────────────────────────────────────────── superusuarios
// Acceso total: todos los clientes, campañas, Administración y limpieza de datos de prueba.
// Mismo criterio que el resto del sistema: es_superusuario o rol global 'admin'.
const ES_SUPER = `(u.es_superusuario OR u.rol = 'admin')`;

router.get("/admin/superusuarios", ...soloSuper, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT u.id, u.usuario, u.nombre, u.email, u.activo, u.ultimo_acceso, u.creado_en, (u.id = $1) AS soy_yo
         FROM ${SCHEMA}.usuarios u WHERE ${ES_SUPER}
        ORDER BY u.activo DESC, u.nombre NULLS LAST, u.usuario`, [req.usuario.id]);
    res.json({ ok: true, superusuarios: r.rows });
  } catch (e) { responderError(res, e, "superusuarios"); }
});

router.post("/admin/superusuarios", ...soloSuper, async (req, res) => {
  try {
    const nombre = texto(req.body?.nombre);
    const login = texto(req.body?.usuario)?.toLowerCase() ?? null;
    const email = texto(req.body?.email);
    if (!nombre) throw new ErrorCaptura("Falta el nombre");
    if (!login || !USUARIO_VALIDO.test(login)) {
      throw new ErrorCaptura("El usuario debe tener de 4 a 40 caracteres: letras minúsculas, números, punto, guion o guion bajo");
    }
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ErrorCaptura("El correo no es válido");
    const salida = await enTransaccion(async (db) => {
      const dup = await db.query(`SELECT 1 FROM ${SCHEMA}.usuarios WHERE lower(usuario) = $1`, [login]);
      if (dup.rows.length) throw new ErrorCaptura("Ese nombre de usuario ya está ocupado", 409);
      const u = (await db.query(
        `INSERT INTO ${SCHEMA}.usuarios (usuario, nombre, email, password_hash, rol, es_superusuario, sistema, activo)
         VALUES ($1, $2, $3, 'PENDIENTE', 'admin', true, 'campanas', true) RETURNING id`,
        [login, nombre, email])).rows[0];
      const cred = await asignarContrasena(db, u.id);
      return { id: u.id, nombre, ...cred };
    });
    res.json({ ok: true, superusuario: salida });
  } catch (e) { responderError(res, e, "alta superusuario"); }
});

router.post("/admin/superusuarios/:id/estado", ...soloSuper, async (req, res) => {
  try {
    const id = entero(req.params.id);
    const activo = req.body?.activo;
    if (typeof activo !== "boolean") throw new ErrorCaptura("Indica si queda activo");
    if (id === req.usuario.id && !activo) throw new ErrorCaptura("No puedes desactivarte a ti mismo");
    const r = await enTransaccion(async (db) => {
      const u = (await db.query(`SELECT u.id FROM ${SCHEMA}.usuarios u WHERE u.id = $1 AND ${ES_SUPER}`, [id])).rows[0];
      if (!u) throw new ErrorCaptura("Ese superusuario no existe", 404);
      if (!activo) {
        const quedan = await db.query(
          `SELECT count(*)::int AS n FROM ${SCHEMA}.usuarios u WHERE ${ES_SUPER} AND u.activo AND u.id <> $1`, [id]);
        if (quedan.rows[0].n === 0) throw new ErrorCaptura("No puede quedarse el sistema sin superusuarios activos");
      }
      await db.query(`UPDATE ${SCHEMA}.usuarios SET activo = $2, actualizado_en = now() WHERE id = $1`, [id, activo]);
      return { id, activo };
    });
    res.json({ ok: true, ...r });
  } catch (e) { responderError(res, e, "estado superusuario"); }
});

router.post("/admin/superusuarios/:id/contrasena", ...soloSuper, async (req, res) => {
  try {
    const id = entero(req.params.id);
    const u = (await pool.query(`SELECT u.id, u.nombre FROM ${SCHEMA}.usuarios u WHERE u.id = $1 AND ${ES_SUPER} AND u.activo`, [id])).rows[0];
    if (!u) throw new ErrorCaptura("Ese superusuario no existe o está inactivo", 404);
    const cred = await asignarContrasena(pool, id);
    res.json({ ok: true, nombre: u.nombre, ...cred });
  } catch (e) { responderError(res, e, "contraseña superusuario"); }
});

export default router;
