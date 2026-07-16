import { useState } from "react";

/*
 * MonitoreoGestion — Bloque "Monitoreo 2 · Gestión gubernamental".
 *
 * Mide la respuesta operativa del gobierno ante la inseguridad.
 * Abajo muestra las colonias más conflictivas (del Monitoreo 1) y la
 * gestión que reciben — cruce M1×M2 que pide la metodología.
 *
 * Datos por props (placeholder hoy, backend después). Forma:
 *   datos[periodo] = {
 *     kpis: {
 *       detenciones:   { valor, meta, variacion },
 *       armas:         { valor, meta, variacion },
 *       resp_911_min:  { valor, meta, variacion },
 *     },
 *     colonias_conflictivas: [
 *       { nombre, delitos, patrullajes, operativos, nivel }  // nivel: atendida|parcial|descubierta
 *     ]
 *   }
 */

const PERIODOS = [
  ["mes", "Mes"],
  ["semana", "Semana"],
];

const NIVEL_COLOR = {
  atendida: "#2d7a3e",
  parcial: "#c8a55b",
  descubierta: "#a32d2d",
};

const fmt = (n) => (n != null ? n.toLocaleString("es-MX") : "—");

export default function MonitoreoGestion({ datos, periodo, setPeriodo, onDetalle }) {
  const d = datos?.[periodo];
  const k = d?.kpis;

  return (
    <div className="vg-resumen vg-monitoreo-bloque">
      <div className="vg-resumen-header">
        <div className="vg-resumen-head-left">
          <div className="vg-resumen-label">Monitoreo 2</div>
          <div className="vg-resumen-title">Gestión gubernamental</div>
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
        <div className="vg-resumen-body"><div className="vg-empty">Sin datos de gestión en este periodo.</div></div>
      ) : (
        <div className="vg-resumen-body vg-bloque-body">
          <div className="vg-kpis-mini">
            <div className="vg-kpi-mini">
              <div className="vg-kpi-mini-label">Detenciones</div>
              <div className="vg-kpi-mini-value">{fmt(k.detenciones?.valor)}</div>
              <div className="vg-kpi-mini-foot"><span className="vg-kpi-trend">meta {fmt(k.detenciones?.meta)}</span></div>
            </div>
            <div className="vg-kpi-mini">
              <div className="vg-kpi-mini-label">Armas</div>
              <div className="vg-kpi-mini-value">{fmt(k.armas?.valor)}</div>
              <div className="vg-kpi-mini-foot"><span className="vg-kpi-trend">meta {fmt(k.armas?.meta)}</span></div>
            </div>
            <div className="vg-kpi-mini">
              <div className="vg-kpi-mini-label">Resp. 911</div>
              <div className="vg-kpi-mini-value">{k.resp_911_min?.valor != null ? k.resp_911_min.valor.toFixed(1) + "′" : "—"}</div>
              <div className="vg-kpi-mini-foot"><span className="vg-kpi-trend">meta {k.resp_911_min?.meta?.toFixed(1)}′</span></div>
            </div>
          </div>

          <div className="vg-lista-titulo">Colonias conflictivas · gestión recibida</div>
          <ul className="vg-lista-datos">
            {(d.colonias_conflictivas || []).map((c, i) => (
              <li key={i}>
                <span className="vg-lista-nombre">{c.nombre}</span>
                <span className="vg-lista-valor" style={{ color: NIVEL_COLOR[c.nivel] || "var(--gam-ink-soft)" }}>
                  {fmt(c.patrullajes)} patr · {fmt(c.operativos)} op
                </span>
              </li>
            ))}
          </ul>

          <button className="vg-btn-detalle" onClick={() => onDetalle?.("gestion")}>Ver detalle</button>
        </div>
      )}
    </div>
  );
}
