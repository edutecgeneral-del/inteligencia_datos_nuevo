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
