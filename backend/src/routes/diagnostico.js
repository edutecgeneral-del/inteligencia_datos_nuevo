// routes/diagnostico.js
// Módulo Diagnóstico del Tablero Electoral (sistema de campañas).
// Devuelve el estado real de sus 5 componentes desde core.diagnostico_config:
// datos donde existen (redes/medios), contrato donde aún no (electoral/encuestas/focus).
import { Router } from "express";
import { SCHEMA } from "../db.js";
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

// GET /api/diagnostico?municipio=1
router.get("/diagnostico", ...lectura, async (req, res) => {
  const municipioId = req.contexto.ambito_id;   // ámbito de la campaña elegida
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.diagnostico_config($1) AS config`,
      [municipioId]
    );
    if (!r.rows.length || !r.rows[0].config) {
      return res.status(404).json({ ok: false, error: "Municipio sin configuración" });
    }
    res.json(r.rows[0].config);
  } catch (err) {
    console.error("✗ /api/diagnostico:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
