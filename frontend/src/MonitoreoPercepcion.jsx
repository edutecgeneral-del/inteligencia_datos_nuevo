import { useState } from "react";

/*
 * MonitoreoPercepcion — Bloque "Monitoreo 4 · Percepción mediática y digital".
 *
 * Patrón reutilizable: un contenedor de monitoreo con encabezado, selector de
 * temporalidad y un sub-toggle Medios/Redes. Medios y Redes son las dos caras
 * del MISMO monitoreo (por eso viven juntos bajo un toggle), no dos monitoreos
 * independientes.
 *
 * DATOS: por ahora recibe un objeto `datos` de placeholder. La forma de ese
 * objeto es la que el backend deberá entregar (core.dashboard_payload) cuando
 * se conecte. Nada aquí inventa cifras: solo pinta lo que le llega.
 *
 * Props:
 *   datos     -> { medios: CapaPercepcion, redes: CapaPercepcion }
 *   periodo   -> "dia" | "semana" | "mes" | "trimestre"
 *   setPeriodo-> setter del periodo
 *   onDetalle -> callback opcional para abrir el modal de detalle histórico
 *
 * Forma de CapaPercepcion (lo que el backend debe devolver por capa):
 *   {
 *     total: number,                      // menciones de la capa en el periodo
 *     ultimas_24h: number,
 *     sentimientos: { negativo, neutro, positivo },   // conteos
 *     score: number,                      // Score Mediático (medios) | ITAM (redes)
 *     alertas: { crisis: number, riesgo: number },
 *     top_temas: [{ nombre, menciones }],
 *     top_colonias: [{ nombre, menciones }],
 *     // solo redes:
 *     volumen?: number,                   // alcance/impresiones
 *     bots?: number,                      // menciones clasificadas como bot
 *     pauta?: number,                     // menciones con pauta detectada
 *   }
 */

const PERIODOS = [
  ["dia", "Día"],
  ["semana", "Semana"],
  ["mes", "Mes"],
  ["trimestre", "Trimestre"], // añadido por metodología (ENSU trimestral)
];

const CAPAS = [
  { key: "medios", label: "Medios" },
  { key: "redes", label: "Redes" },
];

const fmt = (n) => (n != null ? n.toLocaleString("es-MX") : "—");
const fmtVol = (n) =>
  n == null ? "—" : n >= 1e6 ? (n / 1e6).toFixed(1) + "M" : (n / 1e3).toFixed(0) + "K";

function pctSent(c) {
  const tot = (c.negativo || 0) + (c.neutro || 0) + (c.positivo || 0) || 1;
  return {
    negativo: Math.round((c.negativo / tot) * 100),
    neutro: Math.round((c.neutro / tot) * 100),
    positivo: Math.round((c.positivo / tot) * 100),
  };
}

