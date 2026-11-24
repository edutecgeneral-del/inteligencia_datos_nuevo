// routes/defensa.js
// Defensa del voto (fase 6, bloque 7a): representantes de casilla y generales.
// Un representante es un capturista con casillas asignadas desde el panel de Altas
// (una = de casilla, varias = general). Todo sale de la campaña elegida y del ámbito
// de esa campaña; nada se amarra a un ámbito, cliente o año.
//
//   GET /api/defensa/cobertura              (coordinador / admin) casillas del ámbito y quién las cubre
//   GET /api/captura/defensa/contexto        (app de campo) mis casillas
//   GET /api/captura/defensa/casillas?seccion=N  (coordinador / admin en campo) casillas de una sección
//
// Bloque 7b — incidencias de la jornada:
//   GET  /api/captura/defensa/incidencias/tipos   catálogo (tipos fijos + «Otra»)
//   GET  /api/captura/defensa/incidencias         las que reporté yo
//   POST /api/captura/defensa/incidencias         reportar (tipo, gravedad en semáforo, fotos)
//   GET  /api/defensa/incidencias[?casilla=]      tablero: resumen y lista de la campaña
//   POST /api/defensa/incidencias/:id/atender     coordinador / admin la marca como atendida
//   GET  /api/geoportal/defensa-incidencias       capa del mapa (un punto por casilla)
//
// Bloque 7c — actas de casilla y conteo rápido:
//   GET  /api/captura/defensa/boleta              opciones del acta de la campaña (por contendiente)
//   GET  /api/captura/defensa/actas               estado del acta de mis casillas
//   POST /api/captura/defensa/actas               capturar el acta (foto obligatoria + números)
//   GET  /api/defensa/actas                       conteo rápido y lista de actas
//   GET  /api/defensa/actas/:id                   detalle para verificar (foto junto a los números)
//   POST /api/defensa/actas/:id/verificar         verificada / con inconsistencia (y corrección opcional)
//   GET  /api/geoportal/defensa-actas             capa: casillas por estado de su acta
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { exigeModulo } from "../lib/modulos.js";
import { consultaCampana } from "../lib/campana.js";
import { guardarFotoBase64 } from "../lib/fotos.js";
import { candadoCampo } from "../lib/candado.js";

const router = Router();

const CAMPOS_CASILLA = `c.casilla_clave AS casilla, c.seccion, c.seccion_id, c.tipo, c.familia, c.ubicacion,
  c.domicilio, c.referencia, c.lista_nominal, c.latitud, c.longitud`;

// Cobertura de representación de la campaña (para quien da de alta: coordinador o admin).
router.get("/defensa/cobertura",
  requiereAuth, requierePermiso("dar_alta"),
  async (req, res) => {
    const campanaId = req.contexto?.campana_id;
    if (!campanaId) return res.status(400).json({ ok: false, error: "No hay campaña activa" });
    try {
      const r = await pool.query(`SELECT ${SCHEMA}.defensa_cobertura($1) AS d`, [campanaId]);
      res.json({ ok: true, ...(r.rows[0]?.d || { resumen: {}, casillas: [] }) });
    } catch (e) {
      console.error("✗ defensa cobertura:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo cargar la cobertura de representantes" });
    }
  }
);

// Casillas que me tocan el día de la jornada.
router.get("/captura/defensa/contexto",
  requiereAuth, requierePermiso("capturar"), exigeModulo("defensa"),
  async (req, res) => {
    const ctx = req.contexto;
    try {
      const r = await pool.query(
        `SELECT ${CAMPOS_CASILLA}
           FROM ${SCHEMA}.casillas_de_ambito($1) c
           JOIN ${SCHEMA}.membresia_casilla x ON x.casilla_clave = c.casilla_clave AND x.membresia_id = $2
          ORDER BY c.seccion, c.casilla_clave`,
        [ctx.ambito_id, ctx.membresia_id ?? null]);
      const n = r.rows.length;
      const sim = await pool.query(`SELECT ${SCHEMA}.defensa_simulacro($1) AS s`, [ctx.campana_id]);
      res.json({
        ok: true,
        simulacro: sim.rows[0]?.s === true,     // 7d: lo que se capture ahora es del simulacro
        tipo: n === 0 ? null : n === 1 ? "casilla" : "general",
        // Coordinadores y administradores pueden apoyar en cualquier casilla del ámbito.
        puede_elegir: ctx.permisos?.editar === true,
        casillas: r.rows,
      });
    } catch (e) {
      console.error("✗ defensa contexto:", e.message);
      res.status(500).json({ ok: false, error: "No se pudieron cargar tus casillas" });
    }
  }
);

