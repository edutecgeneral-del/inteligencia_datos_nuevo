// routes/onclusive.js — Conexión con Onclusive Social y criterios de búsqueda (Onclusive · O1).
//
// La ingesta corre en el VPS (ingesta/monitoreo/onclusive.py, llamado por el orquestador): trae las
// menciones del espacio de trabajo a la bandeja y el clasificador las asigna a cada candidato con
// sus criterios. Aquí se configura todo eso por CAMPAÑA (cabecera x-campana-id):
//
//   GET  /api/campana-config/onclusive                 estado de la conexión (sin contraseña)
//   POST /api/campana-config/onclusive/probar          prueba usuario y contraseña; lista espacios
//   PUT  /api/campana-config/onclusive                 guarda la conexión (contraseña cifrada)
//   POST /api/campana-config/onclusive/traer-ahora     adelanta la siguiente corrida
//   GET  /api/campana-config/candidatos/:id/criterio   criterios de búsqueda del candidato
//   PUT  /api/campana-config/candidatos/:id/criterio   guarda los criterios y manda a revisar lo descartado
//   POST /api/campana-config/candidatos/:id/criterio/probar   ¿este texto sería del candidato?
//
// Leer pide 'consultar' (sin superusuario solo se ve el estado, no la cuenta ni el usuario).
// La conexión la cambia solo el superusuario; los criterios, 'configurar' (administrador y superusuario).
// La contraseña se cifra en la base con ONCLUSIVE_CLAVE (.env del backend y de la ingesta).
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso, requiereSuperusuario } from "../middleware/auth.js";
import { esSuperusuario } from "../lib/roles.js";

const router = Router();
const lectura = [requiereAuth, requierePermiso("consultar")];
const config = [requiereAuth, requierePermiso("configurar")];
// La conexión (cuenta, usuario y contraseña de Onclusive) solo la maneja el superusuario.
const conexion = [requiereAuth, requierePermiso("consultar"), requiereSuperusuario];

export const FRECUENCIAS = [
  { min: 60, etiqueta: "Cada hora" }, { min: 180, etiqueta: "Cada 3 horas" },
  { min: 360, etiqueta: "Cada 6 horas" }, { min: 720, etiqueta: "Cada 12 horas" },
  { min: 1440, etiqueta: "Una vez al día" },
];
const CLIENTE = /^[A-Za-z0-9_-]{1,40}$/;
const API = (cliente) => `https://social.digimind.com/d/${cliente}/api`;

class ErrorConfig extends Error {
  constructor(m, status = 422) { super(m); this.status = status; }
}
const clave = () => process.env.ONCLUSIVE_CLAVE || "";
function fallar(res, e, etiqueta) {
  if (e instanceof ErrorConfig) return res.status(e.status).json({ ok: false, error: e.message });
  console.error(`✗ onclusive ${etiqueta}:`, e.message);
  return res.status(500).json({ ok: false, error: "No se pudo completar la operación" });
}
const txt = (v, max = 200) => {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  return s ? s.slice(0, max) : null;
};

// Lista los espacios de trabajo de la cuenta: sirve para probar la conexión.
export async function espaciosOnclusive(cliente, usuario, contrasena, pedir = fetch) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await pedir(`${API(cliente)}/topic/`, {
      headers: { Accept: "application/json", Authorization: "Basic " + Buffer.from(`${usuario}:${contrasena}`).toString("base64") },
      signal: ctl.signal,
    });
    if (r.status === 401 || r.status === 403) throw new ErrorConfig("Onclusive rechazó el usuario o la contraseña (o la cuenta no tiene acceso a la API)");
    if (r.status === 404) throw new ErrorConfig("Onclusive no reconoce ese código de cliente");
    if (!r.ok) throw new ErrorConfig(`Onclusive respondió con error ${r.status}`, 502);
    const d = await r.json();
    return (d.topic || []).map((x) => ({ id: Number(x.id), nombre: String(x.name || `Espacio ${x.id}`) }));
  } catch (e) {
    if (e instanceof ErrorConfig) throw e;
    throw new ErrorConfig(e.name === "AbortError" ? "Onclusive no respondió a tiempo" : "No se pudo conectar con Onclusive", 502);
  } finally { clearTimeout(t); }
}

