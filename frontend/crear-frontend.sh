#!/bin/bash
# =====================================================================
# crear-frontend.sh — Crea todos los archivos del frontend GAM.
# Ejecutar DESDE la carpeta frontend/ (después de npm create vite + npm install leaflet)
#   cd ~/Inteligencia_de_datos/frontend
#   bash crear-frontend.sh
# =====================================================================
set -e
echo "Creando archivos del frontend GAM..."
mkdir -p src

cat > src/identidad.css << 'GAMEOF'
/* =====================================================================
   IDENTIDAD GRÁFICA OFICIAL — ALCALDÍA GUSTAVO A. MADERO
   Portado de gam-identidad.css al frontend React.
   ===================================================================== */

:root {
  --gam-guinda:        #9D1C2E;
  --gam-guinda-dark:   #6E0F1E;
  --gam-guinda-soft:   #FDF4F5;
  --gam-guinda-line:   #E9CCD0;
  --fuerza-azul:       #1B3A6B;
  --fuerza-azul-dark:  #122644;
  --fuerza-azul-soft:  #E5ECF5;
  --fuerza-dorado:     #C8A55B;
  --fuerza-dorado-dark:#8E6F2E;
  --fuerza-dorado-soft:#F8F0DC;
  --gam-crema:         #FAF8F4;
  --gam-ink:           #2A2A2A;

  /* Semáforo (semántico, no decorativo) */
  --sem-rojo:    #C0392B;
  --sem-ambar:   #E0A23C;
  --sem-verde:   #2E7D45;

  --sidebar-w: 264px;
  --font-sans: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --font-mono: ui-monospace, "SF Mono", "Cascadia Code", monospace;
}

* { box-sizing: border-box; margin: 0; padding: 0; }

body {
  font-family: var(--font-sans);
  color: var(--gam-ink);
  background: var(--gam-crema);
}

/* ====== LAYOUT GENERAL ====== */
.app-shell {
  display: flex;
  min-height: 100vh;
}

/* ====== SIDEBAR INSTITUCIONAL ====== */
.sidebar {
  width: var(--sidebar-w);
  flex-shrink: 0;
  background: linear-gradient(180deg, var(--gam-guinda-dark) 0%, var(--gam-guinda) 100%);
  color: white;
  display: flex;
  flex-direction: column;
  position: sticky;
  top: 0;
  height: 100vh;
  overflow-y: auto;
}

.sidebar-brand {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 20px 18px;
  border-bottom: 1px solid rgba(255,255,255,0.15);
}
.brand-mark {
  width: 38px; height: 38px;
  background: white;
  border-radius: 9px;
  background-image: url("data:image/svg+xml;charset=UTF-8,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'%3E%3Cpath fill='%239D1C2E' d='M50 78 L20 50 Q12 42 12 32 Q12 18 26 18 Q38 18 50 32 Q62 18 74 18 Q88 18 88 32 Q88 42 80 50 Z'/%3E%3C/svg%3E");
  background-size: 24px 24px;
  background-repeat: no-repeat;
  background-position: center;
}
.brand-text {
  font-weight: 800;
  text-transform: uppercase;
  letter-spacing: 0.01em;
  font-size: 14px;
  line-height: 1.25;
}
.brand-text small {
  display: block;
  font-weight: 400;
  letter-spacing: 0.08em;
  opacity: 0.75;
  font-size: 10px;
}

.sidebar-nav { padding: 10px 0; flex: 1; }

.nav-section-label {
  color: rgba(255,255,255,0.55);
  letter-spacing: 0.14em;
  font-weight: 700;
  font-size: 10px;
  text-transform: uppercase;
  padding: 14px 20px 6px;
}

.nav-item {
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px 20px;
  color: rgba(255,255,255,0.88);
  text-decoration: none;
  font-size: 14px;
  border-left: 3px solid transparent;
  cursor: pointer;
  background: none;
  border-top: none; border-right: none; border-bottom: none;
  width: 100%;
  text-align: left;
  font-family: inherit;
}
.nav-item:hover { background: rgba(255,255,255,0.10); color: white; }
.nav-item.active {
  background: rgba(255,255,255,0.15);
  color: white;
  border-left-color: var(--fuerza-dorado);
  font-weight: 700;
}
.nav-item.soon { opacity: 0.4; cursor: default; }
.nav-item.soon:hover { background: none; }
.nav-item .badge-soon {
  font-size: 9px; opacity: 0.85; letter-spacing: 0.04em;
}
.nav-item .icon { display: flex; width: 18px; }
.nav-item.subview {
  padding: 7px 20px 7px 50px;
  font-size: 13px;
  opacity: 0.92;
}

