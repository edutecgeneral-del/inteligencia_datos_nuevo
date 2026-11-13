// routes/estrategia.js
// Módulo Estrategia (eje 2 del Tablero Electoral).
// Capa 1: lectura del lienzo. Capa 2: guardar tarjeta + historial de versiones.
import { Router } from "express";
import { SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { consultaCampana } from "../lib/campana.js";

const router = Router();

// ── Fase 1 (contexto de campaña) ──────────────────────────────────────────────
// La campaña elegida llega en la cabecera 'x-campana-id'. requierePermiso valida que el
// usuario tenga acceso a ella y deja req.contexto { campana_id, ambito_id, cliente_id,
// rol_sistema, permisos }. El ámbito SIEMPRE sale de la campaña (se ignoran ?ambito= y
// ?municipio=), y las consultas corren con consultaCampana() para que las funciones SQL
// que derivan la campaña del ámbito (territorio_campana_activa) usen la elegida.
const lectura   = [requiereAuth, requierePermiso("consultar")];
const escritura = [requiereAuth, requierePermiso("editar")];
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
  const municipioId = req.contexto.ambito_id;   // ámbito de la campaña elegida
  try {
    const r = await consultaCampana(req,
      `SELECT v.id, v.contenido, v.creado_en,
              u.nombre AS autor_nombre, u.usuario AS autor_usuario
       FROM ${SCHEMA}.estrategia_versiones v
       JOIN ${SCHEMA}.estrategia_tarjetas t ON t.id = v.tarjeta_id
       LEFT JOIN ${SCHEMA}.usuarios u ON u.id = v.autor_id
       WHERE t.municipio_id = $1 AND t.clave = $2
       ORDER BY v.creado_en DESC
       LIMIT 50`,
      [municipioId, clave]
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
      `INSERT INTO ${SCHEMA}.estrategia_nodos_pos (municipio_id, clave, x, y, es_semilla, actualizado_en)
       VALUES ($1, $2, $3, $4, false, now())
       ON CONFLICT (municipio_id, clave) DO UPDATE
         SET x = EXCLUDED.x, y = EXCLUDED.y, es_semilla = false, actualizado_en = now()`,
      [municipioId, clave, x, y]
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

export default router;