// ─────────────────────────────────────────────────────────── conexión
router.get("/campana-config/onclusive", ...lectura, async (req, res) => {
  const camp = req.contexto.campana_id;
  try {
    const [c, n] = await Promise.all([
      pool.query(
        `SELECT activo, cliente_codigo, usuario, topic_id, topic_nombre, frecuencia_min, desde,
                ultima_fecha_traida, ultima_corrida, proxima_corrida, ultima_ok, ultimo_mensaje, actualizado_en
           FROM ${SCHEMA}.onclusive_config WHERE campana_id = $1`, [camp]),
      pool.query(
        `SELECT (SELECT count(*) FROM ${SCHEMA}.mencion_candidato m
                  WHERE m.campana_id = $1 AND m.fuente_id = (SELECT id FROM ${SCHEMA}.fuentes WHERE clave = 'onclusive'))::int AS clasificadas,
                (SELECT count(*) FROM ${SCHEMA}.mencion_cruda m
                  WHERE m.campana_id = $1 AND m.estado = 'pendiente'
                    AND m.fuente_id = (SELECT id FROM ${SCHEMA}.fuentes WHERE clave = 'onclusive'))::int AS en_bandeja,
                (SELECT count(*) FROM ${SCHEMA}.candidato c
                  WHERE c.campana_id = $1 AND c.activo AND c.es_candidato
                    AND NOT EXISTS (SELECT 1 FROM ${SCHEMA}.candidato_criterio k WHERE k.candidato_id = c.id AND k.activo
                                     AND cardinality(k.nombres) > 0))::int AS sin_criterio`, [camp]),
    ]);
    const superu = esSuperusuario(req.contexto);
    let conexion = c.rows[0] ? { ...c.rows[0], tiene_contrasena: true } : null;
    if (conexion && !superu) {   // los demás ven el estado, no la cuenta ni el usuario
      const { cliente_codigo, usuario, tiene_contrasena, ...estado } = conexion;
      conexion = estado;
    }
    res.json({
      ok: true,
      conexion,
      resumen: n.rows[0],
      clave_servidor: !!clave(),
      frecuencias: FRECUENCIAS,
      puede_configurar: superu,
    });
  } catch (e) { fallar(res, e, "lectura"); }
});

// Contraseña para probar: la que se escribió o, si se deja vacía, la guardada (mismo cliente y usuario).
async function contrasenaPara(camp, b) {
  const escrita = txt(b.contrasena, 200);
  if (escrita) return escrita;
  if (!clave()) throw new ErrorConfig("El servidor no tiene ONCLUSIVE_CLAVE en su .env", 500);
  const r = await pool.query(
    `SELECT extensions.pgp_sym_decrypt(contrasena, $2) AS p FROM ${SCHEMA}.onclusive_config
      WHERE campana_id = $1 AND cliente_codigo = $3 AND usuario = $4`, [camp, clave(), b.cliente_codigo, b.usuario]);
  if (!r.rows[0]) throw new ErrorConfig("Escribe la contraseña");
  return r.rows[0].p;
}
function datosBase(b) {
  const cliente_codigo = txt(b.cliente_codigo, 40);
  if (!cliente_codigo || !CLIENTE.test(cliente_codigo)) throw new ErrorConfig("El código de cliente solo lleva letras, números, guion o guion bajo (p. ej. hc1)");
  const usuario = txt(b.usuario, 160);
  if (!usuario) throw new ErrorConfig("Escribe el usuario (correo) de Onclusive");
  return { cliente_codigo, usuario };
}

router.post("/campana-config/onclusive/probar", ...conexion, async (req, res) => {
  try {
    const b = { ...(req.body || {}), ...datosBase(req.body || {}) };
    const espacios = await espaciosOnclusive(b.cliente_codigo, b.usuario, await contrasenaPara(req.contexto.campana_id, b));
    res.json({ ok: true, espacios });
  } catch (e) { fallar(res, e, "probar"); }
});

