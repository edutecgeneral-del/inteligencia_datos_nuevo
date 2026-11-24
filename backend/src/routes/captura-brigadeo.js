// routes/captura-brigadeo.js
// Captura del módulo BRIGADEO (puerta a puerta). Sigue el patrón de routes/captura.js:
// campana_id / ambito_id / membresia_id / capturista salen del CONTEXTO de sesión
// (req.contexto, req.usuario), NUNCA del body. El body solo trae lo que se captura.
//
// La geografía (sección, colonia) la deriva el TRIGGER tg_visita_deriva desde lat/lon,
// igual que las visitas semilla; aquí solo mandamos lat/lon y el trigger hace el resto.
// La marca fuera_de_alcance se calcula aquí: ¿la sección detectada está entre las
// secciones asignadas al capturista? Si tiene "todo el ámbito" (sin secciones), nunca
// está fuera de alcance.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { guardarFotoBase64 } from "../lib/fotos.js";
import { candadoCampo } from "../lib/candado.js";
import { validarRespuestas, ErrorCuestionario } from "../lib/cuestionario.js";

const router = Router();

const RESULTADOS = ["no_abrio", "rechazado", "cancelado", "efectivo"];
const OPINIONES = ["positiva", "regular", "negativa", "no_sabe"];
const MOTIVOS_NA = [
  "domicilio_habitado_sin_respuesta", "bodega_o_comercio", "acceso_restringido",
  "abandonada_deshabitada", "punto_rojo_inseguridad", "otro",
];

// Verifica que el ROL del capturista alcance el rol_minimo del módulo.
// Los módulos de campo tienen rol_minimo=capturista (abiertos a todos); los de
// gestión (rutas, metas) exigen monitor+. Consulta el catálogo, no hardcodea.
function exigeModulo(mod) {
  return async (req, res, next) => {
    try {
      const r = await pool.query(
        `SELECT (ru.orden >= rmin.orden) AS permitido
           FROM ${SCHEMA}.modulo_captura mc
           JOIN ${SCHEMA}.rol_sistema rmin ON rmin.clave = mc.rol_minimo
           JOIN ${SCHEMA}.rol_sistema ru   ON ru.clave = $1
          WHERE mc.clave = $2`,
        [req.contexto?.rol_sistema, mod]
      );
      if (!r.rows[0]?.permitido) {
        return res.status(403).json({ ok: false, error: `No tienes acceso al módulo '${mod}'` });
      }
      next();
    } catch (e) {
      console.error("✗ exigeModulo:", e.message);
      res.status(500).json({ ok: false, error: "Error al validar el módulo" });
    }
  };
}

/* Cuestionario publicado de la campaña para la app de campo (fase 8 · 8d) y «Tus datos»:
   el coordinador sale del superior asignado en el alta. */
router.get("/captura/campo/cuestionario",
  requiereAuth, requierePermiso("capturar"), exigeModulo("brigadeo"),
  async (req, res) => {
    const camp = req.contexto.campana_id;
    try {
      const [pub, cand, temas, sup] = await Promise.all([
        pool.query(`SELECT ${SCHEMA}.campo_cuestionario_publicado($1) AS p`, [camp]),
        pool.query(`SELECT id, nombre, color, es_postulante FROM ${SCHEMA}.candidato WHERE campana_id = $1 AND activo
                     ORDER BY es_postulante DESC, es_candidato DESC, orden NULLS LAST, nombre`, [camp]),
        pool.query(`SELECT id, nombre, color FROM ${SCHEMA}.tema_debate WHERE campana_id = $1 AND activo ORDER BY orden NULLS LAST, nombre`, [camp]),
        pool.query(`SELECT u.nombre FROM ${SCHEMA}.membresia m
                      JOIN ${SCHEMA}.membresia s ON s.id = m.reporta_a AND s.rol_sistema = 'coordinador'
                      JOIN ${SCHEMA}.usuarios u ON u.id = s.usuario_id
                     WHERE m.id = $1`, [req.contexto.membresia_id ?? null]),
      ]);
      const p = pub.rows[0].p;
      res.json({
        ok: true, campana_id: camp, version: p.version, publicado_en: p.publicado_en, definicion: p.definicion,
        candidato_propio: cand.rows.find((c) => c.es_postulante)?.nombre || null,
        catalogos: { candidatos: cand.rows.map(({ es_postulante, ...c }) => c), temas: temas.rows },
        tus_datos: { coordinador: sup.rows[0]?.nombre || null },
      });
    } catch (e) {
      console.error("✗ captura/campo/cuestionario:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo cargar el cuestionario" });
    }
  }
);

