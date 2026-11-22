// RepresentantesCobertura.jsx — pestaña «Representantes» del panel de Altas.
// Muestra cada casilla del ámbito de la campaña y quién la cubre el día de la jornada:
// su representante de casilla (capturista con UNA casilla) y el representante general
// (capturista con VARIAS). Los representantes se cargan como cualquier capturista, desde
// «Alta individual», «Carga masiva» (columna Casillas) o editándolos en el Directorio.
import { useEffect, useMemo, useState } from "react";
import { etiquetaCasilla } from "./DirectorioCapturistas.jsx";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api";
const PASO = 200;

const FILTROS = [
  { clave: "", nombre: "Todas las casillas" },
  { clave: "sin_casilla", nombre: "Sin representante de casilla" },
  { clave: "sin_nadie", nombre: "Sin ningún representante" },
];

const nombres = (lista) => (lista || []).map((r) => r.nombre).join(", ");

export default function RepresentantesCobertura({ campanaId, version }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState("");
  const [filtro, setFiltro] = useState("");
  const [seccion, setSeccion] = useState("");
  const [mostrar, setMostrar] = useState(PASO);
  const cabecera = campanaId != null ? { "x-campana-id": String(campanaId) } : {};

  useEffect(() => {
    setDatos(null); setError("");
    fetch(`${API}/defensa/cobertura`, { credentials: "include", headers: cabecera })
      .then((r) => r.json())
      .then((d) => { if (d.ok) setDatos(d); else setError(d.error || "No se pudo cargar"); })
      .catch(() => setError("No se pudo conectar con el servidor"));
  }, [campanaId, version]);

  const filas = useMemo(() => {
    const todas = datos?.casillas || [];
    const s = seccion.trim();
    return todas.filter((c) => {
      if (s && String(c.seccion) !== s.replace(/^0+/, "")) return false;
      if (filtro === "sin_casilla" && c.de_casilla.length) return false;
      if (filtro === "sin_nadie" && (c.de_casilla.length || c.generales.length)) return false;
      return true;
    });
  }, [datos, filtro, seccion]);

  useEffect(() => { setMostrar(PASO); }, [filtro, seccion]);

  const descargarFaltantes = () => {
    const faltan = (datos?.casillas || []).filter((c) => !c.de_casilla.length);
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const csv = "﻿" + ["Sección,Casilla,Tipo,Ubicación,Domicilio,Representante general",
      ...faltan.map((c) => [c.seccion, etiquetaCasilla(c.casilla).replace(" ", "-"), c.tipo, c.ubicacion, c.domicilio, nombres(c.generales)]
        .map(esc).join(","))].join("\n");
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "casillas-sin-representante.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  if (error) return <div className="dir-error">{error}</div>;
  if (!datos) return <div className="dir-vacio">Cargando casillas…</div>;

  const r = datos.resumen || {};
  if (!r.casillas) {
    return <div className="dir-vacio">No hay casillas cargadas para el ámbito de esta campaña.</div>;
  }

  return (
    <div className="rep">
      <p className="rep-explica">
        Los representantes son capturistas con casillas asignadas: <b>una casilla</b> = representante de casilla,
        <b> varias</b> = representante general. Asígnalas al dar de alta (individual o por CSV, columna «Casillas»)
        o editando a la persona en el Directorio.
      </p>

      <div className="rep-kpis">
        <div className="rep-kpi"><span className="rep-kpi-n">{r.casillas}</span><span className="rep-kpi-l">Casillas del ámbito</span></div>
        <div className="rep-kpi ok"><span className="rep-kpi-n">{r.con_representante}</span>
          <span className="rep-kpi-l">Con representante de casilla ({r.pct_con_representante ?? 0}%)</span></div>
        <div className="rep-kpi medio"><span className="rep-kpi-n">{r.solo_general}</span><span className="rep-kpi-l">Solo con general</span></div>
        <div className="rep-kpi mal"><span className="rep-kpi-n">{r.sin_nadie}</span><span className="rep-kpi-l">Sin ningún representante</span></div>
        <div className="rep-kpi"><span className="rep-kpi-n">{r.representantes_casilla}</span><span className="rep-kpi-l">Representantes de casilla</span></div>
        <div className="rep-kpi"><span className="rep-kpi-n">{r.representantes_generales}</span><span className="rep-kpi-l">Representantes generales</span></div>
      </div>

      <div className="rep-controles">
        <input className="tdir-buscar" inputMode="numeric" placeholder="Sección" aria-label="Filtrar por sección"
          value={seccion} onChange={(e) => setSeccion(e.target.value.replace(/\D/g, ""))} />
        <select value={filtro} onChange={(e) => setFiltro(e.target.value)} aria-label="Filtrar casillas">
          {FILTROS.map((f) => <option key={f.clave} value={f.clave}>{f.nombre}</option>)}
        </select>
        <button className="csv-plantilla" onClick={descargarFaltantes} disabled={!(r.casillas - r.con_representante)}>
          ↓ Casillas sin representante de casilla (CSV)
        </button>
      </div>

      <div className="tdir-conteo">{filas.length} casillas</div>
      <div className="tdir-scroll">
        <table className="tdir-tabla rep-tabla">
          <thead>
            <tr><th>Sección</th><th>Casilla</th><th>Ubicación</th><th>Representante de casilla</th><th>Representante general</th></tr>
          </thead>
          <tbody>
            {filas.length === 0 && <tr><td colSpan={5} className="tdir-vacio">No hay casillas que coincidan.</td></tr>}
            {filas.slice(0, mostrar).map((c) => (
              <tr key={c.casilla} className={c.de_casilla.length ? "" : c.generales.length ? "rep-medio" : "rep-mal"}>
                <td className="tdir-num">{c.seccion}</td>
                <td>{c.tipo || etiquetaCasilla(c.casilla)}</td>
                <td className="rep-ubic" title={c.domicilio || ""}>{c.ubicacion || "—"}</td>
                <td>{c.de_casilla.length ? nombres(c.de_casilla) : <span className="rep-falta">Falta</span>}</td>
                <td>{c.generales.length ? nombres(c.generales) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {filas.length > mostrar && (
        <button className="rep-mas" onClick={() => setMostrar((m) => m + PASO)}>
          Mostrar más ({filas.length - mostrar} restantes)
        </button>
      )}
    </div>
  );
}
