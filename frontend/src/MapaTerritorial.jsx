// MapaTerritorial.jsx — Mapa Leaflet que carga las colonias reales del backend.
// Hace fetch a /api/colonias y pinta el GeoJSON. Muestra el nombre de cada
// colonia al pasar el mouse / hacer clic.

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

export default function MapaTerritorial() {
  const mapRef = useRef(null);
  const mapInstance = useRef(null);
  const [total, setTotal] = useState(null);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (mapInstance.current) return; // evitar doble init (StrictMode)

    // Mapa centrado en GAM
    const map = L.map(mapRef.current, { zoomControl: true }).setView([19.49, -99.11], 12);
    mapInstance.current = map;

    // Fondo claro y tenue (CARTO Positron)
    L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      attribution: "&copy; OpenStreetMap &copy; CARTO",
      maxZoom: 19,
    }).addTo(map);

    // Estilo de las colonias (identidad guinda)
    const estiloBase = {
      color: "#9D1C2E",
      weight: 1,
      fillColor: "#9D1C2E",
      fillOpacity: 0.12,
    };
    const estiloHover = {
      weight: 2.5,
      fillOpacity: 0.28,
      color: "#6E0F1E",
    };

    fetch(`${API}/api/colonias`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((geojson) => {
        const capa = L.geoJSON(geojson, {
          style: estiloBase,
          onEachFeature: (feature, layer) => {
            const p = feature.properties || {};
            layer.bindTooltip(p.nombre || "(sin nombre)", { sticky: true });
            layer.bindPopup(
              `<strong>${p.nombre || "—"}</strong><br>` +
              `Clave: ${p.cve_col || "—"}<br>` +
              `Tipo: ${p.clasif || "—"}`
            );
            layer.on({
              mouseover: (e) => e.target.setStyle(estiloHover),
              mouseout: (e) => capa.resetStyle(e.target),
            });
          },
        }).addTo(map);

        setTotal(geojson.features.length);
        // Ajustar el zoom al territorio real
        if (geojson.features.length) map.fitBounds(capa.getBounds(), { padding: [20, 20] });
      })
      .catch((err) => {
        console.error("Error cargando colonias:", err);
        setError(err.message);
      });
  }, []);

  return (
    <div className="mapa-wrap">
      <div id="mapa" ref={mapRef} />
      <div className="mapa-info">
        {error ? (
          <span style={{ color: "#C0392B" }}>
            Error: {error}<br />
            <small>¿Está corriendo el backend en {API}?</small>
          </span>
        ) : total === null ? (
          "Cargando colonias…"
        ) : (
          <>
            <strong>{total}</strong><br />colonias de GAM
          </>
        )}
      </div>
    </div>
  );
}
