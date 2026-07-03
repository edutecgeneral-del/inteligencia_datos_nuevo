// App.jsx — Cascarón principal. Une la barra lateral con el área de contenido.
// "resumen" trae su PROPIA barra superior (topbar + pestañas), por eso esa vista
// se renderiza sin el encabezado genérico. El resto de vistas sí lo usan.
import { useState } from "react";
import Sidebar from "./Sidebar";
import MapaTerritorial from "./MapaTerritorial";
import ResumenDelDia from "./ResumenDelDia";
import "./identidad.css";

const TITULOS = {
  mapa: ["Mapa territorial", "179 colonias de la Gustavo A. Madero"],
};

export default function App() {
  const [activo, setActivo] = useState("resumen");
  const [colapsado, setColapsado] = useState(false);

  const esResumen = activo === "resumen";
  const [titulo, sub] = TITULOS[activo] || [
    "En construcción",
    "Esta sección se está reconstruyendo en React",
  ];

  function renderVista() {
    if (activo === "resumen") return <ResumenDelDia />;
    if (activo === "mapa") return <MapaTerritorial />;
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
        {/* La vista "resumen" trae su propia barra superior; las demás usan el encabezado genérico */}
        {!esResumen && (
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
