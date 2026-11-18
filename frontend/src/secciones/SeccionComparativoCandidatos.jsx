import { useState, useEffect } from "react";
import { API, nf, nfM, paramsFiltros } from "./reporteUtils";
import { opcionesCampana } from "../campanaActiva.js";

/*
 * SeccionComparativoCandidatos — Comparativo de conversación POR CANDIDATO.
 *   - Filas: 6 métricas + fila "Tendencia"
 *   - Columnas: cada candidato + una columna de DIFERENCIA (postulante − adversario) por adversario
 *   - Granularidad + selector de periodo puntual (un solo fetch; cambiar periodo no recarga)
 *   - Tendencia: periodo seleccionado vs anterior, por candidato, según alcance
 * Endpoint: /digital/reporte/comparativo-candidatos
 */
const GRANULARIDADES = [
  { clave: "hora", nombre: "Hora" }, { clave: "dia", nombre: "Día" },
  { clave: "semana", nombre: "Semana" }, { clave: "mes", nombre: "Mes" }, { clave: "anio", nombre: "Año" },
];

function etiquetaPeriodo(iso, gran) {
  if (!iso) return "—";
  const meses = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
  const s = String(iso);
  const y = Number(s.slice(0,4)), m = Number(s.slice(5,7)), d = Number(s.slice(8,10)), h = s.slice(11,13);
  if (gran === "hora") return `${d} ${meses[(m||1)-1]} ${h}:00`;
  if (gran === "dia" || gran === "semana") return `${d} ${meses[(m||1)-1]} ${y}`;
  if (gran === "mes") return `${meses[(m||1)-1]} ${y}`;
  if (gran === "anio") return String(y);
  return s.slice(0,10);
}