router.put("/campana-config/onclusive", ...conexion, async (req, res) => {
  const camp = req.contexto.campana_id;
  const b = req.body || {};
  try {
    if (!clave()) throw new ErrorConfig("El servidor no tiene ONCLUSIVE_CLAVE en su .env: pídela a quien administra el VPS", 500);
    const { cliente_codigo, usuario } = datosBase(b);
    const topic_id = b.topic_id === "" || b.topic_id == null ? null : Number(b.topic_id);
    if (topic_id !== null && !Number.isInteger(topic_id)) throw new ErrorConfig("Espacio de trabajo inválido");
    const frecuencia_min = Number(b.frecuencia_min ?? 360);
    if (!FRECUENCIAS.some((f) => f.min === frecuencia_min)) throw new ErrorConfig("Frecuencia inválida");
    const desde = b.desde ? String(b.desde) : null;
    if (desde && !/^\d{4}-\d{2}-\d{2}$/.test(desde)) throw new ErrorConfig("Fecha de inicio inválida");
    const activo = b.activo === true;
    if (activo && !topic_id) throw new ErrorConfig("Elige el espacio de trabajo antes de activar la conexión");
    const nueva = txt(b.contrasena, 200);
    const previa = await pool.query(`SELECT cliente_codigo, usuario, topic_id, activo FROM ${SCHEMA}.onclusive_config WHERE campana_id = $1`, [camp]);
    const p = previa.rows[0];
    if (!nueva && (!p || p.cliente_codigo !== cliente_codigo || p.usuario !== usuario)) throw new ErrorConfig("Escribe la contraseña");
    // Antes de guardar, confirmar que la cuenta entra y que el espacio existe.
    const espacios = await espaciosOnclusive(cliente_codigo, usuario, nueva || await contrasenaPara(camp, { cliente_codigo, usuario }));
    const esp = topic_id ? espacios.find((x) => x.id === topic_id) : null;
    if (topic_id && !esp) throw new ErrorConfig("Ese espacio de trabajo no está en la cuenta");
    // Correr pronto si se activa o cambia el espacio.
    const adelantar = activo && (!p || !p.activo || p.topic_id !== topic_id);
    await pool.query(
      `INSERT INTO ${SCHEMA}.onclusive_config
         (campana_id, activo, cliente_codigo, usuario, contrasena, topic_id, topic_nombre, frecuencia_min, desde,
          proxima_corrida, actualizado_por, actualizado_en)
       VALUES ($1, $2, $3, $4,
               -- sin contraseña nueva se conserva la guardada (también en la fila propuesta: es NOT NULL)
               coalesce(extensions.pgp_sym_encrypt($5, $6), (SELECT o.contrasena FROM ${SCHEMA}.onclusive_config o WHERE o.campana_id = $1)),
               $7, $8, $9, $10, CASE WHEN $11 THEN now() END, $12, now())
       ON CONFLICT (campana_id) DO UPDATE SET
         activo = EXCLUDED.activo, cliente_codigo = EXCLUDED.cliente_codigo, usuario = EXCLUDED.usuario,
         contrasena = EXCLUDED.contrasena,
         topic_id = EXCLUDED.topic_id, topic_nombre = EXCLUDED.topic_nombre, frecuencia_min = EXCLUDED.frecuencia_min,
         desde = EXCLUDED.desde,
         -- Si cambia el espacio o se adelanta la fecha de inicio, se vuelve a traer desde el inicio
         -- (lo que ya estaba no se duplica). Nunca antes de inicio_consulta: lo cuida la ingesta.
         ultima_fecha_traida = CASE WHEN EXCLUDED.topic_id IS DISTINCT FROM ${SCHEMA}.onclusive_config.topic_id
                                      OR EXCLUDED.desde < coalesce(${SCHEMA}.onclusive_config.desde, EXCLUDED.desde)
                                    THEN NULL ELSE ${SCHEMA}.onclusive_config.ultima_fecha_traida END,
         x_ultima_fecha = CASE WHEN EXCLUDED.topic_id IS DISTINCT FROM ${SCHEMA}.onclusive_config.topic_id
                                 OR EXCLUDED.desde < coalesce(${SCHEMA}.onclusive_config.desde, EXCLUDED.desde)
                               THEN NULL ELSE ${SCHEMA}.onclusive_config.x_ultima_fecha END,
         proxima_corrida = CASE WHEN $11 THEN now() ELSE ${SCHEMA}.onclusive_config.proxima_corrida END,
         actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()`,
      [camp, activo, cliente_codigo, usuario, nueva, clave(), topic_id, esp?.nombre || null, frecuencia_min, desde,
       adelantar, req.usuario.id]);
    res.json({ ok: true, espacios });
  } catch (e) { fallar(res, e, "guardar"); }
});

router.post("/campana-config/onclusive/traer-ahora", ...conexion, async (req, res) => {
  try {
    const r = await pool.query(
      `UPDATE ${SCHEMA}.onclusive_config SET proxima_corrida = now() WHERE campana_id = $1 AND activo RETURNING 1`,
      [req.contexto.campana_id]);
    if (!r.rows.length) throw new ErrorConfig("La conexión no está activa");
    res.json({ ok: true });
  } catch (e) { fallar(res, e, "traer ahora"); }
});