/* Inserta una visita de brigadeo. */
router.post("/captura/brigadeo",
  requiereAuth, requierePermiso("capturar"), exigeModulo("brigadeo"), candadoCampo("brigadeo"),
  async (req, res) => {
    const ctx = req.contexto;
    const b = req.body || {};
    const { lat, lon } = b;

    // Validaciones mínimas del flujo (el resto de coherencia lo cuida el trigger/CHECKs).
    if (Number.isNaN(parseFloat(lat)) || Number.isNaN(parseFloat(lon))) {
      return res.status(400).json({ ok: false, error: "Falta la coordenada" });
    }
    const abrio = b.abrio === true;
    // Resultado: si no abrió, es 'no_abrio'; si abrió, viene del body.
    const resultado = abrio ? b.resultado : "no_abrio";
    if (!RESULTADOS.includes(resultado)) {
      return res.status(400).json({ ok: false, error: "Resultado inválido" });
    }
    if (!abrio && b.motivo_na && !MOTIVOS_NA.includes(b.motivo_na)) {
      return res.status(400).json({ ok: false, error: "Motivo inválido" });
    }
    if (resultado === "efectivo" && b.opinion && !OPINIONES.includes(b.opinion)) {
      return res.status(400).json({ ok: false, error: "Opinión inválida" });
    }

    // Campos por rama (los que no aplican van en null → coherente con el trigger).
    const esEfectivo = resultado === "efectivo";
    const conTiempo = resultado === "cancelado" || resultado === "efectivo";

    // Cuestionario de Inteligencia de campo (fase 8 · 8d): la app manda { version, respuestas }.
    // Se validan contra ESA versión y las preguntas base llenan sus columnas por equivalencia.
    // Sin cuestionario (app anterior o cola vieja) se usan los campos de siempre.
    let conoce = esEfectivo ? (b.conoce_candidato === true) : null;
    let opinion = esEfectivo ? (b.opinion || null) : null;
    let cuest = null;
    if (esEfectivo && b.cuestionario && typeof b.cuestionario === "object") {
      try {
        const version = Number.parseInt(b.cuestionario.version, 10);
        const [d, base, cat] = await Promise.all([
          pool.query(`SELECT ${SCHEMA}.campo_cuestionario_definicion($1, $2) AS d`, [ctx.campana_id, Number.isInteger(version) ? version : -1]),
          pool.query(`SELECT clave, tipo, texto, columna_visita, opciones FROM ${SCHEMA}.campo_pregunta_base`),
          pool.query(`SELECT 'c' AS t, id::text AS id FROM ${SCHEMA}.candidato WHERE campana_id = $1
                      UNION ALL SELECT 't', id::text FROM ${SCHEMA}.tema_debate WHERE campana_id = $1`, [ctx.campana_id]),
        ]);
        const def = d.rows[0]?.d;
        if (!def) return res.status(422).json({ ok: false, error: "La versión del cuestionario no existe en esta campaña" });
        const r = validarRespuestas(def, base.rows, b.cuestionario.respuestas, {
          candidatos: new Set(cat.rows.filter((x) => x.t === "c").map((x) => x.id)),
          temas: new Set(cat.rows.filter((x) => x.t === "t").map((x) => x.id)),
        });
        cuest = { version, respuestas: r.respuestas };
        if ("conoce_candidato" in r.base) conoce = r.base.conoce_candidato;
        if ("opinion" in r.base) opinion = r.base.opinion;
      } catch (e) {
        if (e instanceof ErrorCuestionario) return res.status(422).json({ ok: false, error: e.message });
        throw e;
      }
    }

    let db = null;
    try {
      // Derivar la sección detectada para calcular fuera_de_alcance.
      const g = (await pool.query(
        `SELECT ${SCHEMA}.seccion_por_coordenada($1, $2) AS g`, [lat, lon]
      )).rows[0].g;
      const seccionDetectada = g?.seccion_id || null;

      // ¿El capturista tiene secciones asignadas? Si no, "todo el ámbito" → nunca fuera.
      const sec = await pool.query(
        `SELECT seccion_id FROM ${SCHEMA}.membresia_seccion WHERE membresia_id = $1`,
        [ctx.membresia_id]
      );
      const asignadas = sec.rows.map((r) => Number(r.seccion_id));
      const fueraDeAlcance = asignadas.length > 0 && seccionDetectada != null
        && !asignadas.includes(Number(seccionDetectada));

      // Inserción. IDs sensibles del contexto. geom/seccion_id/colonia_id/grupo_etario
      // los deriva el trigger tg_visita_deriva desde lat/lon y edad.
      // Visita y respuestas en una sola transacción.
      db = await pool.connect();
      await db.query("BEGIN");
      const ins = await db.query(
        `INSERT INTO ${SCHEMA}.campana_visita
           (campana_id, ambito_id, capturado_por, membresia_id,
            num_brigada, coordinador, lider_brigada, lat, lon,
            abrio, resultado, tiempo_dialogo, duracion_ideal,
            nombre, apellido_pat, apellido_mat, direccion, edad, telefono, correo,
            conoce_candidato, opinion, motivo_na, motivo_na_otro,
            vocero, fuera_de_alcance, fecha, valido, es_semilla, cuestionario_version)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,
                 $20,$21,$22,$23,$24,$25,$26, CURRENT_DATE, true, false, $27)
         RETURNING id`,
        [
          ctx.campana_id, ctx.ambito_id, req.usuario.id, ctx.membresia_id,
          b.num_brigada || null, b.coordinador || null,
          b.lider_brigada ? b.lider_brigada.toUpperCase().trim() : null,
          lat, lon,
          abrio, resultado,
          conTiempo && b.tiempo_dialogo !== "" && b.tiempo_dialogo != null ? Number(b.tiempo_dialogo) : null,
          esEfectivo ? (b.duracion_ideal === true) : null,
          esEfectivo ? (b.nombre || null) : null,
          esEfectivo ? (b.apellido_pat || null) : null,
          esEfectivo ? (b.apellido_mat || null) : null,
          esEfectivo ? (b.direccion || null) : null,
          esEfectivo && b.edad !== "" && b.edad != null ? Number(b.edad) : null,
          esEfectivo ? (b.telefono || null) : null,
          esEfectivo ? (b.correo || null) : null,
          conoce,
          opinion,
          !abrio ? (b.motivo_na || null) : null,
          !abrio && b.motivo_na === "otro" ? (b.motivo_na_otro || null) : null,
          b.vocero === true,
          fueraDeAlcance,
          cuest ? cuest.version : null,
        ]
      );
      const visitaId = ins.rows[0].id;
      if (cuest) {
        for (const [pregunta, valor] of Object.entries(cuest.respuestas)) {
          await db.query(
            `INSERT INTO ${SCHEMA}.campo_respuesta (visita_id, campana_id, version, pregunta, valor) VALUES ($1, $2, $3, $4, $5)`,
            [visitaId, ctx.campana_id, cuest.version, pregunta, JSON.stringify(valor)]);
        }
      }
      await db.query("COMMIT");
      db.release(); db = null;

      // Fotos (hasta 3, solo en efectivo): base64 → disco, URL en foto1/2/3.
      const cols = ["foto1", "foto2", "foto3"];
      const guardadas = [];
      (Array.isArray(b.fotos) ? b.fotos : []).slice(0, 3).forEach((dataUrl, i) => {
        const url = guardarFotoBase64(
          dataUrl, `brigadeo/${ctx.campana_id}`, `v${visitaId}_${i + 1}_${Date.now()}`
        );
        if (url) guardadas.push([cols[i], url]);
      });
      if (guardadas.length) {
        const sets = guardadas.map(([c], i) => `${c}=$${i + 2}`).join(", ");
        await pool.query(
          `UPDATE ${SCHEMA}.campana_visita SET ${sets} WHERE id=$1`,
          [visitaId, ...guardadas.map(([, u]) => u)]
        );
      }

      res.json({
        ok: true, id: visitaId,
        seccion_detectada: seccionDetectada,
        fuera_de_alcance: fueraDeAlcance,
        fotos_guardadas: guardadas.length,
      });
    } catch (e) {
      if (db) { await db.query("ROLLBACK").catch(() => {}); db.release(); }
      console.error("✗ captura brigadeo:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo guardar la visita" });
    }
  }
);

export default router;
