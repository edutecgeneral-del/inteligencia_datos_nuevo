// routes/defensa.js
// Defensa del voto (fase 6, bloque 7a): representantes de casilla y generales.
// Un representante es un capturista con casillas asignadas desde el panel de Altas
// (una = de casilla, varias = general). Todo sale de la campaña elegida y del ámbito
// de esa campaña; nada se amarra a un ámbito, cliente o año.
//
//   GET /api/defensa/cobertura              (coordinador / admin) casillas del ámbito y quién las cubre
//   GET /api/captura/defensa/contexto        (app de campo) mis casillas
//   GET /api/captura/defensa/casillas?seccion=N  (coordinador / admin en campo) casillas de una sección
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { exigeModulo } from "../lib/modulos.js";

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
      res.json({
        ok: true,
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

export default router;
