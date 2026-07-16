// App.jsx — Cascarón principal. Une la barra lateral con el área de contenido.
// "resumen" y "seguridad" traen su PROPIA barra superior (topbar + pestañas), por eso
// esas vistas se renderizan sin el encabezado genérico. El resto de vistas sí lo usan.
import { useState } from "react";
import Sidebar from "./Sidebar";
import MapaTerritorial from "./MapaTerritorial";
import ResumenDelDia from "./ResumenDelDia";
import PanelSeguridad from "./PanelSeguridad";
import PanelServiciosUrbanos from "./PanelServiciosUrbanos";
import PanelProteccionCivil from "./PanelProteccionCivil";
import "./identidad.css";

const TITULOS = {
  mapa: ["Mapa territorial", "179 colonias de la Gustavo A. Madero"],
};

// ¿La vista activa pertenece al panel de Seguridad? (key "seguridad" o sus sub-vistas seg-*)
const esSeguridad = (activo) => activo === "seguridad" || activo.startsWith("seg-");

// ¿La vista activa pertenece a Servicios Urbanos? (key "servicios" o sus sub-vistas su-*)
const esServicios = (activo) => activo === "servicios" || activo.startsWith("su-");

// ¿La vista activa pertenece a Protección Civil? (key "pc" o sus sub-vistas pc-*)
const esProteccion = (activo) => activo === "pc" || activo.startsWith("pc-");

export default function App() {
  const [activo, setActivo] = useState("resumen");
  const [colapsado, setColapsado] = useState(false);

  // Vistas que traen su propia barra superior (sin encabezado genérico)
  const barraPropia =
    activo === "resumen" || esSeguridad(activo) || esServicios(activo) || esProteccion(activo);
  const [titulo, sub] = TITULOS[activo] || [
    "En construcción",
    "Esta sección se está reconstruyendo en React",
  ];

  function renderVista() {
    if (activo === "resumen") return <ResumenDelDia />;
    if (activo === "mapa") return <MapaTerritorial />;
    if (esSeguridad(activo)) return <PanelSeguridad />;
    if (esServicios(activo)) return <PanelServiciosUrbanos municipioId={1} />;
    if (esProteccion(activo)) return <PanelProteccionCivil municipioId={1} />;
    return (
      <div className="placeholder">
        <div className="big">🚧</div>
        <div>
          <strong>{titulo}</strong>
          <br />
          Esta sección se reconstruirá a partir del panel HTML existente.
        </div>
      </div>
    );
  }

  return (
    <div className="app-shell">
      <Sidebar
        activo={activo}
        onSelect={setActivo}
        colapsado={colapsado}
        onToggle={() => setColapsado((v) => !v)}
      />
      <main className="content">
        {/* "resumen", "seguridad", "servicios" y "pc" traen su propia barra superior; las demás usan el encabezado genérico */}
        {!barraPropia && (
          <header className="content-header">
            <h1>{titulo}</h1>
            <p>{sub}</p>
          </header>
        )}
        <section className="content-body">{renderVista()}</section>
      </main>
    </div>
  );
}
