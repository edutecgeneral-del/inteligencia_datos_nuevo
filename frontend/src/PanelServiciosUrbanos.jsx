import { useState, useEffect } from "react";
import "./PanelServiciosUrbanos.css";

/*
 * PanelServiciosUrbanos — Panel dual de Servicios Urbanos (multi-tenant).
 *
 * Consume /api/servicios-urbanos?municipio=N. TODO lo variable por municipio
 * (nombre, programas, subcategorías, colonias) viene de la base: cero hardcode.
 *
 * Estructura (documento de metodología):
 *   - Numeralia: operativa (SUAC, placeholder) + percepción (real)
 *   - Toggle 3 capas: Reportes (A) · Procesos (B) · Percepción
 *       · Capa A (Reportes)  -> placeholder, pendiente integrar SUAC
 *       · Capa B (Procesos)  -> placeholder, ciclo F1/F2/F3, cuadrillas
 *       · Percepción         -> DATOS REALES de core (menciones, alerta, sentimiento)
 *   - Programas emblemáticos: dinámicos desde core.programas
 *   - Mapa territorial (pendiente de portar) con filtro Nivel de alerta
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

const NIVEL_COLOR = {
  crisis: "#a32d2d",
  riesgo: "#c17817",
  preventivo: "#c8a55b",
  normal: "#2d7a3e",
};

const fmt = (n) => (n != null ? n.toLocaleString("es-MX") : "—");

/* Deriva un nivel de alerta simple desde la percepción real por subcategoría.
   (El motor real de nivel_alerta vive en la BD por evento; aquí es indicativo
   para la vista de percepción a nivel subcategoría.) */
function nivelDesde(sub) {
  if (!sub || sub.eventos === 0) return "normal";
  if (sub.en_alerta >= 2) return "riesgo";
  if (sub.en_alerta === 1) return "preventivo";
  return "normal";
}

