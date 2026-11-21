// routes/redes.js
// Componente 2.4 (Redes Sociales / "Radiografía Digital") del Diagnóstico — sistema de campañas.
// GET /api/redes?ambito=N → core.redes_config(ambito)
// El ámbito sale de la sesión (req.usuario.municipio_id); un superusuario
// (rol 'admin') puede mirar otro con ?ambito=N.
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


router.get("/redes", ...lectura, async (req, res) => {
  let ambitoId = req.contexto.ambito_id;
  try {
    const r = await consultaCampana(req,
      `SELECT ${SCHEMA}.redes_config($1) AS cfg`,
      [ambitoId]
    );
    const cfg = r.rows[0] && r.rows[0].cfg;
    if (!cfg) return res.status(404).json({ ok: false, error: "Ámbito no encontrado" });
    res.json(cfg);
  } catch (err) {
    console.error("✗ /api/redes:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
