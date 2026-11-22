// routes/captura.js
// Captura mobile-first. Genérica por módulo; primera instancia: MOVILIZACIÓN.
// Regla de oro: campana_id / ambito_id / membresia_id / capturista salen del CONTEXTO de
// sesión (req.contexto, req.usuario), NUNCA del body. El body solo trae lo que se captura.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { guardarFotoBase64 } from "../lib/fotos.js";

const router = Router();
const ESTATUS_VALIDOS = ["contactado", "transportado", "confirmado"];

// Verifica que el módulo esté habilitado en la membresía activa.
function exigeModulo(mod) {
  return (req, res, next) => {
    if (!req.contexto?.modulos?.includes(mod)) {
      return res.status(403).json({ ok: false, error: `Módulo '${mod}' no habilitado` });
    }
    next();
  };
}

/* Contexto de la JORNADA: secciones asignadas al capturista en la campaña activa.
   El front las usa para que el capturista elija su sección/casilla sin teclear nada libre. */
router.get("/captura/movilizacion/contexto",
  requiereAuth, requierePermiso("capturar"), exigeModulo("movilizacion"),
  async (req, res) => {
    const ctx = req.contexto;
    try {
      const r = await pool.query(
        `SELECT s.id AS seccion_id, s.seccion, ms.es_principal
           FROM ${SCHEMA}.membresia_seccion ms
           JOIN geo.secciones s ON s.id = ms.seccion_id
          WHERE ms.membresia_id = $1
          ORDER BY ms.es_principal DESC, s.seccion`,
        [ctx.membresia_id]
      );
      res.json({
        ok: true,
        campana_id: ctx.campana_id, ambito_id: ctx.ambito_id,
        perfil: ctx.perfil, rol_sistema: ctx.rol_sistema,
        secciones: r.rows,
      });
    } catch (e) {
      console.error("✗ captura contexto:", e.message);
      res.status(500).json({ ok: false, error: "Error al cargar el contexto" });
    }
  }
);

/* Casillas de una sección (para confirmar la casilla del votante). */
router.get("/captura/movilizacion/casillas/:seccionId",
  requiereAuth, requierePermiso("capturar"), exigeModulo("movilizacion"),
  async (req, res) => {
    try {
      const r = await pool.query(
        `SELECT c.casilla_clave, COALESCE(c.tipo_alias, c.casilla_tipo) AS tipo, c.ubicacion
           FROM geo.casilla_ubicacion c
           JOIN geo.secciones s ON s.entidad=c.entidad AND s.seccion=c.seccion
          WHERE s.id = $1
          ORDER BY c.casilla_clave`,
        [parseInt(req.params.seccionId, 10)]
      );
      res.json({ ok: true, casillas: r.rows });
    } catch (e) {
      console.error("✗ captura casillas:", e.message);
      res.status(500).json({ ok: false, error: "Error al cargar casillas" });
    }
  }
);

/* Deriva la geografía de una coordenada (sección detectada vs la del padrón). */
router.get("/captura/geo",
  requiereAuth, requierePermiso("capturar"),
  async (req, res) => {
    const lat = parseFloat(req.query.lat), lon = parseFloat(req.query.lon);
    if (Number.isNaN(lat) || Number.isNaN(lon)) {
      return res.status(400).json({ ok: false, error: "Coordenada inválida" });
    }
    try {
      const r = await pool.query(`SELECT ${SCHEMA}.seccion_por_coordenada($1, $2) AS g`, [lat, lon]);
      res.json({ ok: true, geo: r.rows[0].g });
    } catch (e) {
      console.error("✗ captura geo:", e.message);
      res.status(500).json({ ok: false, error: "Error al derivar la geografía" });
    }
  }
);

