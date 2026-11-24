// routes/captura-actividades.js
// Captura del módulo ACTIVIDADES (promoción del voto: perifoneo, lonas, volanteo…).
// Sigue el patrón de captura-brigadeo: campana_id / ambito_id / capturista salen del
// CONTEXTO de sesión, nunca del body. La geografía (sección, colonia) se deriva del GPS
// aquí (no hay trigger en campana_actividad). Fase 6: la categoría (tipo_id), la unidad, si pide
// cantidad y el dato opcional (duración del perifoneo, asistentes de la asamblea) salen del catálogo.
// Fecha y hora se ponen automáticas al momento de guardar.
import { Router } from "express";
import { pool, SCHEMA } from "../db.js";
import { requiereAuth, requierePermiso } from "../middleware/auth.js";
import { guardarFotoBase64 } from "../lib/fotos.js";
import { candadoCampo } from "../lib/candado.js";

const router = Router();

// Igual que en brigadeo: solo exige tener permiso de capturar (el módulo va abierto).
function exigeModulo(mod) {
  return async (req, res, next) => {
    try {
      const r = await pool.query(
        `SELECT (ru.orden >= rmin.orden) AS permitido
           FROM ${SCHEMA}.modulo_captura mc
           JOIN ${SCHEMA}.rol_sistema rmin ON rmin.clave = mc.rol_minimo
           JOIN ${SCHEMA}.rol_sistema ru   ON ru.clave = $1
          WHERE mc.clave = $2`,
        [req.contexto?.rol_sistema, mod]
      );
      if (!r.rows[0]?.permitido) {
        return res.status(403).json({ ok: false, error: `No tienes acceso al módulo '${mod}'` });
      }
      next();
    } catch (e) {
      console.error("✗ exigeModulo:", e.message);
      res.status(500).json({ ok: false, error: "Error al validar el módulo" });
    }
  };
}

// Catálogo de tipos de actividad (para el selector del formulario).
router.get("/captura/actividades/tipos",
  requiereAuth, requierePermiso("capturar"),
  async (_req, res) => {
    try {
      // El brigadeo se captura en su propio módulo (fuente 'brigadeo').
      const r = await pool.query(
        `SELECT c.id, c.clave, c.nombre, c.unidad, c.pide_cantidad, c.dato_extra, t.nombre AS categoria
           FROM ${SCHEMA}.campana_actividad_cat c
           JOIN ${SCHEMA}.campana_tipo_cat t ON t.id = c.tipo_id
          WHERE c.activo AND c.fuente = 'actividad' ORDER BY t.orden, c.orden`);
      res.json({ ok: true, tipos: r.rows });
    } catch (e) {
      console.error("✗ actividades/tipos:", e.message);
      res.status(500).json({ ok: false, error: "Error al cargar tipos" });
    }
  }
);

