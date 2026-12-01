// routes/conversacion.js — Conversación general de la campaña (Onclusive · O3).
// Todas las menciones del espacio de Onclusive, mencionen o no a un candidato, vistas de dos formas:
// los temas que surgen solos (sin categorías, para no sesgar) y la taxonomía configurable.
// Campaña elegida (cabecera x-campana-id); lectura con permiso 'consultar'.
//
//   GET /api/digital/conversacion?dias=30
//   GET /api/digital/conversacion/menciones?tipo=auto|taxonomia|sin_taxonomia|sin_auto&id=&dias=30
import { Router } from "express";
import { SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { consultaCampana } from "../lib/campana.js";

const router = Router();
const lectura = [requiereAuth, requierePermiso("consultar")];
const dias = (v) => { const n = Number.parseInt(v, 10); return Number.isInteger(n) && n >= 1 && n <= 365 ? n : 30; };
const TIPOS = new Set(["auto", "taxonomia", "sin_taxonomia", "sin_auto"]);

router.get("/digital/conversacion", ...lectura, async (req, res) => {
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.digital_conversacion($1, $2) AS d`, [req.contexto.ambito_id, dias(req.query.dias)]);
    res.json({ ok: true, ...r.rows[0].d, puede_configurar: req.contexto.permisos?.configurar === true });
  } catch (e) { console.error("✗ conversacion:", e.message); res.status(500).json({ ok: false, error: "Error al cargar la conversación" }); }
});

router.get("/digital/conversacion/menciones", ...lectura, async (req, res) => {
  const tipo = String(req.query.tipo || "");
  if (!TIPOS.has(tipo)) return res.status(422).json({ ok: false, error: "Tipo inválido" });
  const id = Number.parseInt(req.query.id, 10);
  if (tipo.startsWith("sin_") ? false : !Number.isInteger(id)) return res.status(422).json({ ok: false, error: "Falta el tema" });
  try {
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.digital_conversacion_menciones($1, $2, $3, $4, $5) AS m`,
      [req.contexto.ambito_id, tipo, Number.isInteger(id) ? id : null, dias(req.query.dias), 30]);
    res.json({ ok: true, menciones: r.rows[0].m });
  } catch (e) { console.error("✗ conversacion/menciones:", e.message); res.status(500).json({ ok: false, error: "Error" }); }
});

export default router;
