import "./ReporteDigital.css";
import SeccionCifras from "./secciones/SeccionCifras";
import SeccionDesglose from "./secciones/SeccionDesglose";
import SeccionPlataformas from "./secciones/SeccionPlataformas";
import SeccionVolumen from "./secciones/SeccionVolumen";
import SeccionComparativo from "./secciones/SeccionComparativo";

/*
 * ReporteDigital — Vista Reporte del Monitoreo Digital (Social Listening).
 * ORQUESTADOR: recibe los filtros del monitor, los agrupa y monta las secciones en orden.
 * Cada apartado es un componente propio en ./secciones/ (fácil de ajustar por separado).
 *
 * Orden actual:
 *   1. Cifras principales          ✅ SeccionCifras
 *   2. Desglose de publicaciones   ✅ SeccionDesglose
 *   3. Distribución por plataforma ✅ SeccionPlataformas
 *   4. Volumen de menciones        ✅ SeccionVolumen
 *   +  Comparativo de conversación ✅ SeccionComparativo (cuadro temporal)
 *   (las demás secciones del informe se agregan aquí conforme se construyan)
 */
export default function ReporteDigital({
  ambito, candidato, candidatos = [], desde, hasta,
  plataforma, origen, tipo, sentimiento, temaId,
}) {
  const filtros = { ambito, candidato, desde, hasta, plataforma, origen, tipo, sentimiento, temaId };

  return (
    <div className="rep">
      <div className="rep-barra no-print">
        <span className="rep-barra-info">Reporte de Social Listening</span>
        <button className="rep-descargar" onClick={() => window.print()}>⬇ Descargar / Imprimir PDF</button>
      </div>

      <div className="rep-doc">
        <SeccionCifras filtros={filtros} candidatos={candidatos} />
        <SeccionDesglose filtros={filtros} candidatos={candidatos} />
        <SeccionPlataformas filtros={filtros} candidatos={candidatos} />
        <SeccionVolumen filtros={filtros} candidatos={candidatos} />
        <SeccionComparativo filtros={filtros} candidatos={candidatos} />
      </div>
    </div>
  );
}