export default function PanelServiciosUrbanos({ municipioId = 1 }) {
  const [config, setConfig] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [capa, setCapa] = useState("reportes"); // reportes | procesos | percepcion

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    setError(null);
    fetch(`${API}/api/servicios-urbanos?municipio=${municipioId}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => { if (vivo) { setConfig(data); setCargando(false); } })
      .catch((e) => { if (vivo) { setError(e.message); setCargando(false); } });
    return () => { vivo = false; };
  }, [municipioId]);

  if (cargando) return <div className="su-loader">Cargando servicios urbanos…</div>;
  if (error) return <div className="su-error">No se pudieron cargar los datos: {error}</div>;
  if (!config) return null;

  const { municipio, programas = [], subcategorias = [], percepcion = [], resumen_percepcion = {} } = config;
  const percepPorId = Object.fromEntries(percepcion.map((p) => [p.subcategoria_id, p]));

  return (
    <div className="su-panel">
      {/* ===== Encabezado ===== */}
      <div className="su-header">
        <h1 className="su-title">Servicios urbanos</h1>
        <div className="su-sub">{municipio?.nombre} · demanda ciudadana + respuesta gubernamental</div>
      </div>

      {/* ===== Leyenda de fuentes ===== */}
      <div className="su-leyenda">
        <span className="su-ley-real">● datos reales (percepción)</span>
        <span className="su-ley-pend">○ pendiente integrar SUAC</span>
      </div>

      {/* ===== Numeralia ===== */}
      <div className="su-numeralia">
        <div className="su-kpi su-kpi-pend">
          <div className="su-kpi-label">Recibidos</div>
          <div className="su-kpi-value su-muted">—</div>
          <div className="su-kpi-foot su-pend">SUAC</div>
        </div>
        <div className="su-kpi su-kpi-pend">
          <div className="su-kpi-label">Cerrados</div>
          <div className="su-kpi-value su-muted">—</div>
          <div className="su-kpi-foot su-pend">SUAC</div>
        </div>
        <div className="su-kpi su-kpi-pend">
          <div className="su-kpi-label">Ratio resolución</div>
          <div className="su-kpi-value su-muted">—</div>
          <div className="su-kpi-foot su-pend">semáforo</div>
        </div>
        <div className="su-kpi su-kpi-real">
          <div className="su-kpi-label">Menciones</div>
          <div className="su-kpi-value">{fmt(resumen_percepcion.total_menciones)}</div>
          <div className="su-kpi-foot su-real">medios + redes</div>
        </div>
        <div className="su-kpi su-kpi-real">
          <div className="su-kpi-label">En alerta</div>
          <div className="su-kpi-value" style={{ color: NIVEL_COLOR.crisis }}>{fmt(resumen_percepcion.en_alerta)}</div>
          <div className="su-kpi-foot su-real">{fmt(resumen_percepcion.crisis)} crisis</div>
        </div>
      </div>

      {/* ===== Toggle de capas ===== */}
      <div className="su-capas-toggle">
        {[
          ["reportes", "Capa A · Reportes"],
          ["procesos", "Capa B · Procesos"],
          ["percepcion", "Percepción"],
        ].map(([k, lbl]) => (
          <button
            key={k}
            className={"su-capa-btn" + (capa === k ? " active" : "")}
            onClick={() => setCapa(k)}
          >
            {lbl}
          </button>
        ))}
      </div>

      {/* ===== Contenido de la capa activa ===== */}
      {capa === "percepcion" ? (
        <div className="su-bloque su-bloque-real">
          <div className="su-bloque-head">
            <div className="su-bloque-title">Percepción por subcategoría</div>
            <span className="su-tag su-tag-real">datos reales</span>
          </div>
          <ul className="su-lista">
            {percepcion.filter((p) => p.eventos > 0).map((p) => {
              const nivel = nivelDesde(p);
              return (
                <li key={p.subcategoria_id}>
                  <span className="su-lista-nombre">{p.nombre}</span>
                  <span className="su-lista-datos">
                    <span className="su-menciones">{fmt(p.menciones)} men.</span>
                    <span className="su-nivel" style={{ color: NIVEL_COLOR[nivel] }}>{nivel}</span>
                  </span>
                </li>
              );
            })}
            {percepcion.every((p) => p.eventos === 0) && (
              <li className="su-vacio">Sin menciones registradas en este periodo.</li>
            )}
          </ul>
        </div>
      ) : (
        <div className="su-bloque su-bloque-pend">
          <div className="su-bloque-head">
            <div className="su-bloque-title">
              {capa === "reportes" ? "Reportes por subcategoría" : "Procesos de atención"}
            </div>
            <span className="su-tag su-tag-pend">pendiente SUAC</span>
          </div>

          {capa === "reportes" ? (
            <ul className="su-lista">
              {subcategorias.map((s) => (
                <li key={s.id}>
                  <span className="su-lista-nombre">{s.nombre}</span>
                  <span className="su-lista-datos su-muted">
                    <span>— abiertos</span> · <span>— cerrados</span>
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <div className="su-procesos-placeholder">
              <div className="su-ciclo">
                {["F1 · Scouting", "F2 · Intervención", "F3 · Verificación"].map((f, i) => (
                  <div key={i} className="su-ciclo-fase">
                    <div className="su-ciclo-num su-muted">—</div>
                    <div className="su-ciclo-label">{f}</div>
                  </div>
                ))}
              </div>
              <div className="su-proc-nota">
                Rendimiento de cuadrillas, tiempo de ciclo y reincidencia
                se integrarán con el sistema de asignación de cuadrillas.
              </div>
            </div>
          )}
        </div>
      )}

      {/* ===== Programas emblemáticos (dinámicos) ===== */}
      <div className="su-seccion-titulo">Programas emblemáticos</div>
      <div className="su-programas">
        {programas.map((pr) => (
          <div key={pr.id} className="su-programa">
            <div className="su-programa-nombre">{pr.nombre}</div>
            <div className="su-programa-peri">{pr.periodicidad}</div>
            <div className="su-programa-kpi su-muted">{pr.kpi_valor != null ? fmt(pr.kpi_valor) : "—"}</div>
            <div className="su-programa-label su-pend">{pr.kpi_label}</div>
          </div>
        ))}
        {programas.length === 0 && (
          <div className="su-vacio">Este municipio no tiene programas configurados.</div>
        )}
      </div>

      {/* ===== Mapa (pendiente de portar el Leaflet del panel actual) ===== */}
      <div className="su-mapa-placeholder">
        <div className="su-mapa-info">
          <div className="su-mapa-title">Mapa territorial de casos</div>
          <div className="su-mapa-sub">colonias · zonas territoriales · georreferencia</div>
        </div>
        <span className="su-mapa-filtro">Filtro: Nivel de alerta ▾</span>
      </div>
    </div>
  );
}