.sidebar-footer {
  position: relative;
  padding: 20px 18px;
  border-top: 1px solid rgba(255,255,255,0.15);
  font-size: 11px;
  opacity: 0.7;
}
.sidebar-footer .fuerza {
  font-weight: 800;
  letter-spacing: 0.02em;
  opacity: 1;
}

/* ====== ÁREA DE CONTENIDO ====== */
.content {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}
.content-header {
  background: white;
  border-bottom: 1px solid var(--gam-guinda-line);
  padding: 18px 28px;
}
.content-header h1 {
  font-size: 19px;
  color: var(--gam-guinda);
  font-weight: 800;
}
.content-header p {
  font-size: 13px;
  color: #6b6b6b;
  margin-top: 2px;
}
.content-body { flex: 1; padding: 0; position: relative; }

/* ====== MAPA ====== */
.mapa-wrap { position: absolute; inset: 0; }
#mapa { width: 100%; height: 100%; }
.mapa-info {
  position: absolute;
  top: 14px; right: 14px;
  z-index: 500;
  background: white;
  border-radius: 10px;
  padding: 12px 16px;
  box-shadow: 0 2px 12px rgba(0,0,0,0.12);
  font-size: 13px;
  border-left: 4px solid var(--gam-guinda);
}
.mapa-info strong { color: var(--gam-guinda); font-size: 20px; }

/* ====== "EN CONSTRUCCIÓN" para pilares aún no portados ====== */
.placeholder {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  height: 100%;
  color: #999;
  gap: 10px;
  text-align: center;
  padding: 40px;
}
.placeholder .big { font-size: 40px; opacity: 0.3; }
GAMEOF

cat > src/navegacion.js << 'GAMEOF'
// navegacion.js — Estructura de la barra lateral, portada de gam-shell.js.
// Misma navegación: secciones, 6 pilares, sub-vistas, estados "próximo".
// Cada item con vista "viva" tiene un `key` que App.jsx usa para enrutar.
// Los que aún no se portan llevan soon:true o simplemente muestran placeholder.

export const NAV = [
  { sec: "General" },
  { key: "resumen", label: "Resumen del día", icon: "home" },

  { sec: "Pilares" },
  {
    key: "seguridad", label: "Seguridad", icon: "shield",
    views: [
      { key: "seg-panorama", label: "Panorama (incidencia)" },
      { key: "seg-ciudadana", label: "Seguridad ciudadana" },
      { key: "seg-medios", label: "Medios" },
      { key: "seg-redes", label: "Redes sociales" },
      { key: "seg-catalogo", label: "Catálogo de fuentes" },
    ],
  },
  { key: "servicios", label: "Servicios Urbanos", icon: "wrench" },
  { key: "pc", label: "Protección Civil", icon: "alert" },
  {
    key: "comunicacion", label: "Comunicación / Percepción", icon: "msg",
    views: [
      { key: "com-opinion", label: "Opinión pública" },
      { key: "com-medios", label: "Medios" },
      { key: "com-redes", label: "Redes" },
    ],
  },
  { key: "electoral", label: "Electoral", icon: "vote", soon: true },
  { key: "financiero", label: "Eje financiero", icon: "money", soon: true },

  { sec: "Análisis" },
  { key: "mapa", label: "Mapa territorial", icon: "map" },

  { sec: "Sistema" },
  { key: "captura", label: "Captura de cifras", icon: "capture" },
  { key: "admin", label: "Administración", icon: "gear", soon: true },
];

// Íconos SVG (mismos paths que gam-shell.js)
export const ICONS = {
  home: '<path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/>',
  shield: '<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>',
  wrench: '<path d="M14.7 6.3a4 4 0 0 1-5.4 5.4L4 17l3 3 5.3-5.3a4 4 0 0 0 5.4-5.4z"/>',
  alert: '<path d="M10.29 3.86 1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/>',
  msg: '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/>',
  vote: '<rect x="3" y="4" width="18" height="4"/><path d="M5 8v12h14V8"/>',
  money: '<line x1="12" y1="1" x2="12" y2="23"/><path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/>',
  map: '<polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6"/><line x1="8" y1="2" x2="8" y2="18"/><line x1="16" y1="6" x2="16" y2="22"/>',
  capture: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.65 1.65 0 0 0 4.6 15a1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.65 1.65 0 0 0 9 4.6a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
};
GAMEOF

