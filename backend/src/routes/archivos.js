// routes/archivos.js — Archivos privados de la campaña (fase 5 · bloque 5e).
//
//   POST   /api/archivos?entidad=&entidad_id=&rol=&titulo=   cuerpo = el archivo (application/octet-stream)
//          cabecera x-nombre-archivo = nombre original (codificado con encodeURIComponent)
//   GET    /api/archivos/:id      lo entrega (con sesión y acceso a la campaña del archivo)
//   DELETE /api/archivos/:id
// Suben y borran el admin de la campaña (PERMISO_MODULOS); ver pide 'consultar'.
// Se acepta PDF, PNG, JPG, WebP y XML (factura CFDI) de hasta 10 MB; el tipo se valida por contenido.
import { Router, raw } from "express";
import fs from "fs";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso, PERMISO_MODULOS } from "../middleware/auth.js";
import {
  ENTIDADES, MAX_BYTES, detectarTipo, limpiarNombre, guardarArchivo, rutaAbsoluta, borrarDelDisco,
} from "../lib/archivos.js";

const router = Router();
const MAX_POR_REGISTRO = 30;

function error(res, status, msg) { return res.status(status).json({ ok: false, error: msg }); }

router.post("/archivos", requiereAuth, requierePermiso(PERMISO_MODULOS),
  raw({ type: "application/octet-stream", limit: MAX_BYTES }),
  async (req, res) => {
    const campana = req.contexto.campana_id;
    const ent = ENTIDADES[req.query.entidad];
    const entidadId = Number.parseInt(req.query.entidad_id, 10);
    const rol = String(req.query.rol || "");
    let rutaNueva = null;
    try {
      if (!ent) return error(res, 422, "Tipo de registro inválido");
      if (!ent.roles.includes(rol)) return error(res, 422, "Tipo de archivo inválido para ese registro");
      if (!Buffer.isBuffer(req.body) || !req.body.length) return error(res, 422, "El archivo llegó vacío");
      const tipo = detectarTipo(req.body);
      if (!tipo) return error(res, 422, "Solo se aceptan PDF, imágenes (PNG, JPG, WebP) o XML");
      const existe = await pool.query(`SELECT 1 FROM ${SCHEMA}.${ent.tabla} WHERE id = $1 AND campana_id = $2`, [entidadId, campana]);
      if (!existe.rows.length) return error(res, 404, "El registro no existe en esta campaña");
      const n = await pool.query(`SELECT count(*)::int AS n FROM ${SCHEMA}.campana_archivo WHERE campana_id = $1 AND entidad = $2 AND entidad_id = $3`,
        [campana, req.query.entidad, entidadId]);
      if (n.rows[0].n >= MAX_POR_REGISTRO) return error(res, 422, `Un registro puede tener hasta ${MAX_POR_REGISTRO} archivos`);

      let nombre = req.get("x-nombre-archivo") || "";
      try { nombre = decodeURIComponent(nombre); } catch { /* se queda como vino */ }
      nombre = limpiarNombre(nombre, tipo.ext);
      const titulo = req.query.titulo ? String(req.query.titulo).trim().slice(0, 160) || null : null;

      rutaNueva = guardarArchivo(req.body, campana, req.query.entidad, tipo.ext);
      const r = await pool.query(
        `INSERT INTO ${SCHEMA}.campana_archivo (campana_id, entidad, entidad_id, rol, titulo, nombre_original, mime, tamano, ruta, subido_por)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id, rol, titulo, nombre_original AS nombre, mime, tamano, creado_en`,
        [campana, req.query.entidad, entidadId, rol, titulo, nombre, tipo.mime, req.body.length, rutaNueva, req.usuario.id]);
      res.json({ ok: true, archivo: r.rows[0] });
    } catch (e) {
      if (rutaNueva) borrarDelDisco([rutaNueva]);
      console.error("✗ subir archivo:", e.message);
      error(res, 500, "No se pudo guardar el archivo");
    }
  });

router.get("/archivos/:id", requiereAuth, requierePermiso("consultar"), async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT nombre_original, mime, ruta FROM ${SCHEMA}.campana_archivo WHERE id = $1 AND campana_id = $2`,
      [Number.parseInt(req.params.id, 10) || 0, req.contexto.campana_id]);
    const a = r.rows[0];
    if (!a) return error(res, 404, "Archivo no encontrado");
    const abs = rutaAbsoluta(a.ruta);
    if (!fs.existsSync(abs)) return error(res, 404, "El archivo ya no está en el servidor");
    const enLinea = a.mime !== "application/xml";   // el XML siempre se descarga
    res.set({
      "Content-Type": a.mime,
      "Content-Disposition": `${enLinea ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(a.nombre_original)}`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    });
    if (enLinea) res.removeHeader("Content-Security-Policy");   // el visor de PDF del navegador
    else res.set("Content-Security-Policy", "default-src 'none'; sandbox");
    fs.createReadStream(abs).pipe(res);
  } catch (e) {
    console.error("✗ ver archivo:", e.message);
    error(res, 500, "No se pudo abrir el archivo");
  }
});

router.delete("/archivos/:id", requiereAuth, requierePermiso(PERMISO_MODULOS), async (req, res) => {
  try {
    const r = await pool.query(
      `DELETE FROM ${SCHEMA}.campana_archivo WHERE id = $1 AND campana_id = $2 RETURNING ruta`,
      [Number.parseInt(req.params.id, 10) || 0, req.contexto.campana_id]);
    if (!r.rows.length) return error(res, 404, "Archivo no encontrado");
    borrarDelDisco([r.rows[0].ruta]);
    res.json({ ok: true });
  } catch (e) {
    console.error("✗ borrar archivo:", e.message);
    error(res, 500, "No se pudo borrar el archivo");
  }
});

// Archivo más grande que el límite, o cuerpo mal formado (solo para estas rutas: el manejador
// no debe atrapar errores de otros routers montados en /api).
// eslint-disable-next-line no-unused-vars
router.use("/archivos", (err, req, res, next) => {
  if (err?.type === "entity.too.large") return error(res, 413, "El archivo pesa más de 10 MB");
  console.error("✗ archivos:", err?.message);
  return error(res, 400, "No se pudo leer el archivo");
});

export default router;
