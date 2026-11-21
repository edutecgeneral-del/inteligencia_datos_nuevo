// routes/limpieza-prueba.js — Limpieza de datos de prueba por campaña (fase 5 · bloque 5f-2).
//
// Solo el SUPERUSUARIO (decisión de José: los datos de prueba son del desarrollo del software).
// Borra únicamente filas marcadas como prueba (es_prueba / es_semilla) de UNA campaña, en las
// tablas que se elijan de core.limpieza_prueba_catalogo(). Nunca toca menciones ni el monitoreo
// de Digital, candidatos, temas, listas, configuración ni usuarios.
//
//   GET  /api/admin/campanas/:id/limpieza   vista previa por tabla (total, prueba, adjuntos)
//   POST /api/admin/campanas/:id/limpieza   { tablas: [...], confirmacion: "<nombre exacto de la campaña>" }
//
// El borrado va en una transacción; los archivos privados y las fotos locales se quitan del
// disco después del COMMIT (si el disco falla, la base ya quedó limpia y se registra en el log).
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requiereSuperusuario } from "../middleware/auth.js";
import { borrarDelDisco } from "../lib/archivos.js";
import { borrarFotosLocales } from "../lib/fotos.js";

const router = Router();
const soloSuper = [requiereAuth, requiereSuperusuario];

// La confirmación compara el nombre sin acentos, mayúsculas, espacios ni signos (el «·» de los
// nombres no se escribe fácil en teclado latinoamericano), pero con todas sus letras y números.
export const comparable = (s) => String(s ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

function idCampana(v) { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : null; }

router.get("/admin/campanas/:id/limpieza", ...soloSuper, async (req, res) => {
  const id = idCampana(req.params.id);
  if (!id) return res.status(404).json({ ok: false, error: "Campaña no encontrada" });
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.limpieza_prueba_vista($1) AS v`, [id]);
    if (!r.rows[0].v) return res.status(404).json({ ok: false, error: "Campaña no encontrada" });
    res.json({ ok: true, ...r.rows[0].v });
  } catch (e) {
    console.error("✗ limpieza vista:", e.message);
    res.status(500).json({ ok: false, error: "No se pudo leer la vista previa" });
  }
});

router.post("/admin/campanas/:id/limpieza", ...soloSuper, async (req, res) => {
  const id = idCampana(req.params.id);
  if (!id) return res.status(404).json({ ok: false, error: "Campaña no encontrada" });
  const tablas = Array.isArray(req.body?.tablas) ? [...new Set(req.body.tablas.map(String))] : [];
  if (!tablas.length) return res.status(422).json({ ok: false, error: "Elige al menos una tabla" });
  const db = await pool.connect();
  let resultado;
  try {
    await db.query("BEGIN");
    const ca = (await db.query(`SELECT id, nombre FROM ${SCHEMA}.campana WHERE id = $1 FOR UPDATE`, [id])).rows[0];
    if (!ca) { await db.query("ROLLBACK"); return res.status(404).json({ ok: false, error: "Campaña no encontrada" }); }
    if (!comparable(req.body?.confirmacion) || comparable(req.body?.confirmacion) !== comparable(ca.nombre)) {
      await db.query("ROLLBACK");
      return res.status(422).json({ ok: false, error: "Escribe el nombre exacto de la campaña para confirmar" });
    }
    resultado = (await db.query(`SELECT ${SCHEMA}.limpieza_prueba_borrar($1, $2::text[]) AS r`, [id, tablas])).rows[0].r;
    await db.query("COMMIT");
    console.log(`✓ limpieza de prueba · campaña ${id} · usuario ${req.usuario.id} · ${JSON.stringify(resultado.borrados)}`);
  } catch (e) {
    try { await db.query("ROLLBACK"); } catch { /* conexión cerrada */ }
    if (e.code === "22023") return res.status(422).json({ ok: false, error: e.message });
    console.error("✗ limpieza borrar:", e.message);
    return res.status(500).json({ ok: false, error: "No se pudo completar la limpieza; no se borró nada" });
  } finally {
    db.release();
  }
  borrarDelDisco(resultado.archivos);
  const fotos = borrarFotosLocales(resultado.fotos);
  res.json({ ok: true, borrados: resultado.borrados, archivos: (resultado.archivos || []).length, fotos });
});

export default router;