cat > src/Sidebar.jsx << 'GAMEOF'
// Sidebar.jsx — Barra lateral institucional GAM.
// Reconstruye gam-shell.js como componente React: secciones, pilares con
// acordeón de sub-vistas, estado activo, items "próximo".

import { NAV, ICONS } from "./navegacion";

function Icono({ name }) {
  return (
    <span
      className="icon"
      dangerouslySetInnerHTML={{
        __html: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ""}</svg>`,
      }}
    />
  );
}

export default function Sidebar({ activo, onSelect }) {
  return (
    <aside className="sidebar">
      <div className="sidebar-brand">
        <div className="brand-mark" />
        <div className="brand-text">
          Centro de Inteligencia
          <small>Gustavo A. Madero</small>
        </div>
      </div>

      <nav className="sidebar-nav">
        {NAV.map((item, i) => {
          if (item.sec) {
            return <div className="nav-section-label" key={`sec-${i}`}>{item.sec}</div>;
          }

          const esActivo = activo === item.key ||
            (item.views && item.views.some((v) => v.key === activo));

          if (item.soon) {
            return (
              <div className="nav-item soon" key={item.key}>
                <Icono name={item.icon} />
                <span className="label">
                  {item.label} <span className="badge-soon">· próximo</span>
                </span>
              </div>
            );
          }

          return (
            <div key={item.key}>
              <button
                className={`nav-item${esActivo ? " active" : ""}`}
                onClick={() => onSelect(item.key)}
              >
                <Icono name={item.icon} />
                <span className="label">{item.label}</span>
              </button>

              {/* Sub-vistas en acordeón cuando el pilar está activo */}
              {item.views && esActivo &&
                item.views.map((v) => (
                  <button
                    key={v.key}
                    className={`nav-item subview${activo === v.key ? " active" : ""}`}
                    onClick={() => onSelect(v.key)}
                  >
                    <span className="label">{v.label}</span>
                  </button>
                ))}
            </div>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <span className="fuerza">¡Late con Fuerza!</span><br />
        Sistema de Monitoreo Estratégico
      </div>
    </aside>
  );
}
GAMEOF

cat > src/MapaTerritorial.jsx << 'GAMEOF'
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
GAMEOF

cat > src/App.jsx << 'GAMEOF'
// App.jsx — Cascarón principal. Une la barra lateral con el área de contenido.
import { useState } from "react";
import Sidebar from "./Sidebar";
import MapaTerritorial from "./MapaTerritorial";
import "./identidad.css";

const VISTAS_CON_MAPA = new Set(["mapa", "resumen"]);
const TITULOS = {
  resumen: ["Resumen del día", "Panorama territorial de la Gustavo A. Madero"],
  mapa: ["Mapa territorial", "179 colonias de la Gustavo A. Madero"],
};

export default function App() {
  const [activo, setActivo] = useState("mapa");
  const [titulo, sub] = TITULOS[activo] || [
    "En construcción",
    "Esta sección se está reconstruyendo en React",
  ];

  return (
    <div className="app-shell">
      <Sidebar activo={activo} onSelect={setActivo} />
      <main className="content">
        <header className="content-header">
          <h1>{titulo}</h1>
          <p>{sub}</p>
        </header>
        <section className="content-body">
          {VISTAS_CON_MAPA.has(activo) ? (
            <MapaTerritorial />
          ) : (
            <div className="placeholder">
              <div className="big">🚧</div>
              <div>
                <strong>{titulo}</strong><br />
                Esta sección se reconstruirá a partir del panel HTML existente.
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  );
}
GAMEOF

cat > src/main.jsx << 'GAMEOF'
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import App from "./App.jsx";

createRoot(document.getElementById("root")).render(
  <StrictMode>
    <App />
  </StrictMode>
);
GAMEOF

# Variable de entorno: URL del backend
cat > .env << 'GAMEOF'
VITE_API_URL=http://localhost:3001
GAMEOF

# Limpiar archivos por defecto de Vite que no usamos
rm -f src/App.css src/index.css

echo ""
echo "✓ Frontend creado. Para arrancar:"
echo "    npm run dev"
echo "  Luego abre http://localhost:5173 (con el backend corriendo en :3001)"
