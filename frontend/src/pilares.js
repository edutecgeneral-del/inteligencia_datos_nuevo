// routes/pilares.js
// Lista los pilares para el home del rediseño. Todo sale de core.pilares:
// agregar un pilar nuevo a la tabla lo hace aparecer en el home sin tocar código.
//
// GET /api/pilares          -> todos los pilares ordenados
// GET /api/pilares?activos=1 -> solo los que tienen tablero (estado='implementado')
//
// Campo 'navegable': true si el pilar tiene tablero funcionando. El front lo usa
// para decidir si la tarjeta lleva al tablero o se muestra como "próximamente".
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";

const router = Router();

router.get("/pilares", async (req, res) => {
  const soloActivos = req.query.activos === "1" || req.query.activos === "true";
  try {
    const r = await pool.query(
      `SELECT id, clave, nombre, color, orden, estado,
              (estado = 'implementado') AS navegable
         FROM ${SCHEMA}.pilares
        ${soloActivos ? "WHERE estado = 'implementado'" : ""}
        ORDER BY orden, id`
    );
    res.json({ ok: true, pilares: r.rows });
  } catch (err) {
    console.error("✗ /api/pilares:", err.message);
    res.status(500).json({ ok: false, error: err.message });
  }
});

export default router;