export default function MonitoreoPercepcion({ datos, periodo, setPeriodo, onDetalle }) {
  const [capa, setCapa] = useState("medios");
  const d = datos?.[capa];
  const esRedes = capa === "redes";

  return (
    <div className="vg-resumen vg-monitoreo-percepcion">
      {/* ---- Encabezado del monitoreo ---- */}
      <div className="vg-resumen-header">
        <div className="vg-resumen-head-left">
          <div className="vg-resumen-label">Monitoreo 4 · Percepción</div>
          <div className="vg-resumen-title">
            {esRedes ? "Resumen Digital" : "Resumen Mediático"}
          </div>
        </div>
        <div className="vg-resumen-actions">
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
          {onDetalle && (
            <button className="vg-btn-sm" onClick={() => onDetalle(capa)}>
              Ver detalle
            </button>
          )}
        </div>
      </div>

      {/* ---- Sub-toggle Medios / Redes ---- */}
      <div className="vg-subtoggle">
        {CAPAS.map((c) => (
          <button
            key={c.key}
            className={"vg-subtoggle-btn" + (capa === c.key ? " active" : "")}
            onClick={() => setCapa(c.key)}
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* ---- Cuerpo de la capa activa ---- */}
      {!d ? (
        <div className="vg-resumen-body">
          <div className="vg-empty">Sin datos de {esRedes ? "redes" : "medios"} en este periodo.</div>
        </div>
      ) : (
        <div className="vg-resumen-body">
          {/* KPIs mini de la capa */}
          <div className="vg-kpis-mini">
            <div className="vg-kpi-mini">
              <div className="vg-kpi-mini-label">Menciones</div>
              <div className="vg-kpi-mini-value">{fmt(d.total)}</div>
              <div className="vg-kpi-mini-foot">
                <span className="vg-kpi-trend">▲ {fmt(d.ultimas_24h)} en 24h</span>
              </div>
            </div>

            <div className="vg-kpi-mini alerta">
              <div className="vg-kpi-mini-label">Alertas</div>
              <div className="vg-kpi-mini-value">
                {fmt((d.alertas?.crisis || 0) + (d.alertas?.riesgo || 0))}
              </div>
              <div className="vg-kpi-mini-foot">
                <span className="vg-kpi-trend up-bad">
                  {d.alertas?.crisis || 0} crisis · {d.alertas?.riesgo || 0} riesgo
                </span>
              </div>
            </div>

            {/* Score Mediático (medios) o Volumen social (redes) */}
            {esRedes ? (
              <div className="vg-kpi-mini">
                <div className="vg-kpi-mini-label">Volumen social</div>
                <div className="vg-kpi-mini-value">{fmtVol(d.volumen)}</div>
                <div className="vg-kpi-mini-foot">
                  <span className="vg-kpi-trend">alcance estimado</span>
                </div>
              </div>
            ) : (
              <div className="vg-kpi-mini">
                <div className="vg-kpi-mini-label">Score Mediático</div>
                <div className="vg-kpi-mini-value">
                  {d.score != null ? d.score.toFixed(2) : "—"}
                </div>
                <div className="vg-kpi-mini-foot">
                  <span className="vg-kpi-trend">índice de impacto</span>
                </div>
              </div>
            )}
          </div>

          {/* Sentimiento de la capa (separado, como pide la metodología) */}
          <div className="vg-sentimiento-row">
            <div className="vg-stat-block-title">Sentimiento</div>
            {(() => {
              const p = pctSent(d.sentimientos || {});
              return (
                <div className="vg-sentimiento-bars">
                  {[
                    ["negativo", "Negativo", p.negativo],
                    ["neutro", "Neutro", p.neutro],
                    ["positivo", "Positivo", p.positivo],
                  ].map(([k, lbl, val]) => (
                    <div key={k} className={`vg-sent-row ${k}`}>
                      <span className="dot" />
                      <span className="nombre">{lbl}</span>
                      <span className="valor">
                        {val}% ({d.sentimientos?.[k] ?? 0})
                      </span>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>

          {/* Top temas y colonias */}
          <div className="vg-cards-top">
            <div className="vg-card">
              <div className="vg-card-title">Top temas</div>
              <ul className="vg-card-list">
                {(d.top_temas || []).map((t, i) => (
                  <li key={i}>
                    <span className="delito-nombre">{i + 1}. {t.nombre}</span>
                    <span className="delito-num">{fmt(t.menciones)}</span>
                  </li>
                ))}
              </ul>
            </div>
            <div className="vg-card">
              <div className="vg-card-title">Top colonias mencionadas</div>
              <ul className="vg-card-list">
                {(d.top_colonias || []).map((c, i) => (
                  <li key={i}>
                    <span className="delito-nombre">{i + 1}. {c.nombre}</span>
                    <span className="delito-num">{fmt(c.menciones)} men.</span>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Badges de bot/pauta: SOLO para redes (propios de la capa digital) */}
          {esRedes && (d.bots != null || d.pauta != null) && (
            <div className="vg-badges-row">
              {d.bots != null && (
                <span className="vg-badge vg-badge-bot">
                  {fmt(d.bots)} menciones bot
                </span>
              )}
              {d.pauta != null && (
                <span className="vg-badge vg-badge-pauta">
                  {fmt(d.pauta)} con pauta
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
