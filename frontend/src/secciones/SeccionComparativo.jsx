import { useState, useEffect } from "react";
import { API, nf, nfM, paramsFiltros, nombreCandidato } from "./reporteUtils";
import { opcionesCampana } from "../campanaActiva.js";

/*
 * SeccionComparativo — Apartado 3 del Reporte: Comparativo de conversación.
 * Cuadro temporal: 6 métricas en filas, columnas por granularidad (hora/día/semana/mes/año).
 * "Hora" es automático: timeline (1-2 días) o patrón acumulado 0-23 (rango largo).
 * Usa los filtros del monitor. Endpoint: /digital/reporte/resumen-temporal
 */

const GRANULARIDADES = [
  { clave: "hora", nombre: "Hora" },
  { clave: "dia", nombre: "Día" },
  { clave: "semana", nombre: "Semana" },
  { clave: "mes", nombre: "Mes" },
  { clave: "anio", nombre: "Año" },
];

// Encabezado de columna según granularidad y modo (timeline vs patrón)
function etiquetaColumna(col, gran, modoHora) {
  const meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
  if (gran === "hora") {
    if (modoHora === "patron") {
      if (col.hora == null) return "—";
      return String(col.hora).padStart(2, "0") + ":00";
    }
    if (!col.periodo) return "—";
    const iso = String(col.periodo);
    const dd = Number(iso.slice(8, 10));
    const mm = Number(iso.slice(5, 7));
    const hh = iso.slice(11, 13);
    return `${dd} ${meses[(mm || 1) - 1]} ${hh}:00`;
  }
  if (!col.periodo) return "—";
  const iso = String(col.periodo).slice(0, 10);
  const [y, m, dd] = iso.split("-").map(Number);
  if (gran === "dia" || gran === "semana") return `${dd} ${meses[(m || 1) - 1]}`;
  if (gran === "mes") return `${meses[(m || 1) - 1]} ${y}`;
  if (gran === "anio") return String(y);
  return iso;
}

export default function SeccionComparativo({ filtros, candidatos }) {
  const [granularidad, setGranularidad] = useState("dia");
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");
  const [err, setErr] = useState("");

  useEffect(() => {
    let vivo = true;
    setEstado((prev) => (data ? prev : "cargando")); // loader solo en 1a carga; no colapsa al cambiar granularidad
    const p = paramsFiltros(filtros);
    p.set("granularidad", granularidad);
    fetch(`${API}/reporte/resumen-temporal?${p}`, opcionesCampana())
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { if (vivo) { setData(d); setEstado("listo"); } })
      .catch((e) => { if (vivo) { setErr(e.message); setEstado("error"); } });
    return () => { vivo = false; };
  }, [filtros, granularidad]);

  const columnas = data?.columnas || [];
  const nombre = nombreCandidato(filtros.candidato, candidatos);

  const FILAS = [
    { clave: "menciones", nombre: "Menciones", fmt: nf },
    { clave: "alcance", nombre: "Alcance", fmt: nfM },
    { clave: "impresiones", nombre: "Impresiones", fmt: nfM },
    { clave: "pos_pct", nombre: "Sentimiento positivo", fmt: (v) => v + "%", clase: "pos" },
    { clave: "neg_pct", nombre: "Sentimiento negativo", fmt: (v) => v + "%", clase: "neg" },
    { clave: "neu_pct", nombre: "Sentimiento neutro", fmt: (v) => v + "%", clase: "neu" },
  ];

  return (
    <section className="rep-sec">
      <div className="rep-sec-head">
        <div>
          <h3 className="rep-sec-t">Comparativo de conversación</h3>
          <p className="rep-sec-s">{nombre} · por {GRANULARIDADES.find((g) => g.clave === granularidad)?.nombre.toLowerCase()}</p>
        </div>
        <div className="rep-gran no-print">
          {GRANULARIDADES.map((g) => (
            <button key={g.clave}
              className={"rep-gran-b" + (granularidad === g.clave ? " on" : "")}
              onClick={() => setGranularidad(g.clave)}>{g.nombre}</button>
          ))}
        </div>
      </div>

      {estado === "cargando" && !data && <div className="rep-loader">Cargando…</div>}
      {estado === "error" && <div className="rep-error">No se pudo cargar: {err}</div>}
      {estado === "listo" && columnas.length === 0 && (
        <div className="rep-vacio">Sin datos para este periodo. Ajusta los filtros o la granularidad.</div>
      )}
      {estado === "listo" && columnas.length > 0 && (
        <div className="rep-tabla-scroll">
          <table className="rep-tabla">
            <thead>
              <tr>
                <th className="rep-th-metrica">Métrica</th>
                {columnas.map((c, i) => (
                  <th key={i} className="rep-th-periodo">{etiquetaColumna(c, granularidad, data?.modo_hora)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {FILAS.map((fila) => (
                <tr key={fila.clave} className={fila.clase ? "rep-fila-" + fila.clase : ""}>
                  <td className="rep-td-metrica">{fila.nombre}</td>
                  {columnas.map((c, i) => (
                    <td key={i} className="rep-td-val">{fila.fmt(c[fila.clave])}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