/* Inserta un punto de movilización. Contexto manda campaña/ámbito/membresía/capturista. */
router.post("/captura/movilizacion",
  requiereAuth, requierePermiso("capturar"), exigeModulo("movilizacion"),
  async (req, res) => {
    const ctx = req.contexto;
    const {
      lat, lon, captura_modo, captura_precision, estatus,
      seccion_padron, seccion_confirmada, casilla_confirmada, fotos, referencia,
    } = req.body || {};
    // Nombre o referencia opcional para reconocer a la persona en «Mis personas» (fase 6c).
    const ref = typeof referencia === "string" ? (referencia.trim().replace(/\s+/g, " ").slice(0, 80) || null) : null;

    if (Number.isNaN(parseFloat(lat)) || Number.isNaN(parseFloat(lon))) {
      return res.status(400).json({ ok: false, error: "Falta la coordenada" });
    }
    if (!ESTATUS_VALIDOS.includes(estatus)) {
      return res.status(400).json({ ok: false, error: "Estatus inválido" });
    }

    try {
      // Geografía derivada de la coordenada (sección detectada).
      const g = (await pool.query(
        `SELECT ${SCHEMA}.seccion_por_coordenada($1, $2) AS g`, [lat, lon]
      )).rows[0].g;
      const seccionDetectada = g?.seccion_id || null;
      const seccionConf = seccion_confirmada || seccionDetectada;
      const reasignado = !!(seccion_padron && seccionConf &&
        Number(seccion_padron) !== Number(seccionConf));

      // Inserción: los IDs sensibles vienen del contexto, no del body.
      const ins = await pool.query(
        `INSERT INTO ${SCHEMA}.movilizacion_punto
           (campana_id, ambito_id, capturado_por, membresia_id, estatus, lat, lon,
            captura_modo, captura_precision, seccion_padron, seccion_detectada,
            seccion_confirmada, casilla_confirmada, capturista_reasignado, valido, referencia)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,true,$15)
         RETURNING id`,
        [ctx.campana_id, ctx.ambito_id, req.usuario.id, ctx.membresia_id, estatus, lat, lon,
         captura_modo || "gps", captura_precision ?? null,
         seccion_padron || null, seccionDetectada, seccionConf,
         casilla_confirmada || null, reasignado, ref]
      );
      const puntoId = ins.rows[0].id;

      // Fotos (hasta 3): base64 → disco (local o VPS), guardo su URL en foto1/2/3.
      const cols = ["foto1", "foto2", "foto3"];
      const guardadas = [];
      (Array.isArray(fotos) ? fotos : []).slice(0, 3).forEach((dataUrl, i) => {
        const url = guardarFotoBase64(
          dataUrl, `movilizacion/${ctx.campana_id}`, `p${puntoId}_${i + 1}_${Date.now()}`
        );
        if (url) guardadas.push([cols[i], url]);
      });
      if (guardadas.length) {
        const sets = guardadas.map(([c], i) => `${c}=$${i + 2}`).join(", ");
        await pool.query(
          `UPDATE ${SCHEMA}.movilizacion_punto SET ${sets} WHERE id=$1`,
          [puntoId, ...guardadas.map(([, u]) => u)]
        );
      }

      res.json({
        ok: true, id: puntoId,
        seccion_detectada: seccionDetectada, seccion_confirmada: seccionConf,
        reasignado, fotos_guardadas: guardadas.length,
      });
    } catch (e) {
      console.error("✗ captura movilización:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo guardar el punto" });
    }
  }
);

/* Fase 6c — una persona, un registro que avanza: contactado → (transportado) → votó.
   El estatus interno «confirmado» es «Votó». El transporte es opcional. Cada capturista ve y
   avanza solo SUS personas de la campaña elegida (nunca de otra campaña ni de otro capturista). */
router.get("/captura/movilizacion/personas",
  requiereAuth, requierePermiso("capturar"), exigeModulo("movilizacion"),
  async (req, res) => {
    const ctx = req.contexto;
    const seccion = req.query.seccion_id ? Number.parseInt(req.query.seccion_id, 10) : null;
    try {
      const r = await pool.query(
        `SELECT p.id, p.estatus, p.transportado, p.casilla_confirmada AS casilla, s.seccion, p.referencia,
                p.capturado_en, p.transportado_en, p.voto_en, p.valido, p.foto1
           FROM ${SCHEMA}.movilizacion_punto p
           LEFT JOIN geo.secciones s ON s.id = p.seccion_confirmada
          WHERE p.campana_id = $1 AND p.capturado_por = $2
            AND ($3::int IS NULL OR p.seccion_confirmada = $3)
          ORDER BY (p.estatus = 'confirmado'), p.capturado_en DESC
          LIMIT 500`,
        [ctx.campana_id, req.usuario.id, Number.isInteger(seccion) ? seccion : null]);
      res.json({ ok: true, personas: r.rows });
    } catch (e) {
      console.error("✗ captura personas:", e.message);
      res.status(500).json({ ok: false, error: "No se pudieron cargar tus registros" });
    }
  }
);

const PASOS = {
  transportado: { estatus: "transportado", desde: ["contactado"] },
  voto:         { estatus: "confirmado",   desde: ["contactado", "transportado"] },
};
router.post("/captura/movilizacion/:id/avance",
  requiereAuth, requierePermiso("capturar"), exigeModulo("movilizacion"),
  async (req, res) => {
    const ctx = req.contexto;
    const id = Number.parseInt(req.params.id, 10);
    const paso = PASOS[req.body?.paso];
    if (!Number.isInteger(id)) return res.status(400).json({ ok: false, error: "Registro inválido" });
    if (!paso) return res.status(400).json({ ok: false, error: "Paso inválido" });
    try {
      const r = await pool.query(
        `UPDATE ${SCHEMA}.movilizacion_punto SET estatus = $4, actualizado_en = now()
          WHERE id = $1 AND campana_id = $2 AND capturado_por = $3 AND valido AND estatus = ANY($5::text[])
          RETURNING id, estatus, transportado, transportado_en, voto_en`,
        [id, ctx.campana_id, req.usuario.id, paso.estatus, paso.desde]);
      if (r.rows.length) return res.json({ ok: true, persona: r.rows[0] });
      const ex = await pool.query(
        `SELECT estatus, valido FROM ${SCHEMA}.movilizacion_punto WHERE id = $1 AND campana_id = $2 AND capturado_por = $3`,
        [id, ctx.campana_id, req.usuario.id]);
      if (!ex.rows.length) return res.status(404).json({ ok: false, error: "Ese registro no es tuyo o no existe" });
      if (!ex.rows[0].valido) return res.status(409).json({ ok: false, error: "El coordinador marcó este registro como no válido" });
      return res.status(409).json({ ok: false, error: ex.rows[0].estatus === "confirmado" ? "Esta persona ya votó" : "Ese paso ya está hecho" });
    } catch (e) {
      console.error("✗ captura avance:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo actualizar" });
    }
  }
);

export default router;