export default function SeccionComparativoCandidatos({ filtros }) {
  const [granularidad, setGranularidad] = useState("dia");
  const [periodoSel, setPeriodoSel] = useState(null);
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");

  useEffect(() => {
    let vivo = true;
    setEstado((prev) => (data ? prev : "cargando"));
    setPeriodoSel(null);
    const p = paramsFiltros({ ...filtros, candidato: null });
    p.delete("candidato_id");
    p.set("granularidad", granularidad);
    fetch(`${API}/reporte/comparativo-candidatos?${p}`, opcionesCampana())
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (vivo) { setData(d); setEstado("listo"); } })
      .catch(() => { if (vivo) setEstado("error"); });
    return () => { vivo = false; };
  }, [filtros, granularidad]);

  const candidatos = data?.candidatos || [];
  const periodos = data?.periodos || [];
  const valoresPorPeriodo = data?.valores_por_periodo || {};
  const periodoActivo = periodoSel || data?.periodo_default || null;
  const valores = (periodoActivo && valoresPorPeriodo[periodoActivo]) || {};

  // periodo anterior (para la tendencia): el siguiente en la lista (está ordenada desc)
  const idxActivo = periodos.indexOf(periodoActivo);
  const periodoPrevio = idxActivo >= 0 && idxActivo < periodos.length - 1 ? periodos[idxActivo + 1] : null;
  const valoresPrev = (periodoPrevio && valoresPorPeriodo[periodoPrevio]) || {};

  // el postulante (candidato propio) para las columnas de diferencia
  const postulante = candidatos.find((c) => c.es_postulante);
  const adversarios = candidatos.filter((c) => !c.es_postulante);

  const FILAS = [
    { clave: "menciones", nombre: "Menciones", fmt: nf, invertir: false },
    { clave: "alcance", nombre: "Alcance", fmt: nfM, invertir: false },
    { clave: "impresiones", nombre: "Impresiones", fmt: nfM, invertir: false },
    { clave: "pos_pct", nombre: "Sentimiento positivo", fmt: (v) => (v ?? 0) + "%", clase: "pos", invertir: false },
    { clave: "neg_pct", nombre: "Sentimiento negativo", fmt: (v) => (v ?? 0) + "%", clase: "neg", invertir: true },
    { clave: "neu_pct", nombre: "Sentimiento neutro", fmt: (v) => (v ?? 0) + "%", clase: "neu", invertir: false },
  ];

  // diferencia postulante − adversario, con color (verde favorece al postulante; invertido en negativo)
  function celdaDiferencia(fila, advId) {
    if (!postulante) return <td className="rep-td-val">—</td>;
    const vp = (valores[postulante.id] || {})[fila.clave] ?? 0;
    const va = (valores[advId] || {})[fila.clave] ?? 0;
    const dif = vp - va;
    let dir = dif > 0 ? "up" : dif < 0 ? "down" : "";
    if (fila.invertir) dir = dif > 0 ? "down" : dif < 0 ? "up" : ""; // en negativo, más es peor
    const signo = dif > 0 ? "+" : "";
    const txt = (fila.clave.endsWith("_pct")) ? `${signo}${dif} pts.`
              : (fila.clave === "alcance" || fila.clave === "impresiones") ? `${signo}${nfM(Math.abs(dif) === dif ? dif : dif)}`
              : `${signo}${nf(dif)}`;
    return <td className={"rep-td-dif " + dir}>{dif === 0 ? "—" : txt}</td>;
  }

  // tendencia de alcance por candidato: periodo actual vs anterior
  function tendencia(candId) {
    if (!periodoPrevio) return { txt: "Primer período de medición", dir: "primero" };
    const act = (valores[candId] || {}).alcance ?? 0;
    const prev = (valoresPrev[candId] || {}).alcance ?? 0;
    if (prev === 0 && act === 0) return { txt: "Sin actividad", dir: "" };
    const cambio = prev > 0 ? (act - prev) / prev : (act > 0 ? 1 : 0);
    if (cambio > 0.05) return { txt: "Crecimiento de alcance", dir: "up" };
    if (cambio < -0.05) return { txt: "Decremento de alcance", dir: "down" };
    return { txt: "Alcance estable", dir: "" };
  }

  return (
    <section className="rep-sec">
      <div className="rep-sec-head">
        <div>
          <h3 className="rep-sec-t">Comparativo de conversación por candidato</h3>
          <p className="rep-sec-s">
            Todos los candidatos · {GRANULARIDADES.find((g) => g.clave === granularidad)?.nombre.toLowerCase()}
            {periodoActivo ? ` · ${etiquetaPeriodo(periodoActivo, granularidad)}` : ""}
          </p>
        </div>
        <div className="rep-gran no-print">
          {GRANULARIDADES.map((g) => (
            <button key={g.clave}
              className={"rep-gran-b" + (granularidad === g.clave ? " on" : "")}
              onClick={() => setGranularidad(g.clave)}>{g.nombre}</button>
          ))}
        </div>
      </div>

      {estado === "listo" && periodos.length > 0 && (
        <div className="rep-periodo-sel no-print">
          <label>Periodo:</label>
          <select value={periodoActivo || ""} onChange={(e) => setPeriodoSel(e.target.value)}>
            {periodos.map((p, i) => <option key={i} value={p}>{etiquetaPeriodo(p, granularidad)}</option>)}
          </select>
        </div>
      )}

      {estado === "cargando" && !data && <div className="rep-loader">Cargando…</div>}
      {estado === "error" && <div className="rep-error">No se pudo cargar.</div>}
      {estado === "listo" && candidatos.length === 0 && (
        <div className="rep-vacio">No hay candidatos registrados para esta campaña.</div>
      )}
      {estado === "listo" && candidatos.length > 0 && (
        <div className="rep-tabla-scroll">
          <table className="rep-tabla rep-tabla-estable">
            <thead>
              <tr>
                <th className="rep-th-metrica">Métrica</th>
                {candidatos.map((c) => (
                  <th key={c.id} className="rep-th-periodo" style={{ borderBottom: `3px solid ${c.color || "#56132C"}` }}>
                    {c.nombre}{c.es_postulante ? " ●" : ""}
                  </th>
                ))}
                {/* columnas de diferencia: una por adversario (solo si hay postulante y adversarios) */}
                {postulante && adversarios.map((a) => (
                  <th key={"dif" + a.id} className="rep-th-dif">Dif. vs {a.nombre.split(" ")[0]}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {FILAS.map((fila) => (
                <tr key={fila.clave} className={fila.clase ? "rep-fila-" + fila.clase : ""}>
                  <td className="rep-td-metrica">{fila.nombre}</td>
                  {candidatos.map((c) => {
                    const v = valores[c.id] || {};
                    return <td key={c.id} className="rep-td-val">{fila.fmt(v[fila.clave])}</td>;
                  })}
                  {postulante && adversarios.map((a) => (
                    <span key={"d" + a.id} style={{ display: "contents" }}>{celdaDiferencia(fila, a.id)}</span>
                  ))}
                </tr>
              ))}
              {/* Fila de tendencia */}
              <tr className="rep-fila-tendencia">
                <td className="rep-td-metrica">Tendencia</td>
                {candidatos.map((c) => {
                  const t = tendencia(c.id);
                  return <td key={c.id} className={"rep-td-tend " + t.dir}>{t.txt}</td>;
                })}
                {postulante && adversarios.map((a) => <td key={"td" + a.id} className="rep-td-dif">—</td>)}
              </tr>
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
