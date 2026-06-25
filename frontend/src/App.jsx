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
