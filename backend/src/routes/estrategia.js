// routes/estrategia.js
// Módulo Estrategia (eje 2 del Tablero Electoral).
// Capa 1: lectura del lienzo. Capa 2: guardar tarjeta + historial de versiones.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso, PERMISO_MODULOS } from "../middleware/auth.js";
import { consultaCampana } from "../lib/campana.js";

const router = Router();

// ── Fase 1 (contexto de campaña) ──────────────────────────────────────────────
// La campaña elegida llega en la cabecera 'x-campana-id'. requierePermiso valida que el
// usuario tenga acceso a ella y deja req.contexto { campana_id, ambito_id, cliente_id,
// rol_sistema, permisos }. El ámbito SIEMPRE sale de la campaña (se ignoran ?ambito= y
// ?municipio=), y las consultas corren con consultaCampana() para que las funciones SQL
// que derivan la campaña del ámbito (territorio_campana_activa) usen la elegida.
const lectura   = [requiereAuth, requierePermiso("consultar")];
const escritura = [requiereAuth, requierePermiso(PERMISO_MODULOS)];   // fase 5f: solo el admin
const configuracion = [requiereAuth, requierePermiso("configurar")];   // antes: requiereRol("admin")

// GET /api/estrategia?municipio=1  → lienzo completo (lectura, requiere sesión)
router.get("/estrategia", ...lectura, async (req, res) => {
  const municipioId = req.contexto.ambito_id;   // ámbito de la campaña elegida
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.estrategia_config($1) AS config`, [municipioId]);
    if (!r.rows.length || !r.rows[0].config) {
      return res.status(404).json({ ok: false, error: "Municipio sin configuración" });
    }
    res.json(r.rows[0].config);
  } catch (err) {
    console.error("✗ GET /api/estrategia:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// PUT /api/estrategia/:clave  → guardar contenido de una tarjeta (solo admin)
// body: { contenido: {...}, municipio?: N }
// Guarda y registra versión en una operación (core.estrategia_guardar).
router.put("/estrategia/:clave", ...configuracion, async (req, res) => {
  const clave = req.params.clave;
  const municipioId = req.contexto.ambito_id;   // ámbito de la campaña elegida
  const contenido = req.body?.contenido;

  if (contenido == null || typeof contenido !== "object" || Array.isArray(contenido)) {
    return res.status(400).json({ ok: false, error: "contenido debe ser un objeto" });
  }

  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.estrategia_guardar($1, $2, $3::jsonb, $4) AS resultado`,
      [municipioId, clave, JSON.stringify(contenido), req.usuario?.id ?? null]
    );
    const resultado = r.rows[0]?.resultado;
    if (!resultado?.ok) {
      return res.status(400).json(resultado || { ok: false, error: "No se pudo guardar" });
    }
    res.json(resultado);
  } catch (err) {
    console.error("✗ PUT /api/estrategia:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// GET /api/estrategia/:clave/versiones?municipio=1  → historial (solo admin)
router.get("/estrategia/:clave/versiones", ...configuracion, async (req, res) => {
  const clave = req.params.clave;
  try {
    const r = await consultaCampana(req,
      `SELECT v.id, v.contenido, v.creado_en,
              u.nombre AS autor_nombre, u.usuario AS autor_usuario
       FROM ${SCHEMA}.estrategia_versiones v
       JOIN ${SCHEMA}.estrategia_tarjetas t ON t.id = v.tarjeta_id
       LEFT JOIN ${SCHEMA}.usuarios u ON u.id = v.autor_id
       WHERE t.campana_id = $1 AND t.clave = $2
       ORDER BY v.creado_en DESC
       LIMIT 50`,
      [req.contexto.campana_id, clave]
    );
    res.json({ ok: true, versiones: r.rows });
  } catch (err) {
    console.error("✗ GET /api/estrategia/versiones:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ─────────────── mapa conceptual (Estrategia General) ───────────────

// GET /api/estrategia-mapa?municipio=1  → nodos, aristas y evidencias (lectura)
router.get("/estrategia-mapa", ...lectura, async (req, res) => {
  const municipioId = req.contexto.ambito_id;   // ámbito de la campaña elegida
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.estrategia_mapa_config($1) AS mapa`, [municipioId]);
    res.json(r.rows[0]?.mapa || { nodos: [], aristas: [] });
  } catch (err) {
    console.error("✗ GET /api/estrategia-mapa:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// PUT /api/estrategia-mapa/posicion  → guardar posición de un nodo (solo admin)
// body: { clave, x, y, municipio? }
router.put("/estrategia-mapa/posicion", ...configuracion, async (req, res) => {
  const { clave, x, y } = req.body || {};
  const municipioId = req.contexto.ambito_id;   // ámbito de la campaña elegida
  if (!clave || typeof x !== "number" || typeof y !== "number") {
    return res.status(400).json({ ok: false, error: "clave, x, y son obligatorios (x/y numéricos)" });
  }
  try {
    // Al mover, deja de ser posición semilla (ya es decisión del equipo).
    await consultaCampana(req,
      `INSERT INTO ${SCHEMA}.estrategia_nodos_pos (municipio_id, campana_id, clave, x, y, es_semilla, actualizado_en)
       VALUES ($1, $2, $3, $4, $5, false, now())
       ON CONFLICT (campana_id, clave) DO UPDATE
         SET x = EXCLUDED.x, y = EXCLUDED.y, es_semilla = false, actualizado_en = now()`,
      [municipioId, req.contexto.campana_id, clave, x, y]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error("✗ PUT /api/estrategia-mapa/posicion:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ─────────────── mapa coroplético de Relato Territorial ───────────────

// GET /api/estrategia/relato-mapa?municipio=1  → GeoJSON de secciones con tipo de votante
router.get("/estrategia/relato-mapa", ...lectura, async (req, res) => {
  const municipioId = req.contexto.ambito_id;   // ámbito de la campaña elegida
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.estrategia_relato_mapa($1) AS mapa`, [municipioId]);
    res.json(r.rows[0]?.mapa || { type: "FeatureCollection", features: [] });
  } catch (err) {
    console.error("✗ GET /api/estrategia/relato-mapa:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ─────────────── relato por sección (fase 5 · bloque 5c) ───────────────
// Lo redacta el admin de la campaña (PERMISO_MODULOS, fase 5f).
// Un relato vacío borra el de la sección. Al guardar deja de contar como ejemplo.
const TIPOS_VOTANTE = ["duro", "blando", "oposicion"];
const MAX_RELATO = 2000;
function textoRelato(v) {
  if (v === null || v === undefined) return "";
  return String(v).replace(/\r\n/g, "\n").trim();
}

// PUT /api/estrategia/relato/:seccion_id   { relato }
router.put("/estrategia/relato/:seccion_id", ...escritura, async (req, res) => {
  const seccionId = Number.parseInt(req.params.seccion_id, 10);
  const relato = textoRelato(req.body?.relato);
  if (!Number.isInteger(seccionId)) return res.status(422).json({ ok: false, error: "Sección inválida" });
  if (relato.length > MAX_RELATO) return res.status(422).json({ ok: false, error: `El relato no puede pasar de ${MAX_RELATO} caracteres` });
  const { ambito_id: ambito, campana_id: campana } = req.contexto;
  try {
    const dentro = await pool.query(
      `SELECT 1 FROM ${SCHEMA}.secciones_de_ambito($1) WHERE seccion_id = $2`, [ambito, seccionId]);
    if (!dentro.rows.length) return res.status(422).json({ ok: false, error: "Esa sección no es del ámbito de la campaña" });
    if (!relato) {
      await pool.query(
        `DELETE FROM ${SCHEMA}.estrategia_relato_seccion WHERE campana_id = $1 AND seccion_id = $2`, [campana, seccionId]);
      return res.json({ ok: true, borrado: true });
    }
    await pool.query(
      `INSERT INTO ${SCHEMA}.estrategia_relato_seccion
         (municipio_id, seccion_id, campana_id, relato, es_semilla, actualizado_por, actualizado_en)
       VALUES ($1, $2, $3, $4, false, $5, now())
       ON CONFLICT (campana_id, seccion_id) DO UPDATE SET
         relato = EXCLUDED.relato, es_semilla = false,
         actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()`,
      [ambito, seccionId, campana, relato, req.usuario.id]);
    res.json({ ok: true });
  } catch (err) {
    console.error("✗ PUT /api/estrategia/relato:", err.message);
    res.status(500).json({ ok: false, error: "No se pudo guardar el relato" });
  }
});

// POST /api/estrategia/relato/bloque   { tipo: duro|blando|oposicion, relato }
// Aplica el texto a las secciones de ese tipo (según la lectura electoral de la campaña)
// que todavía NO tienen relato. No toca las que ya tienen uno, ni las de ejemplo.
router.post("/estrategia/relato/bloque", ...escritura, async (req, res) => {
  const tipo = req.body?.tipo;
  const relato = textoRelato(req.body?.relato);
  if (!TIPOS_VOTANTE.includes(tipo)) return res.status(422).json({ ok: false, error: "Elige el tipo de votante" });
  if (!relato) return res.status(422).json({ ok: false, error: "Escribe el relato que se va a aplicar" });
  if (relato.length > MAX_RELATO) return res.status(422).json({ ok: false, error: `El relato no puede pasar de ${MAX_RELATO} caracteres` });
  const { ambito_id: ambito, campana_id: campana } = req.contexto;
  try {
    const r = await consultaCampana(req,
      `WITH lect AS (SELECT ${SCHEMA}.lectura_electoral_campana($1) AS l)
       INSERT INTO ${SCHEMA}.estrategia_relato_seccion
         (municipio_id, seccion_id, campana_id, relato, es_semilla, actualizado_por, actualizado_en)
       SELECT $1, s.id, $2, $3, false, $4, now()
         FROM geo.secciones_vigentes s
         JOIN ${SCHEMA}.secciones_de_ambito($1) sa ON sa.seccion_id = s.id
        WHERE ((SELECT l FROM lect) -> (s.seccion::text) ->> 'clasificacion') = $5
          AND NOT EXISTS (SELECT 1 FROM ${SCHEMA}.estrategia_relato_seccion r
                           WHERE r.campana_id = $2 AND r.seccion_id = s.id AND btrim(coalesce(r.relato, '')) <> '')
       ON CONFLICT (campana_id, seccion_id) DO UPDATE SET
         relato = EXCLUDED.relato, es_semilla = false,
         actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()
       RETURNING seccion_id`,
      [ambito, campana, relato, req.usuario.id, tipo]);
    res.json({ ok: true, aplicadas: r.rowCount });
  } catch (err) {
    console.error("✗ POST /api/estrategia/relato/bloque:", err.message);
    res.status(500).json({ ok: false, error: "No se pudo aplicar el relato" });
  }
});

export default router;