// Casillas de una sección del ámbito (solo coordinador o superior, para apoyar en campo).
router.get("/captura/defensa/casillas",
  requiereAuth, requierePermiso("capturar"), exigeModulo("defensa"),
  async (req, res) => {
    if (req.contexto?.permisos?.editar !== true) {
      return res.status(403).json({ ok: false, error: "Solo coordinadores pueden elegir otras casillas" });
    }
    const seccion = parseInt(req.query.seccion, 10);
    if (!Number.isInteger(seccion) || seccion <= 0) {
      return res.status(400).json({ ok: false, error: "Indica un número de sección" });
    }
    try {
      const r = await pool.query(
        `SELECT ${CAMPOS_CASILLA} FROM ${SCHEMA}.casillas_de_ambito($1) c
          WHERE c.seccion = $2 ORDER BY c.casilla_clave`,
        [req.contexto.ambito_id, seccion]);
      if (!r.rows.length) return res.status(404).json({ ok: false, error: `La sección ${seccion} no es del ámbito de la campaña` });
      res.json({ ok: true, casillas: r.rows });
    } catch (e) {
      console.error("✗ defensa casillas:", e.message);
      res.status(500).json({ ok: false, error: "No se pudieron cargar las casillas" });
    }
  }
);

// ───────────────────── Incidencias de la jornada (7b) ─────────────────────
const GRAVEDADES = ["verde", "amarillo", "rojo"];
const limpia = (v, max) => (typeof v === "string" ? (v.trim().replace(/\s+/g, " ").slice(0, max) || null) : null);

router.get("/captura/defensa/incidencias/tipos",
  requiereAuth, requierePermiso("capturar"), exigeModulo("defensa"),
  async (_req, res) => {
    try {
      const r = await pool.query(
        `SELECT clave, nombre FROM ${SCHEMA}.jornada_incidencia_tipo WHERE activo ORDER BY orden, nombre`);
      res.json({ ok: true, tipos: r.rows });
    } catch (e) {
      console.error("✗ incidencias tipos:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo cargar el catálogo" });
    }
  }
);

