// frontend/src/MapaTerritorial.jsx
// Mapa: colonias de GAM (fondo) + eventos de seguridad confirmados (puntos).
// Los eventos sin colonia (nivel municipio o en revisión) se listan aparte.
import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

//const API = 'http://localhost:3001';
const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

const colorNivel = (n) => ({
  crisis: '#A32D2D', riesgo: '#D85A30', preventivo: '#BA7517',
}[n] || '#1D9E75');

export default function MapaTerritorial() {
  const ref = useRef(null);
  const mapaRef = useRef(null);
  const [sinPunto, setSinPunto] = useState([]);

  useEffect(() => {
    if (mapaRef.current || !ref.current) return;
    const mapa = L.map(ref.current).setView([19.50, -99.11], 12);
    mapaRef.current = mapa;

    L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png', {
      attribution: '&copy; OpenStreetMap &copy; CARTO', subdomains: 'abcd', maxZoom: 19,
    }).addTo(mapa);

    // Colonias de fondo
    fetch(`${API}/api/colonias?municipio_id=1`)
      .then((r) => r.json())
      .then((geo) => L.geoJSON(geo, {
        style: { color: '#9D1C2E', weight: 1, fillColor: '#9D1C2E', fillOpacity: 0.06 },
        onEachFeature: (f, l) => f.properties?.nombre && l.bindTooltip(f.properties.nombre, { sticky: true }),
      }).addTo(mapa))
      .catch((e) => console.error('colonias:', e));

    // Eventos
    fetch(`${API}/api/eventos?municipio_id=1&horas=24`)
      .then((r) => r.json())
      .then((data) => {
        const capa = L.geoJSON(data.mapa, {
          pointToLayer: (f, latlng) => L.circleMarker(latlng, {
            radius: 8, color: '#fff', weight: 2,
            fillColor: colorNivel(f.properties?.nivel_alerta), fillOpacity: 1,
          }),
          onEachFeature: (f, l) => {
            const p = f.properties || {};
            l.bindPopup(
              `<b>${p.titulo ?? ''}</b><br>` +
              `<span style="color:#666">${p.subcategoria ?? ''}</span><br>` +
              `Colonia: ${p.colonia ?? '—'}<br>` +
              `Confianza geo: ${p.geo_confianza ?? '—'}`
            );
          },
        }).addTo(mapa);
        if (data.mapa.features?.length) {
          mapa.fitBounds(capa.getBounds(), { padding: [40, 40], maxZoom: 14 });
        }
        setSinPunto(data.sin_punto || []);
      })
      .catch((e) => console.error('eventos:', e));

    return () => { mapa.remove(); mapaRef.current = null; };
  }, []);

  return (
    <div style={{ position: 'relative', height: '100%', width: '100%' }}>
      <div ref={ref} style={{ height: '100%', width: '100%' }} />

      {/* Leyenda */}
      <div style={{
        position: 'absolute', top: 12, right: 12, zIndex: 1000, background: 'white',
        padding: '8px 12px', borderRadius: 8, boxShadow: '0 1px 4px rgba(0,0,0,.2)',
        fontSize: 12, lineHeight: 1.6,
      }}>
        <div style={{ fontWeight: 600, marginBottom: 4 }}>Eventos · últimas 24h</div>
        <div><span style={{ color: '#A32D2D' }}>●</span> Crisis</div>
        <div><span style={{ color: '#D85A30' }}>●</span> Riesgo</div>
        <div><span style={{ color: '#BA7517' }}>●</span> Preventivo</div>
        <div><span style={{ color: '#1D9E75' }}>●</span> Normal</div>
      </div>

      {/* Eventos confirmados sin colonia (nivel municipio) */}
      {sinPunto.length > 0 && (
        <div style={{
          position: 'absolute', bottom: 12, left: 12, zIndex: 1000, background: 'white',
          padding: '10px 14px', borderRadius: 8, boxShadow: '0 1px 4px rgba(0,0,0,.2)',
          fontSize: 12, maxWidth: 360,
        }}>
          <div style={{ fontWeight: 600, marginBottom: 6 }}>
            {sinPunto.length} evento(s) en GAM sin colonia precisa
          </div>
          {sinPunto.slice(0, 4).map((e) => (
            <div key={e.id} style={{ marginBottom: 4, color: '#444' }}>
              • {e.titulo?.slice(0, 60)}
              {e.colonia_tentativa && (
                <span style={{ color: '#999' }}> (¿{e.colonia_tentativa}?)</span>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
