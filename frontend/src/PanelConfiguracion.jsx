// PanelConfiguracion.jsx — Módulo «Configuración de campaña» (fase 5f).
//
// Lo que usan varios módulos de la campaña y se da de alta una sola vez:
//   · Candidatos: el propio, los de oposición y las opciones solo de encuesta («No sabe / Ninguno»).
//     Los leen Diagnóstico, Encuestas, Digital y Mediático.
//   · Temas de debate: la taxonomía con la que Digital y Mediático clasifican menciones.
// Lo propio de cada módulo se configura dentro de él (Agenda, Control Legal, Territorio,
// Encuestas, Digital). Edita el admin de la campaña o el superusuario (permiso 'configurar');
// el módulo solo se lista a quien tiene ese permiso en la campaña elegida.
import ConfiguracionCampana, { SECCIONES_COMUNES } from "./ConfiguracionCampana.jsx";
import "./PanelConfiguracion.css";

export default function PanelConfiguracion({ campana }) {
  const puede = campana?.permisos?.configurar === true;
  return (
    <div className="pcf">
      <div className="pcf-barra">
        <h2 className="pcf-titulo">Configuración de campaña</h2>
        <p className="pcf-sub">{campana?.nombre}{!puede && " · Solo lectura"}</p>
      </div>
      <ConfiguracionCampana secciones={SECCIONES_COMUNES} />
    </div>
  );
}