// Las incidencias que reporté (para verlas en la app de campo).
router.get("/captura/defensa/incidencias",
  requiereAuth, requierePermiso("capturar"), exigeModulo("defensa"),
  async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT j.id, j.casilla_clave AS casilla, j.tipo, t.nombre AS tipo_nombre, j.otro_texto, j.gravedad,
                j.estado, j.ocurrida_en, cardinality(j.fotos) AS n_fotos
           FROM ${SCHEMA}.jornada_incidencia j JOIN ${SCHEMA}.jornada_incidencia_tipo t ON t.clave = j.tipo
          WHERE j.campana_id = $1 AND j.usuario_id = $2 AND j.es_prueba = ${SCHEMA}.defensa_simulacro($1)
          ORDER BY j.ocurrida_en DESC LIMIT 100`,
        [req.contexto.campana_id, req.usuario.id]);
      res.json({ ok: true, incidencias: r.rows });
    } catch (e) {
      console.error("✗ mis incidencias:", e.message);
      res.status(500).json({ ok: false, error: "No se pudieron cargar tus incidencias" });
    }
  }
);

// Reportar una incidencia. La campaña, la persona y la sección salen del contexto y de la
// casilla (nunca del cuerpo). El representante solo reporta en SUS casillas; coordinadores y
// administradores, en cualquiera del ámbito de la campaña.
router.post("/captura/defensa/incidencias",
  requiereAuth, requierePermiso("capturar"), exigeModulo("defensa"), candadoCampo("defensa"),
  async (req, res) => {
    const ctx = req.contexto;
    const b = req.body || {};
    const casilla = limpia(b.casilla_clave, 20);
    const tipo = limpia(b.tipo, 40);
    const otro = limpia(b.otro_texto, 120);
    const descripcion = limpia(b.descripcion, 1000);
    const uid = limpia(b.uid_cliente, 64);
    if (!casilla) return res.status(400).json({ ok: false, error: "Falta la casilla" });
    if (!GRAVEDADES.includes(b.gravedad)) return res.status(400).json({ ok: false, error: "Elige la gravedad (verde, amarilla o roja)" });
    if (!tipo) return res.status(400).json({ ok: false, error: "Elige qué pasó" });
    if (tipo === "otra" && (!otro || otro.length < 3)) return res.status(400).json({ ok: false, error: "Escribe qué pasó (al menos 3 letras)" });
    const lat = Number.isFinite(parseFloat(b.lat)) ? parseFloat(b.lat) : null;
    const lon = Number.isFinite(parseFloat(b.lon)) ? parseFloat(b.lon) : null;
    // Hora en que ocurrió (la del teléfono, por si se envió después sin señal): solo se acepta
    // de las últimas 48 h y no en el futuro; si no, la del servidor.
    let ocurrida = b.ocurrida_en ? new Date(b.ocurrida_en) : null;
    const ahora = Date.now();
    if (!ocurrida || Number.isNaN(ocurrida.getTime()) || ocurrida.getTime() > ahora + 5 * 60e3
        || ocurrida.getTime() < ahora - 48 * 3600e3) ocurrida = new Date(ahora);
    try {
      const t = await pool.query(
        `SELECT 1 FROM ${SCHEMA}.jornada_incidencia_tipo WHERE clave = $1 AND activo`, [tipo]);
      if (!t.rows.length) return res.status(400).json({ ok: false, error: "Tipo de incidencia inválido" });
      const c = await pool.query(
        `SELECT c.seccion_id FROM ${SCHEMA}.casillas_de_ambito($1) c
          WHERE c.casilla_clave = $2
            AND ($3::boolean OR EXISTS (SELECT 1 FROM ${SCHEMA}.membresia_casilla x
                                         WHERE x.membresia_id = $4 AND x.casilla_clave = c.casilla_clave))`,
        [ctx.ambito_id, casilla, ctx.permisos?.editar === true, ctx.membresia_id ?? null]);
      if (!c.rows.length) return res.status(403).json({ ok: false, error: "Esa casilla no es tuya o no es del ámbito de la campaña" });

      const ins = await pool.query(
        `INSERT INTO ${SCHEMA}.jornada_incidencia
           (campana_id, casilla_clave, seccion_id, tipo, otro_texto, descripcion, gravedad,
            lat, lon, ocurrida_en, membresia_id, usuario_id, uid_cliente)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)
         ON CONFLICT (campana_id, uid_cliente) WHERE uid_cliente IS NOT NULL DO NOTHING
         RETURNING id`,
        [ctx.campana_id, casilla, c.rows[0].seccion_id, tipo, tipo === "otra" ? otro : null, descripcion, b.gravedad,
         lat, lon, ocurrida.toISOString(), ctx.membresia_id ?? null, req.usuario.id, uid]);
      if (!ins.rows.length) {
        // Reenvío de la cola: ya estaba guardada.
        const ya = await pool.query(
          `SELECT id FROM ${SCHEMA}.jornada_incidencia WHERE campana_id = $1 AND uid_cliente = $2`, [ctx.campana_id, uid]);
        return res.json({ ok: true, id: ya.rows[0]?.id ?? null, duplicada: true });
      }
      const id = ins.rows[0].id;
      const urls = (Array.isArray(b.fotos) ? b.fotos : []).slice(0, 3)
        .map((dataUrl, i) => guardarFotoBase64(dataUrl, `defensa/${ctx.campana_id}`, `i${id}_${i + 1}_${Date.now()}`))
        .filter(Boolean);
      if (urls.length) {
        await pool.query(`UPDATE ${SCHEMA}.jornada_incidencia SET fotos = $2::text[] WHERE id = $1`, [id, urls]);
      }
      res.json({ ok: true, id, fotos_guardadas: urls.length });
    } catch (e) {
      console.error("✗ reportar incidencia:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo guardar la incidencia" });
    }
  }
);

// Tablero: resumen y lista de incidencias de la campaña (o de una casilla).
router.get("/defensa/incidencias",
  requiereAuth, requierePermiso("consultar"),
  async (req, res) => {
    const casilla = limpia(req.query.casilla, 20);
    try {
      const r = await pool.query(`SELECT ${SCHEMA}.defensa_incidencias($1, $2) AS d`, [req.contexto.campana_id, casilla]);
      res.json({ ok: true, puede_atender: req.contexto.permisos?.editar === true, ...(r.rows[0]?.d || {}) });
    } catch (e) {
      console.error("✗ defensa incidencias:", e.message);
      res.status(500).json({ ok: false, error: "No se pudieron cargar las incidencias" });
    }
  }
);

// Marcar como atendida (coordinador o administrador), con una nota opcional.
router.post("/defensa/incidencias/:id/atender",
  requiereAuth, requierePermiso("editar"),
  async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ ok: false, error: "Incidencia inválida" });
    try {
      const r = await pool.query(
        `UPDATE ${SCHEMA}.jornada_incidencia
            SET estado = 'atendida', atendida_en = now(), atendida_por = $3, nota_atencion = $4
          WHERE id = $1 AND campana_id = $2 AND estado = 'abierta'
          RETURNING id, estado, atendida_en`,
        [id, req.contexto.campana_id, req.usuario.id, limpia(req.body?.nota, 500)]);
      if (!r.rows.length) return res.status(404).json({ ok: false, error: "No existe en esta campaña o ya estaba atendida" });
      res.json({ ok: true, ...r.rows[0] });
    } catch (e) {
      console.error("✗ atender incidencia:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo actualizar" });
    }
  }
);

// Capa del mapa (sección «Movilización y defensa» del geoportal).
router.get("/geoportal/defensa-incidencias",
  requiereAuth, requierePermiso("consultar"),
  async (req, res) => {
    try {
      const r = await consultaCampana(req, `SELECT ${SCHEMA}.geoportal_defensa_incidencias_build($1) AS gj`, [req.contexto.ambito_id]);
      res.json(r.rows[0].gj);
    } catch (e) {
      console.error("geoportal/defensa-incidencias", e.message);
      res.status(500).json({ error: "No se pudo cargar la capa de incidencias." });
    }
  }
);

// ───────────────────── Actas y conteo rápido (7c) ─────────────────────
const MAX_VOTOS = 5000;
class ErrorActa extends Error { constructor(m, s = 400) { super(m); this.status = s; } }
const entero = (v, nombre) => {
  if (v === "" || v == null) return 0;                // casilla en blanco del acta = 0
  const n = Number(v);
  if (!Number.isInteger(n) || n < 0 || n > MAX_VOTOS) throw new ErrorActa(`${nombre}: escribe un número entero entre 0 y ${MAX_VOTOS}`);
  return n;
};
// Números del acta validados contra las opciones de la boleta de la campaña.
function numerosActa(b, opciones) {
  const ids = new Set(opciones.map((o) => String(o.id)));
  const votos = {};
  const crudo = b?.votos && typeof b.votos === "object" ? b.votos : {};
  for (const k of Object.keys(crudo)) if (!ids.has(String(k))) throw new ErrorActa("El acta trae una opción que no está en la boleta");
  for (const o of opciones) votos[o.id] = entero(crudo[o.id], o.etiqueta);
  if (b?.total_acta === "" || b?.total_acta == null) throw new ErrorActa("Falta el total de votos que dice el acta");
  return { votos, no_registrados: entero(b.no_registrados, "Candidaturas no registradas"),
           nulos: entero(b.nulos, "Votos nulos"), total_acta: entero(b.total_acta, "Total del acta") };
}
async function opcionesBoleta(campanaId) {
  return (await pool.query(
    `SELECT o.id, o.etiqueta FROM ${SCHEMA}.campana_boleta_opcion o WHERE o.campana_id = $1 ORDER BY o.id`, [campanaId])).rows;
}
const responderActa = (res, e, etiqueta) => {
  if (e instanceof ErrorActa) return res.status(e.status).json({ ok: false, error: e.message });
  console.error(`✗ ${etiqueta}:`, e.message);
  return res.status(500).json({ ok: false, error: "No se pudo completar la operación" });
};

router.get("/captura/defensa/boleta",
  requiereAuth, requierePermiso("capturar"), exigeModulo("defensa"),
  async (req, res) => {
    try {
      const r = await pool.query(`SELECT ${SCHEMA}.boleta_campana($1) AS b`, [req.contexto.campana_id]);
      res.json({ ok: true, contendientes: r.rows[0].b || [] });
    } catch (e) { responderActa(res, e, "boleta campo"); }
  }
);

// Estado del acta de mis casillas (o de las que capturé yo).
router.get("/captura/defensa/actas",
  requiereAuth, requierePermiso("capturar"), exigeModulo("defensa"),
  async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT a.casilla_clave AS casilla, a.estado, a.capturada_en, a.total_acta, a.inconsistencias
           FROM ${SCHEMA}.jornada_acta a
          WHERE a.campana_id = $1 AND a.es_prueba = ${SCHEMA}.defensa_simulacro($1)
            AND (a.usuario_id = $2 OR a.casilla_clave IN (SELECT x.casilla_clave FROM ${SCHEMA}.membresia_casilla x WHERE x.membresia_id = $3))`,
        [req.contexto.campana_id, req.usuario.id, req.contexto.membresia_id ?? null]);
      res.json({ ok: true, actas: r.rows });
    } catch (e) { responderActa(res, e, "mis actas"); }
  }
);

