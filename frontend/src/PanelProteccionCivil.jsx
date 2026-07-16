import { useState, useEffect } from "react";
import "./PanelProteccionCivil.css";

/*
 * PanelProteccionCivil — Pilar Protección Civil (multi-tenant, multi-volcán).
 *
 * Consume /api/proteccion-civil?municipio=N. TODO lo variable por municipio
 * (nombre, sismos, clima, volcanes cercanos, percepción) viene de la base: cero hardcode.
 *
 * Fuentes INSTRUMENTALES OFICIALES (reales, automáticas vía ETL):
 *   - Sismos (SSN / USGS) con distancia al municipio; se resaltan los cercanos
 *   - Clima (SMN / Open-Meteo) con alerta cromática; se expande en alerta naranja+
 *   - Volcanes (CENAPRED / Smithsonian GVP): semáforo + activo/dormido + ceniza
 * Percepción ciudadana (subcategorías) como señal secundaria (datos reales de core).
 * Placeholder para lo que no tiene fuente pública: refugios, C5, detectores de gas.
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

// clave de semáforo (verde/amarillo/rojo, con o sin fase) -> sufijo de clase CSS
function semaforoClase(semaforo) {
  if (!semaforo) return "verde";
  if (semaforo.startsWith("amarillo")) return "amarillo";
  if (semaforo.startsWith("rojo")) return "rojo";
  return "verde";
}

// color de la magnitud del sismo (valores de identidad.css: --sem-*)
function colorMag(m) {
  const mag = Number(m);
  if (mag >= 5) return "#B1252B"; // --sem-red
  if (mag >= 4) return "#C17817"; // --sem-amber
  return "#2D7A3E";               // --sem-green
}

// color del punto del volcán según su semáforo (valores de identidad.css)
const COLOR_SEM = { verde: "#2D7A3E", amarillo: "#C17817", rojo: "#B1252B" };

const fechaCorta = (iso) =>
  iso ? new Date(iso).toLocaleDateString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) : "";

function tiempoRel(iso) {
  if (!iso) return "";
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return "ahora";
  if (min < 60) return `hace ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.round(h / 24)} d`;
}

export default function PanelProteccionCivil({ municipioId = 1 }) {
  const [config, setConfig] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let vivo = true;
    setCargando(true);
    setError(null);
    fetch(`${API}/api/proteccion-civil?municipio=${municipioId}`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then((data) => { if (vivo) { setConfig(data); setCargando(false); } })
      .catch((e) => { if (vivo) { setError(e.message); setCargando(false); } });
    return () => { vivo = false; };
  }, [municipioId]);

  if (cargando) return <div className="pc-loader">Cargando protección civil…</div>;
  if (error) return <div className="pc-error">No se pudieron cargar los datos: {error}</div>;
  if (!config) return null;

  const {
    municipio,
    sismos = [],
    clima = null,
    volcanes = [],
    percepcion = [],
    resumen_percepcion = {},
  } = config;

  const climaExpandido = clima && ["naranja", "rojo", "purpura"].includes(clima.nivel_alerta);
  const percepConDatos = percepcion.filter((p) => Number(p.eventos) > 0 || Number(p.menciones) > 0);

  return (
    <div className="pc-panel">
      {/* ===== Encabezado ===== */}
      <div className="pc-header">
        <h1 className="pc-title">Protección civil</h1>
        <div className="pc-sub">{municipio?.nombre} · fuentes instrumentales oficiales</div>
      </div>

      {/* ===== Leyenda de fuentes ===== */}
      <div className="pc-leyenda">
        <span className="pc-ley-real">● datos reales (SSN · SMN · CENAPRED)</span>
        <span className="pc-ley-pend">○ pendiente (captura interna GAM)</span>
      </div>

      {/* ===== Monitoreo volcánico (multi-volcán) ===== */}
      {volcanes.length > 0 && (
        <div className="pc-bloque pc-bloque-real">
          <div className="pc-bloque-head">
            <div className="pc-bloque-title">Monitoreo volcánico</div>
            <span className="pc-tag pc-tag-oficial">CENAPRED · Smithsonian</span>
          </div>
          <ul className="pc-lista">
            {volcanes.map((v) => {
              const activo = v.estado_actividad === "activo";
              const sem = semaforoClase(v.semaforo);
              return (
                <li key={v.volcan_id}>
                  <div className={"pc-volcan" + (activo ? "" : " pc-volcan-dormido")}>
                    <span
                      className="pc-volcan-dot"
                      style={{ background: activo ? COLOR_SEM[sem] : "var(--gam-border-strong, #c8bfb4)" }}
                    />
                    <div className="pc-volcan-info">
                      <div className="pc-volcan-nombre">
                        {v.nombre}
                        {!activo && <span className="pc-volcan-tag">sin actividad reportada</span>}
                      </div>
                      <div className="pc-volcan-meta">
                        <span>{v.distancia_km} km · {v.rumbo_hacia_municipio}</span>
                        {activo && v.semaforo_label && (
                          <span className={"pc-sem-chip pc-sem-" + sem}>{v.semaforo_label}</span>
                        )}
                      </div>
                      {activo && v.ceniza_afecta && (
                        <div className="pc-volcan-ceniza">⚠ Ceniza dispersándose hacia este municipio ({v.ceniza_direccion})</div>
                      )}
                    </div>
                    {activo && v.exhalaciones_24h != null && (
                      <div className="pc-volcan-exh">
                        <div className="pc-volcan-exh-num">{v.exhalaciones_24h}</div>
                        <div className="pc-volcan-exh-unit">eventos 24h</div>
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {/* ===== Clima ===== */}
      <div className={"pc-bloque " + (climaExpandido ? "pc-bloque-alerta" : "pc-bloque-real")}>
        <div className="pc-bloque-head">
          <div className="pc-bloque-title">Meteorología</div>
          {clima ? (
            <span className={"pc-sem-chip pc-sem-" + (clima.nivel_alerta || "verde")}>
              {clima.nivel_alerta || "verde"}
            </span>
          ) : (
            <span className="pc-tag pc-tag-real">SMN · Open-Meteo</span>
          )}
        </div>
        {clima ? (
          <>
            <div className="pc-clima-main">
              <div className="pc-clima-temp">{Math.round(clima.temp_c)}<span>°C</span></div>
              <div>
                <div className="pc-clima-estado-label">{clima.estado_label || clima.estado}</div>
                <div className="pc-clima-sub">Actualizado {tiempoRel(clima.fecha_lectura)}</div>
              </div>
            </div>
            <div className="pc-clima-grid">
              <div className="pc-metric"><span className="pc-metric-v">{clima.precipitacion_mm ?? 0}</span><span className="pc-metric-l">mm lluvia</span></div>
              <div className="pc-metric"><span className="pc-metric-v">{Math.round(clima.viento_kmh ?? 0)}</span><span className="pc-metric-l">km/h viento</span></div>
              <div className="pc-metric"><span className="pc-metric-v">{clima.humedad_pct ?? 0}</span><span className="pc-metric-l">% humedad</span></div>
            </div>
            {climaExpandido && (
              <div className="pc-clima-alerta">
                Nivel {clima.nivel_alerta}: activar protocolos preventivos por lluvia. Monitorear zonas bajas y puntos de encharcamiento.
              </div>
            )}
          </>
        ) : (
          <div className="pc-vacio">Sin lectura meteorológica reciente.</div>
        )}
      </div>

      {/* ===== Actividad sísmica ===== */}
      <div className="pc-bloque pc-bloque-real">
        <div className="pc-bloque-head">
          <div className="pc-bloque-title">Actividad sísmica</div>
          <span className="pc-tag pc-tag-real">SSN · USGS</span>
        </div>
        {sismos.length > 0 ? (
          <ul className="pc-lista">
            {sismos.map((s) => {
              const cercano = Number(s.distancia_km) <= 150;
              return (
                <li key={s.id} className={cercano ? "pc-sismo-cercano" : undefined}>
                  <div className="pc-sismo">
                    <span className="pc-sismo-mag" style={{ color: colorMag(s.magnitud) }}>
                      {Number(s.magnitud).toFixed(1)}
                    </span>
                    <div className="pc-sismo-info">
                      <div className="pc-sismo-lugar">{s.lugar}</div>
                      <div className="pc-sismo-meta">
                        {s.profundidad_km != null && `${Math.round(s.profundidad_km)} km prof. · `}
                        {fechaCorta(s.fecha_sismo)}
                      </div>
                    </div>
                    <div className="pc-sismo-dist">
                      <div className="pc-sismo-dist-num">{s.distancia_km}</div>
                      <div className="pc-sismo-dist-unit">km</div>
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="pc-vacio">Sin sismos registrados en los últimos 30 días.</div>
        )}
      </div>

      {/* ===== Percepción ciudadana ===== */}
      <div className="pc-bloque pc-bloque-real">
        <div className="pc-bloque-head">
          <div className="pc-bloque-title">Percepción por subcategoría</div>
          <span className="pc-tag pc-tag-real">datos reales</span>
        </div>
        {percepConDatos.length > 0 ? (
          <ul className="pc-lista">
            {percepConDatos.map((p) => (
              <li key={p.subcategoria_id}>
                <span className="pc-lista-nombre">{p.nombre}</span>
                <span className="pc-lista-datos">
                  <span className="pc-menciones">{p.eventos} ev.</span>
                  {Number(p.en_alerta) > 0 && <span className="pc-en-alerta">{p.en_alerta} en alerta</span>}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <div className="pc-vacio">Sin eventos de percepción registrados en este periodo.</div>
        )}
      </div>

      {/* ===== Recursos operativos (placeholder) ===== */}
      <div className="pc-seccion-titulo">Recursos operativos</div>
      <div className="pc-bloque pc-bloque-pend">
        <div className="pc-placeholder-nota">
          Refugios, cámaras C5 y detectores de gas se integrarán desde captura interna
          de la Alcaldía. No existe una fuente pública instrumental para estos datos.
        </div>
        <div className="pc-placeholder-tags">
          <span>Refugios</span>
          <span>C5 · cámaras</span>
          <span>Detectores de gas</span>
        </div>
      </div>
    </div>
  );
}
