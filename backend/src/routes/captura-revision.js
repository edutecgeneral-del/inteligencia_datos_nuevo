// routes/captura-revision.js — Candado de GPS (fase 8 · bloque 8b): contorno para el teléfono
// y revisión de capturas que el servidor ubicó fuera del ámbito.
//
//   GET  /api/captura/contorno               contorno del ámbito (con tolerancia) para la app
//   GET  /api/captura/revision               capturas por revisar de la campaña (coordinador+)
//   POST /api/captura/revision/:id/aceptar   la registra tal como llegó (sin candado)
//   POST /api/captura/revision/:id/descartar la descarta
//
// Aceptar vuelve a pasar la captura por el MISMO manejador de su ruta original (el que la
// habría guardado), con el contexto con que llegó: así se guarda igual que cualquier otra.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";

const router = Router();
const entero = (v) => { const n = Number.parseInt(v, 10); return Number.isInteger(n) ? n : null; };

router.get("/captura/contorno", requiereAuth, requierePermiso("capturar"), async (req, res) => {
  try {
    const r = await pool.query(`SELECT ${SCHEMA}.ambito_contorno_app($1) AS c`, [req.contexto.ambito_id]);
    if (!r.rows[0].c) return res.status(404).json({ ok: false, error: "El ámbito de la campaña no tiene secciones" });
    res.json({ ok: true, ...r.rows[0].c });
  } catch (e) {
    console.error("✗ captura/contorno:", e.message);
    res.status(500).json({ ok: false, error: "No se pudo cargar el contorno del ámbito" });
  }
});

const NOMBRE_MODULO = { brigadeo: "Inteligencia de campo", actividades: "Promoción del voto", movilizacion: "Movilización", defensa: "Defensa del voto" };

router.get("/captura/revision", requiereAuth, requierePermiso("editar"), async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT r.id, r.modulo, r.ruta, r.estado, r.lat, r.lon, r.precision_m, r.distancia_m,
              r.capturado_en, r.recibido_en, r.revisado_en, r.es_prueba,
              coalesce(nullif(btrim(concat_ws(' ', u.nombre)), ''), u.usuario) AS capturista,
              (SELECT coalesce(nullif(btrim(concat_ws(' ', ur.nombre)), ''), ur.usuario) FROM ${SCHEMA}.usuarios ur WHERE ur.id = r.revisado_por) AS revisado_por
         FROM ${SCHEMA}.captura_revision r
         LEFT JOIN ${SCHEMA}.usuarios u ON u.id = r.usuario_id
        WHERE r.campana_id = $1 AND (r.estado = 'pendiente' OR r.revisado_en > now() - interval '7 days')
        ORDER BY (r.estado = 'pendiente') DESC, r.recibido_en DESC
        LIMIT 200`, [req.contexto.campana_id]);
    res.json({ ok: true, revision: r.rows.map((x) => ({ ...x, modulo_nombre: NOMBRE_MODULO[x.modulo] || x.modulo })),
      pendientes: r.rows.filter((x) => x.estado === "pendiente").length });
  } catch (e) {
    console.error("✗ captura/revision:", e.message);
    res.status(500).json({ ok: false, error: "No se pudieron cargar las capturas por revisar" });
  }
});

/** Busca el manejador final de una ruta POST registrada bajo /api (Express 4). */
function manejadorDe(app, ruta) {
  for (const capa of app._router?.stack || []) {
    for (const sub of capa.handle?.stack || []) {
      if (sub.route?.path === ruta && sub.route.methods?.post) return sub.route.stack.at(-1).handle;
    }
  }
  return null;
}

async function pendiente(req) {
  const r = await pool.query(`SELECT * FROM ${SCHEMA}.captura_revision WHERE id = $1 AND campana_id = $2`,
    [entero(req.params.id), req.contexto.campana_id]);
  return r.rows[0] || null;
}

router.post("/captura/revision/:id/aceptar", requiereAuth, requierePermiso("editar"), async (req, res) => {
  try {
    const fila = await pendiente(req);
    if (!fila) return res.status(404).json({ ok: false, error: "Esa captura no existe en esta campaña" });
    if (fila.estado !== "pendiente") return res.status(409).json({ ok: false, error: "Esa captura ya se revisó" });
    const manejador = manejadorDe(req.app, fila.ruta);
    if (!manejador) return res.status(500).json({ ok: false, error: "No se encontró cómo registrar esa captura" });

    // Misma petición con que llegó, ya sin candado (la aceptó un coordinador).
    const resultado = await new Promise((resolve) => {
      let codigo = 200;
      const falsa = {
        status(c) { codigo = c; return falsa; },
        json(d) { resolve({ codigo, d }); return falsa; },
        send(d) { resolve({ codigo, d }); return falsa; },
      };
      const peticion = {
        body: fila.cuerpo, params: fila.params || {}, query: {}, headers: {},
        contexto: fila.contexto, usuario: { id: fila.usuario_id, via: "campo" }, revisionAceptada: true,
        app: req.app, get: () => undefined,
      };
      Promise.resolve(manejador(peticion, falsa, () => resolve({ codigo: 500, d: { ok: false } })))
        .catch((e) => resolve({ codigo: 500, d: { ok: false, error: e.message } }));
    });
    if (resultado.codigo >= 400 || !resultado.d?.ok) {
      return res.status(422).json({ ok: false, error: resultado.d?.error || "No se pudo registrar la captura" });
    }
    await pool.query(
      `UPDATE ${SCHEMA}.captura_revision SET estado = 'aceptada', revisado_por = $2, revisado_en = now(), resultado = $3
        WHERE id = $1`, [fila.id, req.usuario.id, JSON.stringify(resultado.d)]);
    res.json({ ok: true, id: fila.id, estado: "aceptada" });
  } catch (e) {
    console.error("✗ captura/revision aceptar:", e.message);
    res.status(500).json({ ok: false, error: "No se pudo aceptar la captura" });
  }
});

router.post("/captura/revision/:id/descartar", requiereAuth, requierePermiso("editar"), async (req, res) => {
  try {
    const fila = await pendiente(req);
    if (!fila) return res.status(404).json({ ok: false, error: "Esa captura no existe en esta campaña" });
    if (fila.estado !== "pendiente") return res.status(409).json({ ok: false, error: "Esa captura ya se revisó" });
    await pool.query(
      `UPDATE ${SCHEMA}.captura_revision SET estado = 'descartada', revisado_por = $2, revisado_en = now() WHERE id = $1`,
      [fila.id, req.usuario.id]);
    res.json({ ok: true, id: fila.id, estado: "descartada" });
  } catch (e) {
    console.error("✗ captura/revision descartar:", e.message);
    res.status(500).json({ ok: false, error: "No se pudo descartar la captura" });
  }
});

export default router;