// Capturar el acta de una casilla: foto obligatoria y los números tal como vienen en el acta.
// Suma e inconsistencias las calcula la base. Una sola acta por casilla y campaña.
router.post("/captura/defensa/actas",
  requiereAuth, requierePermiso("capturar"), exigeModulo("defensa"), candadoCampo("defensa"),
  async (req, res) => {
    const ctx = req.contexto;
    const b = req.body || {};
    const casilla = limpia(b.casilla_clave, 20);
    const uid = limpia(b.uid_cliente, 64);
    try {
      if (!casilla) throw new ErrorActa("Falta la casilla");
      const fotos = (Array.isArray(b.fotos) ? b.fotos : []).filter((f) => typeof f === "string" && f.startsWith("data:image/"));
      if (!fotos.length) throw new ErrorActa("Falta la foto del acta");
      const opciones = await opcionesBoleta(ctx.campana_id);
      if (!opciones.length) throw new ErrorActa("La campaña aún no tiene la boleta configurada", 409);
      const n = numerosActa(b, opciones);
      const c = await pool.query(
        `SELECT c.seccion_id, c.lista_nominal FROM ${SCHEMA}.casillas_de_ambito($1) c
          WHERE c.casilla_clave = $2
            AND ($3::boolean OR EXISTS (SELECT 1 FROM ${SCHEMA}.membresia_casilla x
                                         WHERE x.membresia_id = $4 AND x.casilla_clave = c.casilla_clave))`,
        [ctx.ambito_id, casilla, ctx.permisos?.editar === true, ctx.membresia_id ?? null]);
      if (!c.rows.length) throw new ErrorActa("Esa casilla no es tuya o no es del ámbito de la campaña", 403);

      const ins = await pool.query(
        `INSERT INTO ${SCHEMA}.jornada_acta
           (campana_id, casilla_clave, seccion_id, lista_nominal, votos, no_registrados, nulos, total_acta,
            membresia_id, usuario_id, uid_cliente)
         VALUES ($1,$2,$3,$4,$5::jsonb,$6,$7,$8,$9,$10,$11)
         ON CONFLICT DO NOTHING
         RETURNING id, suma, inconsistencias`,
        [ctx.campana_id, casilla, c.rows[0].seccion_id, c.rows[0].lista_nominal, JSON.stringify(n.votos),
         n.no_registrados, n.nulos, n.total_acta, ctx.membresia_id ?? null, req.usuario.id, uid]);
      if (!ins.rows.length) {
        const ya = (await pool.query(
          `SELECT a.id, a.uid_cliente, a.capturada_en, u.nombre FROM ${SCHEMA}.jornada_acta a
             LEFT JOIN ${SCHEMA}.usuarios u ON u.id = a.usuario_id
            WHERE a.campana_id = $1 AND a.es_prueba = ${SCHEMA}.defensa_simulacro($1)
              AND (a.casilla_clave = $2 OR ($3::text IS NOT NULL AND a.uid_cliente = $3))
            ORDER BY (a.uid_cliente = $3) DESC NULLS LAST LIMIT 1`, [ctx.campana_id, casilla, uid])).rows[0];
        if (ya && uid && ya.uid_cliente === uid) return res.json({ ok: true, id: ya.id, duplicada: true });
        const hora = ya?.capturada_en ? new Date(ya.capturada_en).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", timeZone: "America/Mexico_City" }) : "";
        throw new ErrorActa(`El acta de esta casilla ya se capturó${ya?.nombre ? ` (${ya.nombre}${hora ? `, ${hora}` : ""})` : ""}. Si hay un error, avisa a tu coordinador para que la corrija.`, 409);
      }
      const { id, suma, inconsistencias } = ins.rows[0];
      const urls = fotos.slice(0, 3)
        .map((dataUrl, i) => guardarFotoBase64(dataUrl, `actas/${ctx.campana_id}`, `a${id}_${i + 1}_${Date.now()}`))
        .filter(Boolean);
      if (urls.length) await pool.query(`UPDATE ${SCHEMA}.jornada_acta SET fotos = $2::text[] WHERE id = $1`, [id, urls]);
      res.json({ ok: true, id, suma, inconsistencias, fotos_guardadas: urls.length });
    } catch (e) { responderActa(res, e, "capturar acta"); }
  }
);

