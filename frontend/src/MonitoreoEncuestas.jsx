import { useState } from "react";

/*
 * MonitoreoEncuestas — Bloque "Monitoreo 3 · Percepción por encuestas".
 *
 * Percepción medida con rigor estadístico (ENSU trimestral, ENVIPE anual).
 * NO se mezcla con la percepción mediática del Monitoreo 4 (lo advierte el doc).
 * Abajo: mini-tendencia del % de sensación de inseguridad por periodo.
 *
 * IMPORTANTE: la ENSU/ENVIPE son representativas a nivel municipio, NO por
 * colonia — por eso este bloque no lleva "top colonias", lleva tendencia.
 *
 * Datos por props (placeholder hoy, backend después). Forma:
 *   datos[periodo] = {
 *     kpis: {
 *       inseguridad_ensu:     { valor, fuente, variacion, periodo },
 *       victimizacion_envipe: { valor, fuente, variacion, periodo },
 *       confianza:            { valor, fuente, variacion, periodo },
 *     },
 *     tendencia: [ { periodo, pct } ]   // % inseguridad por trimestre/año
 *   }
 */

const PERIODOS = [
  ["trimestre", "Trim"],
  ["anual", "Anual"],
];

const fmtVar = (v) => (v == null ? "" : (v > 0 ? "↑" : v < 0 ? "↓" : "→") + Math.abs(v));
const varColor = (v, invertido) => {
  // Para inseguridad/victimización: subir es malo (rojo). Para confianza: subir es bueno (verde).
  if (v == null || v === 0) return "var(--gam-ink-soft)";
  const bueno = invertido ? v < 0 : v > 0;
  return bueno ? "#2d7a3e" : "#a32d2d";
};

/* Genera los puntos del polyline a partir de la serie */
function puntosTendencia(serie, w, h, pad) {
  if (!serie || serie.length < 2) return "";
  const vals = serie.map((s) => s.pct);
  const min = Math.min(...vals) - 2;
  const max = Math.max(...vals) + 2;
  const rango = max - min || 1;
  const paso = (w - pad * 2) / (serie.length - 1);
  return serie
    .map((s, i) => {
      const x = pad + i * paso;
      const y = h - 14 - ((s.pct - min) / rango) * (h - 24);
      return `${x.toFixed(0)},${y.toFixed(0)}`;
    })
    .join(" ");
}

export default function MonitoreoEncuestas({ datos, periodo, setPeriodo, onDetalle }) {
  const d = datos?.[periodo];
  const k = d?.kpis;
  const serie = d?.tendencia || [];

  const W = 260, H = 56, PAD = 10;
  const puntos = puntosTendencia(serie, W, H, PAD);
  const ultimo = serie[serie.length - 1];
  const primero = serie[0];

  return (
    <div className="vg-resumen vg-monitoreo-bloque">
      <div className="vg-resumen-header">
        <div className="vg-resumen-head-left">
          <div className="vg-resumen-label">Monitoreo 3</div>
          <div className="vg-resumen-title">Percepción · encuestas</div>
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

      {!k ? (
        <div className="vg-resumen-body"><div className="vg-empty">Sin datos de encuestas en este periodo.</div></div>
      ) : (
        <div className="vg-resumen-body vg-bloque-body">
          <div className="vg-kpis-mini">
            <div className="vg-kpi-mini">
              <div className="vg-kpi-mini-label">Inseguridad</div>
              <div className="vg-kpi-mini-value">{k.inseguridad_ensu?.valor}%</div>
              <div className="vg-kpi-mini-foot">
                <span className="vg-kpi-trend" style={{ color: varColor(k.inseguridad_ensu?.variacion, false) }}>
                  {k.inseguridad_ensu?.fuente} {fmtVar(k.inseguridad_ensu?.variacion)}
                </span>
              </div>
            </div>
            <div className="vg-kpi-mini">
              <div className="vg-kpi-mini-label">Victimización</div>
              <div className="vg-kpi-mini-value">{k.victimizacion_envipe?.valor}%</div>
              <div className="vg-kpi-mini-foot">
                <span className="vg-kpi-trend" style={{ color: varColor(k.victimizacion_envipe?.variacion, false) }}>
                  {k.victimizacion_envipe?.fuente} {fmtVar(k.victimizacion_envipe?.variacion)}
                </span>
              </div>
            </div>
            <div className="vg-kpi-mini">
              <div className="vg-kpi-mini-label">Confianza</div>
              <div className="vg-kpi-mini-value">{k.confianza?.valor}%</div>
              <div className="vg-kpi-mini-foot">
                <span className="vg-kpi-trend" style={{ color: varColor(k.confianza?.variacion, true) }}>
                  {k.confianza?.fuente} {fmtVar(k.confianza?.variacion)}
                </span>
              </div>
            </div>
          </div>

          <div className="vg-lista-titulo vg-tendencia-titulo">
            <span>Tendencia % inseguridad</span>
            <span className="vg-tendencia-sub">por {periodo === "anual" ? "año" : "trimestre"}</span>
          </div>

          <svg className="vg-tendencia-svg" viewBox={`0 0 ${W} ${H}`} width="100%" height={H} preserveAspectRatio="none">
            <line x1={PAD} y1={H - 14} x2={W - PAD} y2={H - 14} stroke="var(--gam-border)" strokeWidth="1" />
            {puntos && <polyline points={puntos} fill="none" stroke="var(--gam-guinda)" strokeWidth="2" />}
            {serie.map((s, i) => {
              const [x, y] = puntos.split(" ")[i]?.split(",").map(Number) || [0, 0];
              return <circle key={i} cx={x} cy={y} r={i === serie.length - 1 ? 3.5 : 2.5} fill="var(--gam-guinda)" />;
            })}
            {serie.map((s, i) => {
              const x = PAD + (i * (W - PAD * 2)) / (serie.length - 1);
              return <text key={i} x={x} y={H - 3} fontSize="8" fill="var(--gam-ink-soft)" textAnchor="middle">{s.periodo}</text>;
            })}
          </svg>

          <button className="vg-btn-detalle" onClick={() => onDetalle?.("encuestas")}>Ver detalle</button>
        </div>
      )}
    </div>
  );
}
