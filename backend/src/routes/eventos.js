// backend/src/routes/eventos.js
// Sirve los eventos de seguridad de la rama tiempo real.
// Devuelve DOS cosas:
//   - features: GeoJSON con los que tienen punto (para el mapa)
//   - sin_punto: eventos confirmados/probables sin colonia (lista aparte)
import { Router } from 'express';
import { pool } from '../db.js';

const router = Router();

// GET /api/eventos?municipio_id=1&horas=24&incluir_revision=false
router.get('/', async (req, res) => {
  const municipioId = Number(req.query.municipio_id) || 1;
  const horas = Number(req.query.horas) || 24;
  // por defecto solo confirmados; ?incluir_revision=true añade los "probables"
  const incluirRevision = req.query.incluir_revision === 'true';

  try {
    const { rows } = await pool.query(
      `SELECT
         e.id, e.titulo, e.nivel_alerta, e.geo_confianza, e.geo_metodo,
         e.requiere_revision, e.fecha_evento,
         e.props->>'veredicto'          AS veredicto,
         e.props->>'colonia_tentativa'  AS colonia_tentativa,
         col.nombre AS colonia,
         s.nombre   AS subcategoria,
         CASE WHEN e.geom IS NOT NULL
              THEN ST_AsGeoJSON(e.geom)::json END AS geometry
       FROM core.eventos e
       LEFT JOIN core.colonias col ON col.id = e.colonia_id
       LEFT JOIN core.subcategorias s ON s.id = e.subcategoria_id
       WHERE e.municipio_id = $1
         AND e.fecha_evento >= now() - ($2 || ' hours')::interval
         AND ($3 OR e.requiere_revision = false)
       ORDER BY e.fecha_evento DESC`,
      [municipioId, horas, incluirRevision]
    );

    const features = [];
    const sin_punto = [];

    for (const r of rows) {
      const base = {
        id: r.id,
        titulo: r.titulo,
        colonia: r.colonia,
        colonia_tentativa: r.colonia_tentativa,
        subcategoria: r.subcategoria,
        nivel_alerta: r.nivel_alerta,
        geo_confianza: r.geo_confianza,
        geo_metodo: r.geo_metodo,
        veredicto: r.veredicto,
        requiere_revision: r.requiere_revision,
        fecha_evento: r.fecha_evento,
      };
      if (r.geometry) {
        features.push({ type: 'Feature', geometry: r.geometry, properties: base });
      } else {
        sin_punto.push(base);
      }
    }

    res.json({
      mapa: { type: 'FeatureCollection', features },
      sin_punto,
      total: rows.length,
    });
  } catch (err) {
    console.error('Error en /api/eventos:', err);
    res.status(500).json({ error: 'No se pudieron obtener los eventos' });
  }
});

export default router;
