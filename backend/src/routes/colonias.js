// routes/colonias.js — Endpoints de la capa territorial.
//
// GET /api/colonias?municipio_id=1
//   Devuelve un FeatureCollection GeoJSON con las colonias del municipio.
//   PostGIS arma el GeoJSON directamente con ST_AsGeoJSON, así el front
//   (Leaflet) lo consume tal cual sin transformaciones.

import { Router } from "express";
import { query, SCHEMA } from "../db.js";

const router = Router();

// Lista de municipios (para el selector multi-municipio del front)
router.get("/municipios", async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT id, nombre, cve_ent, cve_mun FROM ${SCHEMA}.municipios ORDER BY nombre;`
    );
    res.json(rows);
  } catch (err) {
    next(err);
  }
});

// Colonias como GeoJSON FeatureCollection
router.get("/colonias", async (req, res, next) => {
  try {
    const municipioId = req.query.municipio_id
      ? parseInt(req.query.municipio_id, 10)
      : null;

    // ST_AsGeoJSON(geom) por feature; properties con los campos útiles.
    // Filtra por municipio si se pasa; si no, devuelve todas.
    const sql = `
      SELECT json_build_object(
        'type', 'FeatureCollection',
        'features', COALESCE(json_agg(
          json_build_object(
            'type', 'Feature',
            'geometry', ST_AsGeoJSON(c.geom)::json,
            'properties', json_build_object(
              'id', c.id,
              'municipio_id', c.municipio_id,
              'cve_col', c.cve_col,
              'nombre', c.nombre,
              'cvegeo', c.cvegeo,
              'clasif', c.props->>'clasif'
            )
          )
        ), '[]'::json)
      ) AS geojson
      FROM ${SCHEMA}.colonias c
      ${municipioId ? "WHERE c.municipio_id = $1" : ""};
    `;
    const params = municipioId ? [municipioId] : [];
    const { rows } = await query(sql, params);
    res.json(rows[0].geojson);
  } catch (err) {
    next(err);
  }
});

export default router;
