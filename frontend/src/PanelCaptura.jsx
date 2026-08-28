// PanelCaptura.jsx
// Contenedor del módulo CAPTURA. Agrupa las pantallas de captura en pestañas (como Diagnóstico).
// Hoy: Movilización (lista). Las demás (Actividades, Rutas, Metas) quedan declaradas y se
// activan al construirlas — agregar una nueva sección es una línea en SECCIONES.
import { useState } from "react";
import CapturaMovilizacion from "./CapturaMovilizacion.jsx";
import "./PanelCaptura.css";

// Cada sección: clave, etiqueta, componente (o null si aún no existe).
const SECCIONES = [
  { clave: "movilizacion", nombre: "Movilización", Comp: CapturaMovilizacion },
  { clave: "actividades",  nombre: "Actividades",  Comp: null },
  { clave: "rutas",        nombre: "Rutas",        Comp: null },
  { clave: "metas",        nombre: "Metas",        Comp: null },
];

export default function PanelCaptura({ contexto }) {
  const [tab, setTab] = useState("movilizacion");
  // Campaña activa: primera membresía del contexto; respaldo a la campaña de prueba (1).
  const campanaId = contexto?.membresias?.[0]?.campana_id ?? 1;

  const activa = SECCIONES.find((s) => s.clave === tab) || SECCIONES[0];

  return (
    <div className="pcap">
      <div className="pcap-tabs">
        {SECCIONES.map((s) => (
          <button key={s.clave}
            className={"pcap-tab" + (tab === s.clave ? " on" : "") + (s.Comp ? "" : " deshab")}
            onClick={() => s.Comp && setTab(s.clave)}
            disabled={!s.Comp}>
            {s.nombre}{!s.Comp && <span className="pcap-pronto">pronto</span>}
          </button>
        ))}
      </div>

      <div className="pcap-cuerpo">
        {activa.Comp
          ? <activa.Comp campanaId={campanaId} contexto={contexto} />
          : <div className="pcap-vacio">Esta sección de captura aún no está disponible.</div>}
      </div>
    </div>
  );
}
