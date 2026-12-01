// routes/informe.js — Informe Word del Tracker de subcampañas (bloque S2).
// La plantilla .docx es de cada campaña (core.informe_plantilla, por id): estilos, encabezado con logo,
// pie y márgenes. El informe se arma con los datos del corte (core.tracker_informe).
//
//   GET /api/digital/tracker/informe?desde&hasta&cadencia=dia|semana|mes     descarga el .docx
//   GET /api/campana-config/informe-plantilla                                 ¿hay plantilla? (nombre, fecha)
//   GET /api/campana-config/informe-plantilla/archivo                         descarga la plantilla actual
//   PUT /api/campana-config/informe-plantilla   { nombre, archivo (base64) }  sube o cambia la plantilla
//
// Leer y descargar pide 'consultar'; cambiar la plantilla, 'configurar'.
import { Router } from "express";
import { unzipSync } from "fflate";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { consultaCampana } from "../lib/campana.js";
import { generarInforme, CADENCIAS_INFORME } from "../lib/informeWord.js";
import { referenciaDesde } from "./subcampanas.js";

const router = Router();
const lectura = [requiereAuth, requierePermiso("consultar")];
const config = [requiereAuth, requierePermiso("configurar")];
const FECHA = /^\d{4}-\d{2}-\d{2}$/;
const DOCX = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const MES_C = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const NOMBRE_CAD = { dia: "diario", semana: "semanal", mes: "mensual" };

class ErrorInforme extends Error {
  constructor(m, status = 422) { super(m); this.status = status; }
}
function fallar(res, e, etiqueta) {
  if (e instanceof ErrorInforme) return res.status(e.status).json({ ok: false, error: e.message });
  console.error(`✗ informe ${etiqueta}:`, e.message);
  return res.status(500).json({ ok: false, error: "No se pudo generar el informe" });
}
// Content-Disposition con nombre en español (y respaldo ASCII)
function adjunto(res, nombre) {
  const ascii = nombre.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\w .,()-]/g, "_");
  res.setHeader("Content-Disposition", `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(nombre)}`);
}
const corto = (s) => { const [y, m, d] = s.split("-").map(Number); return { d, m: MES_C[m - 1], y }; };
function nombreArchivo(cad, desde, hasta) {
  const a = corto(desde), b = corto(hasta);
  const t = desde === hasta ? `${a.d} ${a.m} ${a.y}` : a.m === b.m ? `${a.d} al ${b.d} ${b.m} ${b.y}` : `${a.d} ${a.m} al ${b.d} ${b.m} ${b.y}`;
  return `Informe ${NOMBRE_CAD[cad]} - ${t}.docx`;
}

router.get("/digital/tracker/informe", ...lectura, async (req, res) => {
  try {
    const desde = FECHA.test(req.query.desde || "") ? req.query.desde : null;
    const hasta = FECHA.test(req.query.hasta || "") ? req.query.hasta : null;
    const cadencia = CADENCIAS_INFORME.includes(req.query.cadencia) ? req.query.cadencia : "dia";
    if (!desde || !hasta || desde > hasta) throw new ErrorInforme("Elige el corte del informe");
    const camp = req.contexto.campana_id;
    const p = await pool.query(`SELECT archivo FROM ${SCHEMA}.informe_plantilla WHERE campana_id = $1`, [camp]);
    if (!p.rows[0]) throw new ErrorInforme("Esta campaña no tiene plantilla de informe: súbela en Digital › Configuración.", 409);
    // Día: el anexo completo (hasta 3,000). Semana y mes: las 1,000 publicaciones con más interacción.
    const r = await consultaCampana(req, `SELECT ${SCHEMA}.tracker_informe($1, $2::date, $3::date, $4, $5, $6::date) AS d`,
      [req.contexto.ambito_id, desde, hasta, cadencia === "dia" ? 3000 : 1000, cadencia !== "dia", referenciaDesde(cadencia, desde)]);
    const d = r.rows[0].d;
    if (d.estado !== "con_datos") throw new ErrorInforme("No hay conversación en esta campaña para armar el informe", 404);
    const buf = generarInforme(p.rows[0].archivo, d, { cadencia });
    res.setHeader("Content-Type", DOCX);
    adjunto(res, nombreArchivo(cadencia, d.ventana.desde, d.ventana.hasta));
    res.send(buf);
  } catch (e) { fallar(res, e, "generar"); }
});

router.get("/campana-config/informe-plantilla", ...lectura, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT nombre, octet_length(archivo) AS bytes, actualizado_por, actualizado_en
         FROM ${SCHEMA}.informe_plantilla WHERE campana_id = $1`, [req.contexto.campana_id]);
    res.json({ ok: true, plantilla: r.rows[0] || null, puede_configurar: req.contexto.permisos?.configurar === true });
  } catch (e) { fallar(res, e, "leer plantilla"); }
});

router.get("/campana-config/informe-plantilla/archivo", ...lectura, async (req, res) => {
  try {
    const r = await pool.query(`SELECT nombre, archivo FROM ${SCHEMA}.informe_plantilla WHERE campana_id = $1`, [req.contexto.campana_id]);
    if (!r.rows[0]) throw new ErrorInforme("Esta campaña no tiene plantilla", 404);
    res.setHeader("Content-Type", DOCX);
    adjunto(res, r.rows[0].nombre);
    res.send(r.rows[0].archivo);
  } catch (e) { fallar(res, e, "descargar plantilla"); }
});

router.put("/campana-config/informe-plantilla", ...config, async (req, res) => {
  try {
    const nombre = String(req.body?.nombre || "plantilla.docx").trim().slice(0, 150) || "plantilla.docx";
    if (!/\.docx$/i.test(nombre)) throw new ErrorInforme("La plantilla debe ser un archivo de Word (.docx)");
    const archivo = Buffer.from(String(req.body?.archivo || ""), "base64");
    if (!archivo.length) throw new ErrorInforme("Falta el archivo");
    if (archivo.length > 5 * 1024 * 1024) throw new ErrorInforme("La plantilla no puede pasar de 5 MB");
    let partes;
    try { partes = unzipSync(new Uint8Array(archivo), { filter: (f) => /^word\/(document\.xml|_rels\/document\.xml\.rels)$/.test(f.name) }); }
    catch { throw new ErrorInforme("El archivo no es un documento de Word válido"); }
    if (!partes["word/document.xml"] || !partes["word/_rels/document.xml.rels"]) throw new ErrorInforme("El archivo no es un documento de Word válido");
    await pool.query(
      `INSERT INTO ${SCHEMA}.informe_plantilla (campana_id, nombre, archivo, actualizado_por, actualizado_en)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (campana_id) DO UPDATE SET nombre = EXCLUDED.nombre, archivo = EXCLUDED.archivo,
         actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()`,
      [req.contexto.campana_id, nombre, archivo, req.usuario.usuario]);
    res.json({ ok: true });
  } catch (e) { fallar(res, e, "guardar plantilla"); }
});

export default router;
