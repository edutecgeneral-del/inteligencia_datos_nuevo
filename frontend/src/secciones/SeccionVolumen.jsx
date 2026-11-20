import { useState, useEffect } from "react";
import { API, nf, paramsFiltros, nombreCandidato } from "./reporteUtils";
import { LineasMenciones } from "../graficosDigital";
import { opcionesCampana } from "../campanaActiva.js";

/*
 * SeccionVolumen — Volumen de menciones.
 *   - Gráfica de volumen diario (reusa LineasMenciones) con PICOS marcados (>2 desv. est.)
 *   - Tabla de detalle de picos con su tema detonante. Si no hay picos: "Sin picos".
 * Endpoint: /digital/reporte/volumen-picos
 */
const colorSent = (s) => s === "positivo" ? "#2d7a3e" : s === "negativo" ? "#b1252b" : "#7a7a7a";
const etiSent = (s) => s === "positivo" ? "Positivo" : s === "negativo" ? "Negativo" : s === "neutral" ? "Neutro" : "—";

function fechaLarga(iso) {
  if (!iso) return "—";
  const meses = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
  const s = String(iso).slice(0, 10);
  const [y, m, d] = s.split("-").map(Number);
  return `${d} ${meses[(m || 1) - 1]} ${y}`;
}

export default function SeccionVolumen({ filtros, candidatos }) {
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    const p = paramsFiltros(filtros);
    fetch(`${API}/reporte/volumen-picos?${p}`, opcionesCampana())
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (vivo) { setData(d); setEstado("listo"); } })
      .catch(() => { if (vivo) setEstado("error"); });
    return () => { vivo = false; };
  }, [filtros]);

  const nombre = nombreCandidato(filtros.candidato, candidatos);
  const serie = data?.serie || [];
  const picos = data?.picos || [];

  // candidatos para la gráfica: si hay filtro por candidato, solo ese; si no, todos
  const candsGrafica = filtros.candidato
    ? candidatos.filter((c) => String(c.id) === String(filtros.candidato))
    : candidatos;

  return (
    <section className="rep-sec">
      <div className="rep-sec-head">
        <div>
          <h3 className="rep-sec-t">Volumen de menciones</h3>
          <p className="rep-sec-s">{nombre}</p>
        </div>
      </div>

      {estado === "cargando" && <div className="rep-loader">Cargando volumen…</div>}
      {estado === "error" && <div className="rep-error">No se pudo cargar el volumen.</div>}
      {estado === "listo" && (
        <>
          {/* Gráfica de volumen con picos marcados */}
          <div className="rep-grafico-caja">
            <LineasMenciones serie={serie} candidatos={candsGrafica} picos={picos} eventos={data?.eventos || []} />
          </div>

          {/* Tabla de detalle de picos */}
          <div className="rep-subt">Detalle de picos</div>
          {picos.length === 0 ? (
            <div className="rep-vacio">Sin picos en el periodo con los filtros activos.</div>
          ) : (
            <div className="rep-tabla-scroll">
              <table className="rep-tabla-simple">
                <thead>
                  <tr><th>Fecha</th><th className="num">Volumen</th><th>Tema detonante</th><th>Sentimiento predominante</th></tr>
                </thead>
                <tbody>
                  {picos.map((p, i) => (
                    <tr key={i}>
                      <td>{fechaLarga(p.fecha)}</td>
                      <td className="num">{nf(p.menciones)}</td>
                      <td>{p.tema_detonante}</td>
                      <td><span className="rep-badge" style={{ background: colorSent(p.sentimiento) }}>{etiSent(p.sentimiento)}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
