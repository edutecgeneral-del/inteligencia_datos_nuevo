import { useEffect, useState } from "react";

/*
 * Carga Leaflet (JS + CSS) desde CDN una sola vez, sin agregarlo al bundle.
 * Devuelve el objeto L global cuando está listo. Leaflet puro (sin react-leaflet).
 */
let cargando = null;

function cargarLeaflet() {
  if (window.L) return Promise.resolve(window.L);
  if (cargando) return cargando;

  cargando = new Promise((resolve, reject) => {
    // CSS
    if (!document.querySelector('link[data-leaflet]')) {
      const link = document.createElement("link");
      link.rel = "stylesheet";
      link.href = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.css";
      link.setAttribute("data-leaflet", "1");
      document.head.appendChild(link);
    }
    // JS
    const script = document.createElement("script");
    script.src = "https://unpkg.com/leaflet@1.9.4/dist/leaflet.js";
    script.async = true;
    script.onload = () => resolve(window.L);
    script.onerror = () => reject(new Error("No se pudo cargar Leaflet"));
    document.body.appendChild(script);
  });
  return cargando;
}

export function useLeaflet() {
  const [L, setL] = useState(window.L || null);
  useEffect(() => {
    let vivo = true;
    if (!L) cargarLeaflet().then((lib) => { if (vivo) setL(lib); }).catch(() => {});
    return () => { vivo = false; };
  }, [L]);
  return L;
}