// Inserta una actividad.
router.post("/captura/actividades",
  requiereAuth, requierePermiso("capturar"), exigeModulo("actividades"), candadoCampo("actividades"),
  async (req, res) => {
    const ctx = req.contexto;
    const b = req.body || {};
    const { lat, lon, actividad_id } = b;

    if (Number.isNaN(parseFloat(lat)) || Number.isNaN(parseFloat(lon))) {
      return res.status(400).json({ ok: false, error: "Falta la coordenada" });
    }
    if (!actividad_id) {
      return res.status(400).json({ ok: false, error: "Falta el tipo de actividad" });
    }

    try {
      // Fase 6: categoría, si pide cantidad y el dato opcional salen del catálogo.
      const cat = await pool.query(
        `SELECT id, clave, tipo_id, pide_cantidad, dato_extra FROM ${SCHEMA}.campana_actividad_cat
          WHERE id = $1 AND activo AND fuente = 'actividad'`, [actividad_id]);
      if (!cat.rows.length) return res.status(422).json({ ok: false, error: "Tipo de actividad inválido" });
      const { tipo_id, pide_cantidad, dato_extra } = cat.rows[0];
      const entero = (v, min, max) => {
        if (v === null || v === undefined || v === "") return null;
        const n = Number(v);
        return Number.isInteger(n) && n >= min && n <= max ? n : NaN;
      };
      const cantidad = pide_cantidad ? (entero(b.cantidad, 1, 1_000_000) ?? 1) : 1;
      const duracion = dato_extra === "duracion" ? entero(b.duracion_min, 1, 1440) : null;
      const asistentes = dato_extra === "asistentes" ? entero(b.asistentes, 0, 1_000_000) : null;
      if (Number.isNaN(cantidad)) return res.status(422).json({ ok: false, error: "La cantidad debe ser un entero de 1 en adelante" });
      if (Number.isNaN(duracion)) return res.status(422).json({ ok: false, error: "La duración debe ser de 1 a 1440 minutos" });
      if (Number.isNaN(asistentes)) return res.status(422).json({ ok: false, error: "Los asistentes deben ser un entero de 0 en adelante" });

      // Geografía derivada del GPS (no hay trigger en esta tabla).
      const g = (await pool.query(
        `SELECT ${SCHEMA}.seccion_por_coordenada($1, $2) AS g`, [lat, lon]
      )).rows[0].g;
      const seccionId = g?.seccion_id || null;
      const coloniaId = g?.ut_id || null;

      // Inserción: IDs sensibles del contexto; fecha/hora automáticas (24h por el tipo time).
      const ins = await pool.query(
        `INSERT INTO ${SCHEMA}.campana_actividad
           (campana_id, ambito_id, capturado_por, actividad_id, tipo_id,
            seccion_id, colonia_id, geom, fecha, hora,
            lider_brigada, responsable, cantidad, notas, duracion_min, asistentes, es_semilla, creado_en)
         VALUES ($1,$2,$3,$4,$5,$6,$7,
                 ST_SetSRID(ST_MakePoint($9,$8),4326),
                 CURRENT_DATE, CURRENT_TIME,
                 $10,$11,$12,$13,$14,$15,false, now())
         RETURNING id`,
        [ctx.campana_id, ctx.ambito_id, String(req.usuario.id), actividad_id, tipo_id,
         seccionId, coloniaId, lat, lon,
         b.lider_equipo ? b.lider_equipo.toUpperCase().trim() : null,
         b.coordinador || null,
         cantidad,
         b.notas || null, duracion, asistentes]
      );
      const actId = ins.rows[0].id;

      // Fotos: base64 → disco, filas en campana_actividad_foto.
      const fotos = Array.isArray(b.fotos) ? b.fotos.slice(0, 3) : [];
      let n = 0;
      for (let i = 0; i < fotos.length; i++) {
        const url = guardarFotoBase64(fotos[i], `actividades/${ctx.campana_id}`, `a${actId}_${i + 1}_${Date.now()}`);
        if (url) {
          await pool.query(
            `INSERT INTO ${SCHEMA}.campana_actividad_foto (actividad_id, url, orden, es_semilla)
             VALUES ($1,$2,$3,false)`, [actId, url, i]);
          n++;
        }
      }

      res.json({ ok: true, id: actId, seccion: seccionId, fotos_guardadas: n });
    } catch (e) {
      console.error("✗ captura actividades:", e.message);
      res.status(500).json({ ok: false, error: "No se pudo guardar la actividad" });
    }
  }
);

// Lista de coordinadores de la campaña (para el selector filtrable en la captura).
// Sirve a todos los paneles de captura. Devuelve id de membresía y nombre.
router.get("/captura/coordinadores",
  requiereAuth, requierePermiso("capturar"),
  async (req, res) => {
    const ctx = req.contexto;
    try {
      const r = await pool.query(
        `SELECT m.id AS membresia_id, u.nombre
           FROM ${SCHEMA}.membresia m
           JOIN ${SCHEMA}.usuarios u ON u.id = m.usuario_id
          WHERE m.campana_id = $1 AND m.rol_sistema = 'coordinador'
            AND m.activo AND m.eliminado IS NOT TRUE
          ORDER BY u.nombre`,
        [ctx.campana_id]
      );
      res.json({ ok: true, coordinadores: r.rows });
    } catch (e) {
      console.error("✗ captura/coordinadores:", e.message);
      res.status(500).json({ ok: false, error: "Error al cargar coordinadores" });
    }
  }
);

export default router;
