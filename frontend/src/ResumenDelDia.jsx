// ResumenDelDia.jsx — Dashboard principal "Resumen del día".
// Alimentado en vivo por core.dashboard_payload() vía /api/dashboard.
//
// ESTRUCTURA:
//   Barra superior: breadcrumb + título + botones (visuales) + chip de usuario.
//   Pestañas (navegación por ancla con scroll suave):
//     · Vista general    → Sección A (3 tarjetas)
//     · Top alertas       → Sección B (top indicadores + top alertas)
//     · Agenda del día    → (sin función por ahora)
//     · Comparativo semanal → (sin función por ahora)
//     · Mapa territorial  → Sección C (mapa + sin ubicar)
//   Sección A: Semáforo GAM · Alcance territorial · Alertas Activas
//   Sección B: Top Indicadores · Top alertas
//   Sección C: Mapa territorial · Sin ubicar
// Identidad por tokens globales (identidad.css). Campos territoriales y percepción
// llegan en null desde la base hasta que se alimenten; el front muestra "—".

import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./dashboard.css";

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

const colorAlerta = { crisis: "#B1252B", riesgo: "#C17817", preventivo: "#8B7EA8", normal: "#999999" };
const sizeAlerta = { crisis: 11, riesgo: 8, preventivo: 6, normal: 4 };

const semColor = (s) =>
  s === "rojo" ? "var(--sem-red)" : s === "amarillo" ? "var(--sem-amber)" : s === "verde" ? "var(--sem-green)" : "var(--gam-border-strong)";

const fmtNum = (n) => (n === null || n === undefined ? "—" : n.toLocaleString("es-MX"));

function tiempoRelativo(fecha) {
  const d = new Date(fecha);
  const min = Math.floor((Date.now() - d.getTime()) / 60000);
  if (min < 60) return `hace ${min} min`;
  const h = Math.floor(min / 60);
  if (h < 24) return `hace ${h} h`;
  return `hace ${Math.floor(h / 24)} d`;
}

function fmtFuentes(fuentes) {
  if (!fuentes) return "";
  return fuentes
    .map((f) => {
      const etiqueta = f.autor ? "@" + f.autor : f.fuente;
      return f.url ? `<a href="${f.url}" target="_blank" rel="noopener">${etiqueta}</a>` : etiqueta;
    })
    .join(" · ");
}