// ─────────────────────────────────────────────────────────── criterios
const LISTAS = ["nombres", "contexto", "lugar", "exclusiones"];
function datosCriterio(b) {
  const lista = (v) => {
    const crudos = Array.isArray(v) ? v : String(v || "").split(/\n/);
    return [...new Set(crudos.map((t) => txt(t, 80)).filter(Boolean))];
  };
  const d = Object.fromEntries(LISTAS.map((k) => [k, lista(b[k])]));
  for (const k of LISTAS) if (d[k].length > 60) throw new ErrorConfig("Máximo 60 términos por lista");
  if (!d.nombres.length) throw new ErrorConfig("Escribe al menos un nombre (o usuario @) del candidato");
  const proximidad = Number(b.proximidad ?? 5);
  if (!Number.isInteger(proximidad) || proximidad < 1 || proximidad > 30) throw new ErrorConfig("La cercanía va de 1 a 30 palabras");
  d.proximidad = proximidad;
  d.requiere_contexto = b.requiere_contexto === true && d.contexto.length > 0;
  d.requiere_lugar = b.requiere_lugar === true && d.lugar.length > 0;
  d.activo = b.activo !== false;
  return d;
}
async function candidatoDe(id, camp) {
  const r = await pool.query(`SELECT id, nombre FROM ${SCHEMA}.candidato WHERE id = $1 AND campana_id = $2`, [Number(id), camp]);
  if (!r.rows[0]) throw new ErrorConfig("Ese candidato no es de esta campaña", 404);
  return r.rows[0];
}

router.get("/campana-config/candidatos/:id/criterio", ...lectura, async (req, res) => {
  try {
    const c = await candidatoDe(req.params.id, req.contexto.campana_id);
    const r = await pool.query(
      `SELECT nombres, contexto, lugar, exclusiones, proximidad, requiere_contexto, requiere_lugar, activo, actualizado_en
         FROM ${SCHEMA}.candidato_criterio WHERE candidato_id = $1`, [c.id]);
    res.json({ ok: true, candidato: c, criterio: r.rows[0] || null });
  } catch (e) { fallar(res, e, "leer criterio"); }
});

router.put("/campana-config/candidatos/:id/criterio", ...config, async (req, res) => {
  try {
    const camp = req.contexto.campana_id;
    const c = await candidatoDe(req.params.id, camp);
    const d = datosCriterio(req.body || {});
    await pool.query(
      `INSERT INTO ${SCHEMA}.candidato_criterio
         (candidato_id, campana_id, nombres, contexto, lugar, exclusiones, proximidad, requiere_contexto, requiere_lugar, activo, actualizado_en)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10, now())
       ON CONFLICT (candidato_id) DO UPDATE SET nombres = EXCLUDED.nombres, contexto = EXCLUDED.contexto,
         lugar = EXCLUDED.lugar, exclusiones = EXCLUDED.exclusiones, proximidad = EXCLUDED.proximidad,
         requiere_contexto = EXCLUDED.requiere_contexto, requiere_lugar = EXCLUDED.requiere_lugar,
         activo = EXCLUDED.activo, actualizado_en = now()`,
      [c.id, camp, d.nombres, d.contexto, d.lugar, d.exclusiones, d.proximidad, d.requiere_contexto, d.requiere_lugar, d.activo]);
    // Reclasificar: lo descartado de la campaña vuelve a la bandeja y el orquestador lo revisa
    // otra vez con los criterios de todos sus candidatos (en su siguiente vuelta, ~5 min).
    const rq = await pool.query(
      `UPDATE ${SCHEMA}.mencion_cruda SET estado = 'pendiente', clasificado_en = NULL
        WHERE campana_id = $1 AND estado = 'descartado'`, [camp]);
    res.json({ ok: true, a_revisar: rq.rowCount });
  } catch (e) { fallar(res, e, "guardar criterio"); }
});

// Prueba un texto contra los criterios escritos (aunque no se hayan guardado).
const MOTIVOS = {
  excluido: "tiene una palabra excluida", sin_nombre: "no aparece ningún nombre",
  contexto_lejano: "ninguna palabra de contexto está cerca del nombre", sin_lugar: "no aparece ningún lugar",
};
router.post("/campana-config/candidatos/:id/criterio/probar", ...lectura, async (req, res) => {
  try {
    const camp = req.contexto.campana_id;
    const c = await candidatoDe(req.params.id, camp);
    const texto = txt(req.body?.texto, 5000);
    if (!texto) throw new ErrorConfig("Escribe o pega un texto para probar");
    const d = datosCriterio(req.body || {});
    const r = await pool.query(
      `SELECT ${SCHEMA}.criterio_cumple($1, ROW(0, $2, $3, $4::text[], $5::text[], $6::text[], $7::text[], $8, $9, $10,
               'México', 'español', true, now())::${SCHEMA}.candidato_criterio) AS r`,
      [texto, c.id, camp, d.nombres, d.contexto, d.lugar, d.exclusiones, d.proximidad, d.requiere_contexto, d.requiere_lugar]);
    const x = r.rows[0].r;
    res.json({ ok: true, cumple: x.cumple === true, motivo: x.cumple ? null : (MOTIVOS[x.motivo] || x.motivo), termino: x.termino || null });
  } catch (e) { fallar(res, e, "probar criterio"); }
});

export default router;