// Tablero: conteo rápido y lista de actas.
router.get("/defensa/actas",
  requiereAuth, requierePermiso("consultar"),
  async (req, res) => {
    try {
      const r = await pool.query(`SELECT ${SCHEMA}.defensa_actas($1) AS d`, [req.contexto.campana_id]);
      res.json({ ok: true, puede_verificar: req.contexto.permisos?.editar === true, ...(r.rows[0]?.d || {}) });
    } catch (e) { responderActa(res, e, "conteo rápido"); }
  }
);

router.get("/defensa/actas/:id",
  requiereAuth, requierePermiso("consultar"),
  async (req, res) => {
    const id = parseInt(req.params.id, 10);
    if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ ok: false, error: "Acta inválida" });
    try {
      const r = await pool.query(`SELECT ${SCHEMA}.defensa_acta($1, $2) AS a`, [req.contexto.campana_id, id]);
      if (!r.rows[0]?.a) return res.status(404).json({ ok: false, error: "No existe en esta campaña" });
      res.json({ ok: true, puede_verificar: req.contexto.permisos?.editar === true, acta: r.rows[0].a });
    } catch (e) { responderActa(res, e, "detalle acta"); }
  }
);

// Verificar (o marcar con inconsistencia). Con `correccion` se corrigen los números tal como
// vienen en la foto; la base recalcula la suma y las inconsistencias.
router.post("/defensa/actas/:id/verificar",
  requiereAuth, requierePermiso("editar"),
  async (req, res) => {
    const id = parseInt(req.params.id, 10);
    const b = req.body || {};
    try {
      if (!Number.isInteger(id) || id <= 0) throw new ErrorActa("Acta inválida");
      if (!["verificada", "con_inconsistencia"].includes(b.estado)) throw new ErrorActa("Elige «verificada» o «con inconsistencia»");
      const nota = limpia(b.nota, 500);
      if (b.estado === "con_inconsistencia" && !nota) throw new ErrorActa("Escribe qué inconsistencia tiene el acta");
      let r;
      if (b.correccion) {
        const n = numerosActa(b.correccion, await opcionesBoleta(req.contexto.campana_id));
        r = await pool.query(
          `UPDATE ${SCHEMA}.jornada_acta
              SET votos = $3::jsonb, no_registrados = $4, nulos = $5, total_acta = $6, corregida = true,
                  estado = $7, nota = $8, verificada_por = $9, verificada_en = now()
            WHERE id = $1 AND campana_id = $2
            RETURNING id, estado, suma, inconsistencias, corregida`,
          [id, req.contexto.campana_id, JSON.stringify(n.votos), n.no_registrados, n.nulos, n.total_acta,
           b.estado, nota, req.usuario.id]);
      } else {
        r = await pool.query(
          `UPDATE ${SCHEMA}.jornada_acta SET estado = $3, nota = $4, verificada_por = $5, verificada_en = now()
            WHERE id = $1 AND campana_id = $2
            RETURNING id, estado, suma, inconsistencias, corregida`,
          [id, req.contexto.campana_id, b.estado, nota, req.usuario.id]);
      }
      if (!r.rows.length) throw new ErrorActa("No existe en esta campaña", 404);
      res.json({ ok: true, ...r.rows[0] });
    } catch (e) { responderActa(res, e, "verificar acta"); }
  }
);

router.get("/geoportal/defensa-actas",
  requiereAuth, requierePermiso("consultar"),
  async (req, res) => {
    try {
      const r = await consultaCampana(req, `SELECT ${SCHEMA}.geoportal_defensa_actas_build($1) AS gj`, [req.contexto.ambito_id]);
      res.json(r.rows[0].gj);
    } catch (e) {
      console.error("geoportal/defensa-actas", e.message);
      res.status(500).json({ error: "No se pudo cargar la capa de actas." });
    }
  }
);

export default router;