export default function ResumenDelDia() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [pilarFiltro, setPilarFiltro] = useState(null);
  const [tabActiva, setTabActiva] = useState("vista");

  const mapRef = useRef(null);
  const mapInstance = useRef(null);
  const capaMarcadores = useRef(null);

  // Refs de secciones para navegación por ancla
  const secVista = useRef(null);
  const secAlertas = useRef(null);
  const secMapa = useRef(null);

  useEffect(() => {
    fetch(`${API}/api/dashboard`)
      .then((r) => {
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        return r.json();
      })
      .then(setData)
      .catch((e) => setError(e.message));
  }, []);

  // Mapa
  useEffect(() => {
    if (mapInstance.current || !data) return;
    const map = L.map(mapRef.current, { zoomControl: true }).setView([19.49, -99.11], 12);
    mapInstance.current = map;
    L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      attribution: "&copy; OpenStreetMap &copy; CARTO",
      maxZoom: 19,
    }).addTo(map);
    fetch(`${API}/api/colonias?municipio_id=1`)
      .then((r) => r.json())
      .then((geojson) => {
        const capa = L.geoJSON(geojson, {
          style: { color: "#9D1C2E", weight: 0.6, fillColor: "#9D1C2E", fillOpacity: 0.04 },
          interactive: false,
        }).addTo(map);
        if (geojson.features?.length) map.fitBounds(capa.getBounds(), { padding: [20, 20] });
      })
      .catch(() => {});
    capaMarcadores.current = L.layerGroup().addTo(map);
    setTimeout(() => map.invalidateSize(), 100);
  }, [data]);

  useEffect(() => {
    if (!data || !capaMarcadores.current) return;
    const capa = capaMarcadores.current;
    capa.clearLayers();
    (data.casos_con_punto || [])
      .filter((c) => !pilarFiltro || c.pilar === pilarFiltro)
      .forEach((c) => {
        L.circleMarker([c.lat, c.lng], {
          radius: sizeAlerta[c.nivel_alerta] || 4,
          fillColor: colorAlerta[c.nivel_alerta] || "#999",
          color: "#fff",
          weight: 1.5,
          fillOpacity: 0.9,
        })
          .bindPopup(
            `<div style="min-width:200px">
              <strong style="font-size:13px">${c.titulo}</strong>
              <div style="font-size:11px;color:#666;margin:4px 0">${c.pilar_nombre} · ${c.subcategoria}${c.colonia ? " · " + c.colonia : ""}</div>
              <div style="font-size:11px;margin:2px 0"><b>Nivel:</b> <span style="color:${colorAlerta[c.nivel_alerta]};text-transform:capitalize;font-weight:700">${c.nivel_alerta}</span></div>
              <div style="font-size:11px;margin:2px 0"><b>Sentimiento:</b> ${c.sentimiento ?? "—"}</div>
              <div style="font-size:11px;margin:2px 0"><b>Geo:</b> ${c.geo_metodo === "nominatim" ? "Calle (preciso)" : "Colonia"}</div>
              <div style="font-size:11px;margin:2px 0"><b>Fuente:</b> ${fmtFuentes(c.fuentes)}</div>
            </div>`
          )
          .addTo(capa);
      });
  }, [data, pilarFiltro]);

  // Navegación por pestañas (scroll suave a la sección)
  function irA(tab) {
    setTabActiva(tab);
    const destino = tab === "vista" ? secVista : tab === "alertas" ? secAlertas : tab === "mapa" ? secMapa : null;
    if (destino?.current) {
      destino.current.scrollIntoView({ behavior: "smooth", block: "start" });
      if (tab === "mapa") setTimeout(() => mapInstance.current?.invalidateSize(), 400);
    }
  }

  if (error)
    return (
      <div className="dash-error">
        No se pudo cargar el dashboard: {error}
        <br />
        <small>¿Está corriendo el backend en {API}? ¿Existe core.dashboard_payload()?</small>
      </div>
    );
  if (!data) return <div className="dash-loading">Cargando sistema GAM…</div>;

  const R = data.resumen;
  const topAlertas = (data.top_alertas || []).slice(0, 8);
  const sinUbicar = (data.casos_sin_punto || []).filter((c) => !pilarFiltro || c.pilar === pilarFiltro);
  const semAgenda = R.alertas_riesgo > 5 ? "amarillo" : "verde";
  const totalActivas = R.alertas_crisis + R.alertas_riesgo + R.alertas_preventivo;
  const ahora = new Date();

  return (
    <div className="dash">
      {/* ===== BARRA SUPERIOR ===== */}
      <div className="topbar">
        <div className="crumb-title">
          <div className="crumbs"><span>Datos abiertos</span> / Inicio</div>
          <h1>Resumen del día</h1>
        </div>
        <div className="topbar-actions">
          <button className="btn" type="button">ⓘ Metodología</button>
          <button className="btn" type="button">▤ Generar informe</button>
          <button className="btn" type="button">⤓ Exportar datos</button>
          <div className="user-chip">
            <span className="user-avatar">JL</span>
            <span className="user-chip-text">Janecarlo Lozano<small>Alcalde</small></span>
          </div>
        </div>
      </div>

      {/* ===== PESTAÑAS ===== */}
      <div className="tabs">
        <button className={`tab ${tabActiva === "vista" ? "active" : ""}`} onClick={() => irA("vista")}>▦ Vista general</button>
        <button className={`tab ${tabActiva === "alertas" ? "active" : ""}`} onClick={() => irA("alertas")}>Top alertas</button>
        <button className="tab" onClick={() => {}} title="Próximamente">Agenda del día</button>
        <button className="tab" onClick={() => {}} title="Próximamente">Comparativo semanal</button>
        <button className={`tab ${tabActiva === "mapa" ? "active" : ""}`} onClick={() => irA("mapa")}>Mapa territorial</button>
        <div className="tabs-right">
          <div className="search-box">
            <span>⌕</span><input placeholder="Buscar en el briefing…" />
          </div>
          <button className="btn" type="button">▽ Filtros</button>
        </div>
      </div>

      {/* Dateline */}
      <div className="dateline">
        <div className="dateline-text">
          {ahora.toLocaleDateString("es-MX", { weekday: "long", day: "numeric", month: "long" })} · Corte de las{" "}
          <strong>{ahora.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" })}</strong> ·{" "}
          <strong>{R.total_casos}</strong> casos registrados en GAM
        </div>
        <div className="live-indicator"><span className="live-dot" />Datos en vivo</div>
      </div>

      {/* ===== SECCIÓN A · VISTA GENERAL (3 tarjetas) ===== */}
      <section ref={secVista} className="seccion">
        <div className="fila-tres">
          {/* Semáforo GAM */}
          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-subtitle">Estado general</div>
                <div className="card-title">Semáforo GAM</div>
              </div>
            </div>
            <div className="sem-list">
              <div className="sem-item">
                <div className="sem-circle" style={{ background: semColor(R.sem_territorio) }} />
                <div className="sem-label">Territorio</div>
                <div className="sem-state">{R.sem_territorio === "rojo" ? "Crítico" : R.sem_territorio === "amarillo" ? "Vigilar" : "Normal"}</div>
              </div>
              <div className="sem-item">
                <div className="sem-circle" style={{ background: semColor(R.sem_percepcion || "amarillo") }} />
                <div className="sem-label">Percepción</div>
                <div className="sem-state">{R.sem_percepcion ? R.sem_percepcion : "Mixto"}</div>
              </div>
              <div className="sem-item">
                <div className="sem-circle" style={{ background: semColor(semAgenda) }} />
                <div className="sem-label">Agenda</div>
                <div className="sem-state">{semAgenda === "amarillo" ? "Presión" : "Controlada"}</div>
              </div>
              <div className="sem-item">
                <div className="sem-circle" style={{ background: semColor(R.sem_crisis) }} />
                <div className="sem-label">Crisis</div>
                <div className="sem-state">{R.alertas_crisis > 0 ? `${R.alertas_crisis} activa(s)` : "Ninguna"}</div>
              </div>
            </div>
          </div>

          {/* Alcance territorial */}
          <div className="card">
            <div className="card-header">
              <div>
                <div className="card-subtitle">Alcance territorial</div>
                <div className="card-title">Cobertura GAM</div>
              </div>
            </div>
            <div className="big-num">{R.pob_total_gam > 0 ? (R.pob_total_gam / 1000000).toFixed(2) + "M" : "—"}</div>
            <div className="big-num-unit">habitantes monitoreados</div>
            <div className="metric-rows cuatro">
              <div className="metric-row"><div className="label">Colonias</div><div className="value">{fmtNum(R.total_colonias)}</div></div>
              <div className="metric-row"><div className="label">Secciones</div><div className="value">{fmtNum(R.total_secciones)}</div></div>
              <div className="metric-row"><div className="label">Zonas Terr.</div><div className="value">{fmtNum(R.total_zonas_territoriales)}</div></div>
              <div className="metric-row"><div className="label">Distritos</div><div className="value">{fmtNum(R.total_distritos)}</div></div>
            </div>
          </div>

          {/* Alertas Activas */}
          <div className="card card-crisis">
            <div className="card-header"><div><div className="card-title">Alertas activas</div></div></div>
            <div className="crisis-count">{totalActivas}</div>
            <div className="crisis-label">señales activas en el periodo</div>
            <div className="crisis-breakdown">
              <div className="crisis-breakdown-item"><div className="crisis-breakdown-num">{R.alertas_crisis}</div><div className="crisis-breakdown-label">Crisis</div></div>
              <div className="crisis-breakdown-item"><div className="crisis-breakdown-num">{R.alertas_riesgo}</div><div className="crisis-breakdown-label">Riesgo</div></div>
              <div className="crisis-breakdown-item"><div className="crisis-breakdown-num">{R.alertas_preventivo}</div><div className="crisis-breakdown-label">Preventivo</div></div>
            </div>
          </div>
        </div>
      </section>

      {/* ===== SECCIÓN B · TOP ALERTAS (indicadores + alertas) ===== */}
      <section ref={secAlertas} className="seccion">
        <div className="seccion-titulo">Top alertas e indicadores</div>
        <div className="fila-alertas">
          {/* Top Indicadores */}
          <div className="card card-indicadores">
            <div className="card-header">
              <div>
                <div className="card-subtitle">Hoy marca agenda</div>
                <div className="card-title">Top Indicadores</div>
              </div>
            </div>
            <div className="agenda-list">
              {(data.agenda || []).map((a, i) => (
                <div className="agenda-row" key={i}>
                  <div className="agenda-rank">{i + 1}</div>
                  <div className="agenda-topic">
                    {a.subcategoria}
                    <small>{a.pilar} · {a.colonias} colonia(s)</small>
                  </div>
                  <div className="trend-pill trend-flat">{a.eventos}</div>
                </div>
              ))}
            </div>
          </div>

          {/* Top alertas */}
          <div className="card card-alertas">
            <div className="card-header">
              <div>
                <div className="card-subtitle">Requiere atención</div>
                <div className="card-title">Top alertas</div>
              </div>
            </div>
            <div className="alertas-list">
              {topAlertas.map((a) => (
                <div className={`alerta sev-${a.nivel_alerta}`} key={a.id}>
                  <div className="alerta-bar" />
                  <div className="alerta-body">
                    <div className="alerta-header">
                      <span className="alerta-tag">{a.nivel_alerta === "crisis" ? "Crisis" : a.nivel_alerta === "riesgo" ? "Riesgo" : "Preventivo"}</span>
                      <span className="alerta-category">{a.pilar_nombre} · {a.subcategoria}</span>
                    </div>
                    <div className="alerta-title">{a.titulo}</div>
                    <div className="alerta-meta">
                      <span>{a.colonia}</span><span className="sep">·</span>
                      <span>{a.menciones} menc.</span><span className="sep">·</span>
                      {a.url ? <a href={a.url} target="_blank" rel="noopener">{a.fuente}</a> : <span>{a.fuente}</span>}
                      <span className="sep">·</span><span>{tiempoRelativo(a.fecha_evento)}</span>
                    </div>
                  </div>
                  <div className="alerta-trend">Peso {a.peso}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* ===== SECCIÓN C · MAPA TERRITORIAL ===== */}
      <section ref={secMapa} className="seccion">
        <div className="seccion-titulo">Mapa territorial</div>
        <div className="fila-mapa">
          <div className="card card-mapa">
            <div className="mapa-header">
              <div className="card-title">{(data.casos_con_punto || []).length} casos ubicados</div>
              <div className="mapa-layers">
                <button className={`layer-chip ${!pilarFiltro ? "active" : ""}`} onClick={() => setPilarFiltro(null)}>Todos</button>
                <button className={`layer-chip ${pilarFiltro === "seguridad" ? "active" : ""}`} onClick={() => setPilarFiltro("seguridad")}>Seguridad</button>
                <button className={`layer-chip ${pilarFiltro === "proteccion_civil" ? "active" : ""}`} onClick={() => setPilarFiltro("proteccion_civil")}>P. Civil</button>
                <button className={`layer-chip ${pilarFiltro === "servicios_urbanos" ? "active" : ""}`} onClick={() => setPilarFiltro("servicios_urbanos")}>Servicios</button>
              </div>
            </div>
            <div id="map" ref={mapRef} />
            <div className="mapa-legend">
              <div className="legend-title">Nivel de alerta</div>
              <div className="legend-row"><span className="legend-dot" style={{ background: "#B1252B" }} /> Crisis ({R.alertas_crisis})</div>
              <div className="legend-row"><span className="legend-dot" style={{ background: "#C17817" }} /> Riesgo ({R.alertas_riesgo})</div>
              <div className="legend-row"><span className="legend-dot" style={{ background: "#8B7EA8" }} /> Preventivo ({R.alertas_preventivo})</div>
              <div className="legend-row"><span className="legend-dot" style={{ background: "#999" }} /> Normal ({R.alertas_normal})</div>
            </div>
          </div>

          <div className="card card-sinubicar">
            <div className="card-header">
              <div><div className="card-subtitle">Sin ubicación precisa</div><div className="card-title">Sin ubicar ({sinUbicar.length})</div></div>
            </div>
            <div className="sinubicar-list">
              {sinUbicar.map((e) => (
                <div className="su-item" key={e.id}>
                  <div className="su-head">
                    <span className={`alerta-tag sev-tag-${e.nivel_alerta}`}>{e.nivel_alerta}</span>
                    <span className="su-cat">{e.pilar_nombre} · {e.subcategoria}</span>
                  </div>
                  <div className="su-title">{e.titulo}</div>
                  <div className="su-meta">
                    {e.colonia_tentativa && <span className="su-loc">~ {e.colonia_tentativa}</span>}
                    <span>sent {e.sentimiento ?? "—"}</span>
                    <span dangerouslySetInnerHTML={{ __html: fmtFuentes(e.fuentes) }} />
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
