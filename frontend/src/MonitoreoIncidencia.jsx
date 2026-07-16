/*
 * MonitoreoIncidencia — Bloque "Monitoreo 1 · Incidencia delictiva".
 *
 * Versión compacta para la rejilla 2×2. Lee de SSC_DATA (datos reales del
 * backend vía series.json). El detalle completo (a la baja / al alza, todo
 * el desglose) vive en la vista de detalle que abre "Ver detalle".
 *
 * Props:
 *   ssc       -> SSC_DATA[periodo]  (objeto del periodo activo)
 *   periodo   -> "dia" | "semana" | "mes"
 *   setPeriodo
 *   onDetalle -> callback
 */

const PERIODOS = [
  ["dia", "Día"],
  ["semana", "Semana"],
  ["mes", "Mes"],
];
const PERIODO_LABELS = { dia: "del día", semana: "de la semana", mes: "del mes" };

const fmt = (n) => (n != null ? n.toLocaleString("es-MX") : "—");
const fmtPct = (p) => (p > 0 ? "+" : "") + p.toFixed(1) + "%";

export default function MonitoreoIncidencia({ ssc, periodo, setPeriodo, onDetalle }) {
  if (!ssc) {
    return (
      <div className="vg-resumen vg-monitoreo-bloque">
        <div className="vg-resumen-body"><div className="vg-empty">Sin datos de incidencia.</div></div>
      </div>
    );
  }
  const baja = ssc.variacion_pct < 0;
  // Para el bloque compacto: 2 delitos alto impacto (los de mayor magnitud) y 2 de bajo
  const altoImpacto = [...(ssc.alto_al_alza || []), ...(ssc.alto_a_baja || [])].slice(0, 2);
  const bajoImpacto = (ssc.bajo_impacto || []).slice(0, 2);

  return (
    <div className="vg-resumen vg-monitoreo-bloque">
      <div className="vg-resumen-header">
        <div className="vg-resumen-head-left">
          <div className="vg-resumen-label">Monitoreo 1</div>
          <div className="vg-resumen-title">Incidencia delictiva</div>
        </div>
        <div className="vg-periodo-toggle">
          {PERIODOS.map(([p, lbl]) => (
            <button
              key={p}
              className={"vg-periodo-btn" + (periodo === p ? " active" : "")}
              onClick={() => setPeriodo(p)}
            >
              {lbl}
            </button>
          ))}
        </div>
      </div>

      <div className="vg-resumen-body vg-bloque-body">
        {/* Total + variación */}
        <div className="vg-kpis-mini">
          <div className="vg-kpi-mini">
            <div className="vg-kpi-mini-label">Total {PERIODO_LABELS[periodo]}</div>
            <div className="vg-kpi-mini-value">{fmt(ssc.total)}</div>
            <div className="vg-kpi-mini-foot"><span className="vg-kpi-trend">{ssc.total_anterior} → {ssc.total}</span></div>
          </div>
          <div className="vg-kpi-mini">
            <div className="vg-kpi-mini-label">Variación</div>
            <div className="vg-kpi-mini-value" style={{ color: baja ? "#2d7a3e" : "#a32d2d" }}>
              {baja ? "▼" : "▲"} {fmtPct(ssc.variacion_pct)}
            </div>
            <div className="vg-kpi-mini-foot"><span className="vg-kpi-trend">vs período anterior</span></div>
          </div>
        </div>

        {/* Alto | bajo impacto lado a lado */}
        <div className="vg-impacto-row">
          <div className="vg-impacto-col">
            <div className="vg-impacto-titulo alto">Alto impacto</div>
            <ul className="vg-lista-datos">
              {altoImpacto.length ? altoImpacto.map((d, i) => (
                <li key={i}><span className="vg-lista-nombre">{d.nombre}</span><span className="vg-lista-valor">{fmt(d.actual)}</span></li>
              )) : <li><span className="vg-lista-nombre" style={{ fontStyle: "italic" }}>Sin datos</span></li>}
            </ul>
          </div>
          <div className="vg-impacto-col">
            <div className="vg-impacto-titulo bajo">Bajo impacto</div>
            <ul className="vg-lista-datos">
              {bajoImpacto.map((d, i) => (
                <li key={i}><span className="vg-lista-nombre">{d.nombre}</span><span className="vg-lista-valor">{fmt(d.actual)}</span></li>
              ))}
            </ul>
          </div>
        </div>

        {/* Top 5 colonias */}
        <div className="vg-lista-titulo">Top 5 colonias</div>
        <ul className="vg-lista-datos">
          {(ssc.top_colonias || []).slice(0, 3).map((c, i) => (
            <li key={i}><span className="vg-lista-nombre">{c.nombre}</span><span className="vg-lista-valor">{fmt(c.casos)}</span></li>
          ))}
        </ul>

        <button className="vg-btn-detalle" onClick={() => onDetalle?.("incidencia")}>Ver detalle</button>
      </div>
    </div>
  );
}
