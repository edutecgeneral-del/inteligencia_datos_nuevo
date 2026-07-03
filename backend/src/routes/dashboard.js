// routes/dashboard.js — Endpoint del Resumen del Día (dashboard principal).
//
// GET /api/dashboard?municipio_id=1
//   Devuelve TODO el payload del dashboard en una sola llamada:
//   resumen (conteos + semáforo + cobertura), top_alertas, agenda,
//   por_categoria (pilares), casos_con_punto y casos_sin_punto (mapa).
//   Toda la lógica vive en core.dashboard_payload(); el front solo pinta.

import { Router } from "express";
import { query, SCHEMA } from "../db.js";

const router = Router();

router.get("/dashboard", async (req, res, next) => {
  try {
    const municipioId = req.query.municipio_id
      ? parseInt(req.query.municipio_id, 10)
      : 1;
    const { rows } = await query(
      `SELECT ${SCHEMA}.dashboard_payload($1) AS payload;`,
      [municipioId]
    );
    res.json(rows[0].payload);
  } catch (err) {
    next(err);
  }
});

export default router;
