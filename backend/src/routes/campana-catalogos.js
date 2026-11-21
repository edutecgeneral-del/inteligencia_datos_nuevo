// routes/campana-catalogos.js — Listas editables por campaña (fase 5 · bloque 5e).
//
// Tipos de evento (Agenda), áreas de equipo (Agenda) y rubros de gasto e ingreso (Control Legal).
// Cada registro guarda la CLAVE; renombrar o cambiar el color no toca lo capturado, y desactivar
// solo lo quita de las opciones nuevas.
//   GET  /api/catalogos?catalogos=tipo_evento,area_equipo     (consultar)
//   POST /api/catalogos/:catalogo        { nombre, color? }    (editar)
//   PUT  /api/catalogos/item/:id         { nombre?, color?, orden?, activo? }  (editar)
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso, PERMISO_MODULOS } from "../middleware/auth.js";

const router = Router();
export const CATALOGOS = {
  tipo_evento: "Tipos de evento",
  area_equipo: "Áreas de equipo",
  rubro_gasto: "Rubros de gasto",
  rubro_ingreso: "Rubros de ingreso",
};
const HEX = /^#[0-9a-f]{6}$/i;

class ErrorCaptura extends Error { constructor(m, s = 422) { super(m); this.status = s; } }
function responder(res, e, etiqueta) {
  if (e instanceof ErrorCaptura) return res.status(e.status).json({ ok: false, error: e.message });
  console.error(`✗ catálogos ${etiqueta}:`, e.message);
  return res.status(500).json({ ok: false, error: "No se pudo completar la operación" });
}
export function claveDe(nombre) {
  const c = String(nombre || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 36);
  return c || "opcion";
}
function nombreValido(v) {
  const n = String(v ?? "").trim().replace(/\s+/g, " ");
  if (!n) throw new ErrorCaptura("Escribe el nombre");
  if (n.length > 60) throw new ErrorCaptura("El nombre puede tener hasta 60 caracteres");
  return n;
}
function colorValido(v) {
  if (v == null || v === "") return null;
  if (!HEX.test(String(v))) throw new ErrorCaptura("El color debe tener el formato #RRGGBB");
  return String(v).toLowerCase();
}

/** Lista de un catálogo de la campaña (para validar capturas en otros routers). */
export async function opcionesDe(db, campanaId, catalogo, { soloActivas = true } = {}) {
  const r = await db.query(
    `SELECT clave FROM ${SCHEMA}.campana_catalogo WHERE campana_id = $1 AND catalogo = $2 ${soloActivas ? "AND activo" : ""}`,
    [campanaId, catalogo]);
  return new Set(r.rows.map((x) => x.clave));
}

router.get("/catalogos", requiereAuth, requierePermiso("consultar"), async (req, res) => {
  try {
    const pedidos = String(req.query.catalogos || Object.keys(CATALOGOS).join(","))
      .split(",").map((x) => x.trim()).filter((x) => CATALOGOS[x]);
    const r = await pool.query(
      `SELECT id, catalogo, clave, nombre, color, orden, activo FROM ${SCHEMA}.campana_catalogo
        WHERE campana_id = $1 AND catalogo = ANY($2) ORDER BY catalogo, orden, nombre`,
      [req.contexto.campana_id, pedidos]);
    const salida = Object.fromEntries(pedidos.map((c) => [c, []]));
    r.rows.forEach((x) => salida[x.catalogo].push(x));
    res.json({ ok: true, catalogos: salida, nombres: CATALOGOS });
  } catch (e) { responder(res, e, "lectura"); }
});

router.post("/catalogos/:catalogo", requiereAuth, requierePermiso(PERMISO_MODULOS), async (req, res) => {
  try {
    const cat = req.params.catalogo;
    if (!CATALOGOS[cat]) throw new ErrorCaptura("Catálogo inválido", 404);
    const nombre = nombreValido(req.body?.nombre);
    const color = colorValido(req.body?.color);
    const camp = req.contexto.campana_id;
    const ya = await pool.query(
      `SELECT clave, lower(nombre) AS n FROM ${SCHEMA}.campana_catalogo WHERE campana_id = $1 AND catalogo = $2`, [camp, cat]);
    if (ya.rows.some((x) => x.n === nombre.toLowerCase())) throw new ErrorCaptura("Ya existe una opción con ese nombre");
    const usadas = new Set(ya.rows.map((x) => x.clave));
    const base = claveDe(nombre);
    let clave = base;
    for (let i = 2; usadas.has(clave); i++) clave = `${base}_${i}`;
    const r = await pool.query(
      `INSERT INTO ${SCHEMA}.campana_catalogo (campana_id, catalogo, clave, nombre, color, orden)
       VALUES ($1,$2,$3,$4,$5, coalesce((SELECT max(orden) + 1 FROM ${SCHEMA}.campana_catalogo WHERE campana_id = $1 AND catalogo = $2), 1))
       RETURNING id, catalogo, clave, nombre, color, orden, activo`,
      [camp, cat, clave, nombre, color]);
    res.json({ ok: true, item: r.rows[0] });
  } catch (e) { responder(res, e, "alta"); }
});

router.put("/catalogos/item/:id", requiereAuth, requierePermiso(PERMISO_MODULOS), async (req, res) => {
  try {
    const b = req.body || {};
    const camp = req.contexto.campana_id;
    const id = Number.parseInt(req.params.id, 10) || 0;
    const act = (await pool.query(`SELECT * FROM ${SCHEMA}.campana_catalogo WHERE id = $1 AND campana_id = $2`, [id, camp])).rows[0];
    if (!act) throw new ErrorCaptura("Esa opción no es de esta campaña", 404);
    const nombre = "nombre" in b ? nombreValido(b.nombre) : act.nombre;
    if (nombre.toLowerCase() !== act.nombre.toLowerCase()) {
      const dup = await pool.query(
        `SELECT 1 FROM ${SCHEMA}.campana_catalogo WHERE campana_id = $1 AND catalogo = $2 AND lower(nombre) = lower($3) AND id <> $4`,
        [camp, act.catalogo, nombre, id]);
      if (dup.rows.length) throw new ErrorCaptura("Ya existe una opción con ese nombre");
    }
    const color = "color" in b ? colorValido(b.color) : act.color;
    const orden = "orden" in b ? Number.parseInt(b.orden, 10) : act.orden;
    if (!Number.isInteger(orden) || orden < 0 || orden > 10000) throw new ErrorCaptura("Orden inválido");
    const activo = "activo" in b ? b.activo === true : act.activo;
    if (!activo && act.activo) {
      const quedan = await pool.query(
        `SELECT count(*)::int AS n FROM ${SCHEMA}.campana_catalogo WHERE campana_id = $1 AND catalogo = $2 AND activo AND id <> $3`,
        [camp, act.catalogo, id]);
      if (!quedan.rows[0].n) throw new ErrorCaptura("Debe quedar al menos una opción activa");
    }
    const r = await pool.query(
      `UPDATE ${SCHEMA}.campana_catalogo SET nombre = $2, color = $3, orden = $4, activo = $5 WHERE id = $1
       RETURNING id, catalogo, clave, nombre, color, orden, activo`, [id, nombre, color, orden, activo]);
    res.json({ ok: true, item: r.rows[0] });
  } catch (e) { responder(res, e, "edición"); }
});

export default router;
