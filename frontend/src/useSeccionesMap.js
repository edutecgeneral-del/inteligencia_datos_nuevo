// useSeccionesMap.js
// Hook que monta un mapa Leaflet de secciones y lo mantiene sincronizado con:
//  - el tema (día/noche) -> re-tilea y re-colorea
//  - una sección resaltada (secHi) desde el buscador
//  - un filtro por rango (gsOn/gsMin) desde el toggle deslizante
// styleFn(props, ctx) decide el color de cada polígono; tooltipFn(props) el HTML del tooltip.
// La geometría son polígonos REALES de geo.secciones (props.seccion es la llave).

import { useEffect, useRef } from 'react';
import L from 'leaflet';

function pc(n) {
  const el = document.querySelector('.panel-electoral');
  return el ? getComputedStyle(el).getPropertyValue(n).trim() : '';
}
// Mapa base SIN API key. CARTO empezó a exigir key y devuelve "API key required"
// sobre los tiles; por eso se usa OpenStreetMap (gratis, sin registro, sin key).
// El tema día/noche se logra por CSS: en modo noche, el contenedor .pe-noche aplica
// un filtro de inversión a .leaflet-tile (ver CSS), sin depender de un tile oscuro con key.
function tileURL() {
  return 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png';
}

export function useSeccionesMap({ geo, tema, styleFn, tooltipFn, center = [19.53, -99.10], zoom = 12.4, deps = [] }) {
  const elRef = useRef(null);
  const mapRef = useRef(null);
  const tileRef = useRef(null);
  const layerRef = useRef(null);
  const styleRef = useRef(styleFn);
  styleRef.current = styleFn;

  // montar el mapa una vez
  useEffect(() => {
    if (!elRef.current || mapRef.current || !geo) return;
    const map = L.map(elRef.current, { zoomControl: true, attributionControl: false }).setView(center, zoom);
    mapRef.current = map;
    tileRef.current = L.tileLayer(tileURL(), { maxZoom: 19, subdomains: 'abcd' }).addTo(map);
    tileRef.current.bringToBack();
    const layer = L.geoJSON(geo, {
      style: f => styleRef.current(f.properties),
      onEachFeature: (f, lyr) => {
        if (tooltipFn) lyr.bindTooltip(tooltipFn(f.properties), { className: 'tt', sticky: true, direction: 'top' });
        lyr.on('mouseover', () => lyr.setStyle({ weight: 2.5, color: pc('--poly-line-hover') }));
        lyr.on('mouseout', () => layer.resetStyle(lyr));
      },
    }).addTo(map);
    layerRef.current = layer;
    // encuadrar a las secciones reales
    try { map.fitBounds(layer.getBounds(), { padding: [12, 12] }); } catch (e) { /* geo vacío */ }
    setTimeout(() => map.invalidateSize(), 60);
    return () => { map.remove(); mapRef.current = null; };
  }, [geo]); // eslint-disable-line

  // redibujar estilos cuando cambian las deps (tema, filtros, resaltado)
  useEffect(() => {
    const layer = layerRef.current;
    if (layer) layer.setStyle(f => styleRef.current(f.properties));
  }, deps); // eslint-disable-line

  // re-tilear al cambiar el tema
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileRef.current) map.removeLayer(tileRef.current);
    tileRef.current = L.tileLayer(tileURL(), { maxZoom: 19, subdomains: 'abcd' }).addTo(map);
    tileRef.current.bringToBack();
  }, [tema]);

  return { elRef, mapRef, layerRef };
}
