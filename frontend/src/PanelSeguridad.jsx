import { useState, useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import "./PanelSeguridad.css";

import S from "./datos/gam_seguridad.json";
import SERIES from "./datos/series.json";
import GAM_CUADRANTES_GJ from "./datos/geo_cuadrantes.json";
import GAM_CONTORNO from "./datos/geo_contorno.json";
import GAM_SECTORES_GJ from "./datos/geo_sectores.json";

const { SSC_DATA, MED_DATA, VG_HISTORICO } = SERIES;
const VG = S.vista_general;

/* ===== Helpers de formato (portados del HTML) ===== */
const fmt = (n) => (n != null ? n.toLocaleString("es-MX") : "—");
const fmtPct = (p) => (p > 0 ? "+" : "") + p.toFixed(2) + "%";

const PERIODO_LABELS = { dia: "del día", semana: "de la semana", mes: "del mes" };

const SECTOR_COLORS = {
  CUAUTEPEC: "#B1252B", TICOMAN: "#C17817", ARAGON: "#1B3A6B", PRADERA: "#2D7A3E",
  TEPEYAC: "#6A4C93", QUIROGA: "#0E7C66", CUCHILLA: "#5A5550", LINDAVISTA: "#C8A55B",
};
const SECTOR_ID_TO_NAME = {
  1: "CUAUTEPEC", 2: "TICOMAN", 3: "ARAGON", 4: "PRADERA",
  5: "TEPEYAC", 6: "QUIROGA", 7: "CUCHILLA", 8: "LINDAVISTA",
};
const NIVEL_COLOR = { crisis: "#B1252B", riesgo: "#C17817", preventivo: "#D4A017", normal: "#2D7A3E" };

const TABS = [
  { key: "general", label: "Vista general" },
  { key: "subcat", label: "Subcategorías" },
  { key: "incidencias", label: "Incidencias" },
  { key: "territorio", label: "Territorio" },
  { key: "alertas", label: "Alertas" },
];

const CAPA_INFO = {
  ciudadana: { label: "Seguridad ciudadana" },
  redes: { label: "Redes sociales" },
  medios: { label: "Medios" },
};

/* Fecha del subheader, con misma lógica de formato es-MX del HTML */
function fechaSubheader() {
  const d = new Date();
  const meses = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio",
    "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
  const dias = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
  const hora = d.toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit", hour12: true }).toLowerCase();
  const diaCap = dias[d.getDay()].charAt(0).toUpperCase() + dias[d.getDay()].slice(1);
  return `${diaCap}, ${d.getDate()} de ${meses[d.getMonth()]} · corte ${hora}`;
}

/* Centroide aproximado de un polígono de sector (para colocar burbujas) */
function centroideSector(nombreShp) {
  const f = GAM_SECTORES_GJ.features.find((x) => x.properties.sector === nombreShp);
  if (!f) return null;
  const all = [];
  const collect = (a) => { if (typeof a[0] === "number") { all.push(a); return; } a.forEach(collect); };
  collect(f.geometry.coordinates);
  let cx = 0, cy = 0;
  all.forEach((c) => { cx += c[0]; cy += c[1]; });
  return [cy / all.length, cx / all.length];
}

export default function PanelSeguridad() {
  const [tab, setTab] = useState("general");
  const [sscPeriodo, setSscPeriodo] = useState("dia");
  const [medPeriodo, setMedPeriodo] = useState("dia");
  const [capaActiva, setCapaActiva] = useState("ciudadana");
  const [dropdownValue, setDropdownValue] = useState("");
  const [modal, setModal] = useState(null); // null | 'ssc' | 'med'
  const [modalPeriodo, setModalPeriodo] = useState("dia");

  // Refs de Leaflet (persisten entre renders)
  const mapEl = useRef(null);
  const mapRef = useRef(null);
  const layers = useRef({});

  /* ---- Inicialización del mapa (una sola vez) ---- */
  useEffect(() => {
    if (mapRef.current || !mapEl.current) return;

    const map = L.map(mapEl.current, { zoomControl: true }).setView([19.4995, -99.1159], 12);
    L.tileLayer("https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png", {
      attribution: "© OpenStreetMap · CartoDB", subdomains: "abcd", maxZoom: 19,
    }).addTo(map);

    const contornoLayer = L.geoJSON(GAM_CONTORNO, {
      style: { color: "#6E0F1E", weight: 3, fillColor: "#6E0F1E", fillOpacity: 0.04 },
    }).addTo(map);

    const sectoresLayer = L.geoJSON(GAM_SECTORES_GJ, {
      style: (f) => ({
        color: SECTOR_COLORS[f.properties.sector] || "#5A5550", weight: 1.5,
        fillColor: SECTOR_COLORS[f.properties.sector] || "#5A5550", fillOpacity: 0.18,
      }),
      onEachFeature: (f, layer) => {
        layer.bindTooltip(f.properties.sector, { className: "sector-tooltip", direction: "center", sticky: true });
        layer.on("click", () => {
          layer.bindPopup(`<div class="gam-popup"><div class="pop-fuente">Sector ${f.properties.sector}</div>` +
            `<div class="pop-meta">${f.properties.num_cuadrantes} cuadrantes</div></div>`).openPopup();
        });
      },
    }).addTo(map);

    const cuadrantesLayer = GAM_CUADRANTES_GJ
      ? L.geoJSON(GAM_CUADRANTES_GJ, {
          style: (f) => ({ color: "#ffffff", weight: 0.8, fillColor: SECTOR_COLORS[f.properties.sector] || "#5A5550", fillOpacity: 0.38 }),
          onEachFeature: (f, layer) => {
            layer.bindTooltip(f.properties.cuadrante_id, { sticky: true, className: "sector-tooltip" });
            layer.on("click", () => {
              layer.bindPopup(`<div class="gam-popup"><div class="pop-fuente">Cuadrante ${f.properties.cuadrante_id}</div>` +
                `<div class="pop-meta">Sector ${f.properties.sector} · Zona ${f.properties.zona}</div></div>`).openPopup();
            });
          },
        })
      : L.layerGroup();

    layers.current = {
      contornoLayer, sectoresLayer, cuadrantesLayer,
      markersLayer: L.layerGroup().addTo(map),
      dropdownLayer: L.layerGroup().addTo(map),
    };
    mapRef.current = map;

    map.fitBounds(contornoLayer.getBounds(), { padding: [10, 10] });
    renderMapaLeaflet("ciudadana");

    return () => { map.remove(); mapRef.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---- Re-render de marcadores al cambiar capa o dropdown ---- */
  useEffect(() => {
    if (!mapRef.current) return;
    if (dropdownValue) renderCapaDropdown(dropdownValue);
    else renderMapaLeaflet(capaActiva);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capaActiva, dropdownValue]);

  function limpiarOverlaysDropdown() {
    const { dropdownLayer, cuadrantesLayer, sectoresLayer } = layers.current;
    dropdownLayer.clearLayers();
    if (mapRef.current.hasLayer(cuadrantesLayer)) mapRef.current.removeLayer(cuadrantesLayer);
    sectoresLayer.eachLayer((l) => l.setStyle({ fillOpacity: 0.18 }));
  }

  function renderMapaLeaflet(capa) {
    const { markersLayer, sectoresLayer } = layers.current;
    markersLayer.clearLayers();
    limpiarOverlaysDropdown();

    if (capa === "ciudadana") {
      sectoresLayer.eachLayer((l) => l.setStyle({ fillOpacity: 0.3 }));
      S.sectores_gam.forEach((s) => {
        const c = centroideSector(SECTOR_ID_TO_NAME[s.id]);
        if (!c) return;
        const color = s.es_critico ? "#B1252B" : s.variacion_pct < -10 ? "#2D7A3E" : "#C17817";
        const icon = L.divIcon({
          html: `<div style="background:${color};color:white;border-radius:50%;width:44px;height:44px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,.3)">${s.total_2025}</div>`,
          className: "sector-bubble", iconSize: [44, 44], iconAnchor: [22, 22],
        });
        L.marker(c, { icon }).addTo(markersLayer).bindPopup(
          `<div class="gam-popup"><div class="pop-fuente">${s.nombre}${s.es_critico ? " · PRIORITARIO" : ""}</div>` +
          `<div class="pop-texto">${s.descripcion}</div>` +
          `<div class="pop-meta">Q4 2024: <strong>${s.total_2024}</strong> · Q4 2025: <strong>${s.total_2025}</strong><br>` +
          `Variación: <strong>${s.variacion_pct >= 0 ? "+" : ""}${s.variacion_pct.toFixed(1)}%</strong></div></div>`
        );
      });
    } else {
      sectoresLayer.eachLayer((l) => l.setStyle({ fillOpacity: 0.1 }));
      S.eventos.filter((e) => e.capa === capa && e.lat && e.lng).forEach((e) => {
        const color = NIVEL_COLOR[e.nivel_alerta] || "#5A5550";
        const size = e.nivel_alerta === "crisis" ? 9 : e.nivel_alerta === "riesgo" ? 7 : 5;
        const fecha = new Date(e.fecha).toLocaleDateString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" });
        let badges = "";
        if (e.clasificacion_bot === "bot") badges = ' <span style="background:#B1252B;color:white;font-size:9px;padding:1px 5px;border-radius:2px;">BOT</span>';
        else if (e.score_pauta && e.score_pauta.tiene_pauta) badges = ' <span style="background:#C8A55B;color:white;font-size:9px;padding:1px 5px;border-radius:2px;">PAUTA</span>';
        L.circleMarker([e.lat, e.lng], { radius: size, color: "white", weight: 2, fillColor: color, fillOpacity: 0.9 })
          .bindPopup(
            `<div class="gam-popup"><div class="pop-fuente">${e.fuente_nombre}${badges}</div>` +
            `<div class="pop-texto">${e.texto}</div>` +
            `<div class="pop-meta">${e.subcategoria_nombre} · ${e.colonia || "GAM"}<br>` +
            `${fecha} · Sector ${e.sector_nombre}<br>` +
            `<span class="pop-nivel ${e.nivel_alerta}">${e.nivel_alerta}</span> ` +
            `Score: <strong>${e.score_total.toFixed(2)}</strong></div></div>`
          ).addTo(markersLayer);
      });
    }
  }

  function renderCapaDropdown(value) {
    const { markersLayer, sectoresLayer, cuadrantesLayer, dropdownLayer } = layers.current;
    markersLayer.clearLayers();
    limpiarOverlaysDropdown();
    const modos = ["sectores", "cuadrantes", "subcat_alta", "hot"];
    if (!modos.includes(value)) { renderMapaLeaflet("ciudadana"); return; }

    if (value === "sectores") {
      sectoresLayer.eachLayer((l) => l.setStyle({ fillOpacity: 0.3 }));
      S.sectores_gam.forEach((s) => {
        const c = centroideSector(SECTOR_ID_TO_NAME[s.id]);
        if (!c) return;
        const color = s.es_critico ? "#B1252B" : s.variacion_pct < -10 ? "#2D7A3E" : "#C17817";
        const icon = L.divIcon({
          html: `<div style="background:${color};color:#fff;border-radius:50%;width:44px;height:44px;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;border:3px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.3)">${s.total_2025}</div>`,
          className: "sector-bubble", iconSize: [44, 44], iconAnchor: [22, 22],
        });
        L.marker(c, { icon }).addTo(dropdownLayer).bindPopup(
          `<div class="gam-popup"><div class="pop-fuente">${s.nombre}${s.es_critico ? " · PRIORITARIO" : ""}</div>` +
          `<div class="pop-meta">2024: <strong>${s.total_2024}</strong> · 2025: <strong>${s.total_2025}</strong><br>` +
          `Variación: <strong>${s.variacion_pct >= 0 ? "+" : ""}${s.variacion_pct.toFixed(1)}%</strong></div></div>`
        );
      });
    } else if (value === "cuadrantes") {
      sectoresLayer.eachLayer((l) => l.setStyle({ fillOpacity: 0.05 }));
      cuadrantesLayer.addTo(mapRef.current);
    } else if (value === "subcat_alta") {
      sectoresLayer.eachLayer((l) => l.setStyle({ fillOpacity: 0.12 }));
      let maxTot = 1;
      const datos = S.sectores_gam.map((s) => {
        const reps = (S.reportes_operativos[s.nombre] || []).filter((r) => r.impacto === "alto");
        const tot = reps.reduce((a, r) => a + (r.periodo_2025 || 0), 0);
        maxTot = Math.max(maxTot, tot);
        const top = reps.slice().sort((a, b) => b.periodo_2025 - a.periodo_2025).slice(0, 4);
        return { s, tot, top };
      });
      datos.forEach(({ s, tot, top }) => {
        const c = centroideSector(SECTOR_ID_TO_NAME[s.id]);
        if (!c) return;
        const r = 14 + Math.round(24 * Math.sqrt(tot / maxTot));
        const icon = L.divIcon({
          html: `<div style="background:#7A1623;color:#fff;border-radius:50%;width:${r * 2}px;height:${r * 2}px;display:flex;align-items:center;justify-content:center;font-weight:700;border:2px solid #fff;box-shadow:0 2px 8px rgba(0,0,0,.3)">${tot}</div>`,
          className: "sector-bubble", iconSize: [r * 2, r * 2], iconAnchor: [r, r],
        });
        const lis = top.map((t) => `<div style="display:flex;justify-content:space-between;gap:12px;"><span>${t.subcategoria_nombre}</span><strong>${t.periodo_2025}</strong></div>`).join("");
        L.marker(c, { icon }).addTo(dropdownLayer).bindPopup(
          `<div class="gam-popup"><div class="pop-fuente">${s.nombre} · alto impacto</div>` +
          `<div class="pop-meta"><strong>${tot}</strong> casos de alto impacto (2025)<br>${lis}</div></div>`
        );
      });
    } else if (value === "hot") {
      sectoresLayer.eachLayer((l) => l.setStyle({ fillOpacity: 0.08 }));
      S.eventos.filter((e) => typeof e.sentimiento === "number" && e.sentimiento < 0 && e.lat && e.lng).forEach((e) => {
        const inten = Math.min(1, Math.abs(e.sentimiento));
        const radius = 5 + Math.round(8 * inten);
        const color = e.sentimiento <= -0.6 ? "#7A1623" : e.sentimiento <= -0.3 ? "#B1252B" : "#C17817";
        let badges = "";
        if (e.clasificacion_bot === "bot") badges = ' <span style="background:#B1252B;color:#fff;font-size:9px;padding:1px 5px;border-radius:2px;">BOT</span>';
        else if (e.score_pauta && e.score_pauta.tiene_pauta) badges = ' <span style="background:#C8A55B;color:#fff;font-size:9px;padding:1px 5px;border-radius:2px;">PAUTA</span>';
        L.circleMarker([e.lat, e.lng], { radius, color: "#fff", weight: 1.5, fillColor: color, fillOpacity: 0.9 })
          .addTo(dropdownLayer)
          .bindPopup(
            `<div class="gam-popup"><div class="pop-fuente">${e.fuente_nombre}${badges}</div>` +
            `<div class="pop-texto">${e.texto}</div>` +
            `<div class="pop-meta">${e.subcategoria_nombre} · ${e.colonia || "GAM"}<br>` +
            `Sentimiento: <strong>${e.sentimiento.toFixed(2)}</strong> · Sector ${e.sector_nombre || ""}</div></div>`
          );
      });
    }
  }

  function seleccionarCapa(capa) {
    setDropdownValue("");
    setCapaActiva(capa);
  }

  /* ================= RENDER ================= */
  const ssc = SSC_DATA[sscPeriodo];
  const med = MED_DATA[medPeriodo];
  const sscBaja = ssc.variacion_pct < 0;

  return (
    <div className="panel-seguridad">
      {/* Barra propia */}
      <div className="vg-breadcrumb">Datos abiertos / Temas / Seguridad</div>
      <div className="vg-header-row">
        <h1 className="vg-title">SEGURIDAD</h1>
        <div className="vg-actions">
          <button className="vg-btn">Generar ficha</button>
          <button className="vg-btn">Exportar</button>
          <div className="vg-usuario"><div className="vg-usuario-dot"></div>USUARIO</div>
          <div className="vg-logo-fg">FUERZA<br /><span className="vg-logo-fg-text">GAM</span></div>
        </div>
      </div>

      {/* Tabs */}
      <div className="vg-tabs">
        {TABS.map((t) => (
          <button key={t.key} className={"vg-tab" + (tab === t.key ? " active" : "")} onClick={() => setTab(t.key)}>
            {t.label}
          </button>
        ))}
        <div className="vg-search"></div>
      </div>

      {/* Subheader */}
      <div className="vg-subheader">
        <div className="vg-subheader-text">{fechaSubheader()}</div>
        <div className="vg-en-vivo">DATOS EN VIVO</div>
      </div>

      {tab !== "general" ? (
        <div className="vg-pendiente">
          <p>La vista «{TABS.find((t) => t.key === tab)?.label}» está pendiente de construir en la próxima iteración.</p>
          <button className="vg-btn" onClick={() => setTab("general")}>← Volver a Vista general</button>
        </div>
      ) : (
        <div className="vg-main">
          {/* Columna izquierda: dos resúmenes */}
          <div className="vg-resumenes">
            {/* ===== SEGURIDAD CIUDADANA ===== */}
            <div className="vg-resumen vg-resumen-ciudadana">
              <div className="vg-resumen-header">
                <div className="vg-resumen-head-left">
                  <div className="vg-resumen-label">Capa operativa · SSC / Fuerza GAM</div>
                  <div className="vg-resumen-title">Seguridad Ciudadana</div>
                </div>
                <div className="vg-resumen-actions">
                  <div className="vg-periodo-toggle">
                    {["dia", "semana", "mes"].map((p) => (
                      <button key={p} className={"vg-periodo-btn" + (sscPeriodo === p ? " active" : "")} onClick={() => setSscPeriodo(p)}>
                        {p === "dia" ? "Día" : p === "semana" ? "Semana" : "Mes"}
                      </button>
                    ))}
                  </div>
                  <button className="vg-btn-sm" onClick={() => { setModal("ssc"); setModalPeriodo("dia"); }}>Ver detalle</button>
                  <button className="vg-btn-primary-guinda" title="Pendiente: enlazar a captura de reporte diario">+ Subir reporte diario</button>
                </div>
              </div>

              <div className="vg-resumen-body">
                <div className="vg-total-strip">
                  <div className="vg-total-block">
                    <div className="vg-total-label">Total <span>{PERIODO_LABELS[sscPeriodo]}</span></div>
                    <div className="vg-total-value">{fmt(ssc.total)}</div>
                  </div>
                  <div className="vg-total-var">
                    <div className={"vg-total-var-arrow" + (sscBaja ? "" : " subida")}>{sscBaja ? "▼" : "▲"}</div>
                    <div>
                      <div className={"vg-total-var-pct" + (sscBaja ? "" : " subida")}>{fmtPct(ssc.variacion_pct)}</div>
                      <div className="vg-total-var-text">vs período anterior</div>
                      <div className="vg-total-var-vals">{ssc.total_anterior} → {ssc.total}</div>
                    </div>
                  </div>
                </div>

                <div className="vg-cards-top">
                  <div className="vg-card vg-card-alto">
                    <div className="vg-card-title">Delitos de alto impacto</div>
                    <div className="vg-card-section">
                      <div className="vg-card-section-label">A la baja</div>
                      <ul className="vg-card-list">
                        {ssc.alto_a_baja.length ? ssc.alto_a_baja.map((d, i) => (
                          <li key={i}><span className="delito-nombre">{d.nombre}</span><span className="delito-num pct-baja">{fmtPct(d.pct)}</span></li>
                        )) : <li><em style={{ color: "var(--gam-ink-soft)", fontSize: 11 }}>Sin variaciones</em></li>}
                      </ul>
                    </div>
                    <div className="vg-card-section">
                      <div className="vg-card-section-label alza">Al alza</div>
                      <ul className="vg-card-list">
                        {ssc.alto_al_alza.length ? ssc.alto_al_alza.map((d, i) => (
                          <li key={i}><span className="delito-nombre">{d.nombre}</span><span className="delito-num pct-alza">{fmtPct(d.pct)}</span></li>
                        )) : <li><em style={{ color: "var(--gam-ink-soft)", fontSize: 11 }}>Sin alzas</em></li>}
                      </ul>
                    </div>
                  </div>
                  <div className="vg-card vg-card-colonias">
                    <div className="vg-card-title">Top 5 Colonias</div>
                    <ul className="vg-card-list">
                      {ssc.top_colonias.map((c, i) => (
                        <li key={i}><span className="delito-nombre">{i + 1}. {c.nombre}</span><span className="delito-num">{c.casos}</span></li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="vg-card vg-card-bajo">
                  <div className="vg-card-title">Delitos de bajo impacto</div>
                  <ul className="vg-card-list vg-grid-2">
                    {ssc.bajo_impacto.map((d, i) => (
                      <li key={i}><span className="delito-nombre">{d.nombre}</span><span className="delito-num">{d.actual}</span></li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>

            {/* ===== MEDIÁTICO COMBINADO ===== */}
            <div className="vg-resumen vg-resumen-mediatico">
              <div className="vg-resumen-header">
                <div className="vg-resumen-head-left">
                  <div className="vg-resumen-label">Capa percepción · Medios + Redes (combinado)</div>
                  <div className="vg-resumen-title">Resumen mediático</div>
                </div>
                <div className="vg-resumen-actions">
                  <div className="vg-periodo-toggle">
                    {["dia", "semana", "mes"].map((p) => (
                      <button key={p} className={"vg-periodo-btn" + (medPeriodo === p ? " active" : "")} onClick={() => setMedPeriodo(p)}>
                        {p === "dia" ? "Día" : p === "semana" ? "Semana" : "Mes"}
                      </button>
                    ))}
                  </div>
                  <button className="vg-btn-sm" onClick={() => { setModal("med"); setModalPeriodo("dia"); }}>Ver detalle</button>
                </div>
              </div>

              <div className="vg-resumen-body">
                <div className="vg-kpis-mini">
                  <div className="vg-kpi-mini">
                    <div className="vg-kpi-mini-label">Publicaciones</div>
                    <div className="vg-kpi-mini-value">{fmt(med.publicaciones)}</div>
                    <div className="vg-kpi-mini-foot">
                      <span className="vg-kpi-trend up-bad">
                        {medPeriodo === "dia" ? `▲ ${med.pub_24h_o_anterior || 0} en 24h` : `${med.publicaciones} publicaciones · ${med.dias}d`}
                      </span>
                    </div>
                  </div>
                  <div className="vg-kpi-mini alerta">
                    <div className="vg-kpi-mini-label">Alertas</div>
                    <div className="vg-kpi-mini-value">{fmt(med.alertas)}</div>
                    <div className="vg-kpi-mini-foot"><span className="vg-kpi-trend up-bad">{med.crisis} crisis · {med.riesgo} riesgo</span></div>
                  </div>
                  <div className="vg-kpi-mini">
                    <div className="vg-kpi-mini-label">Volumen menciones</div>
                    <div className="vg-kpi-mini-value">
                      {med.volumen >= 1000000 ? (med.volumen / 1000000).toFixed(1) + "M" : (med.volumen / 1000).toFixed(0) + "K"}
                    </div>
                    <div className="vg-kpi-mini-foot"><span className="vg-kpi-trend up-bad">▲ {med.volumen_var_pct}% vs anterior</span></div>
                  </div>
                </div>

                <div className="vg-cards-top">
                  <div className="vg-card vg-card-colonias-med">
                    <div className="vg-card-title">Top 5 Colonias mencionadas</div>
                    <ul className="vg-card-list">
                      {med.top_colonias_mencionadas.map((c, i) => (
                        <li key={i}><span className="delito-nombre">{i + 1}. {c.nombre}</span><span className="delito-num">{c.menciones} men.</span></li>
                      ))}
                    </ul>
                  </div>
                  <div className="vg-card vg-card-alto-med">
                    <div className="vg-card-title">Delitos alto impacto (menciones)</div>
                    <ul className="vg-card-list">
                      {med.top_delitos_alto_impacto.map((d, i) => (
                        <li key={i}><span className="delito-nombre">{d.nombre}</span><span className="delito-num">{d.menciones}</span></li>
                      ))}
                    </ul>
                  </div>
                </div>

                <div className="vg-stats-2col">
                  <div className="vg-stat-block">
                    <div className="vg-stat-block-head">
                      <div className="vg-stat-block-title">Sentimiento general</div>
                      <svg className="sparkline" viewBox="0 0 80 24" width="80" height="24">
                        <polygon points="0,24 0.0,10.6 13.3,19.6 26.7,7.8 40.0,15.9 53.3,2.0 66.7,21.2 80.0,22.0 80,24" fill="#B1252B" opacity="0.12" />
                        <polyline points="0.0,10.6 13.3,19.6 26.7,7.8 40.0,15.9 53.3,2.0 66.7,21.2 80.0,22.0" fill="none" stroke="#B1252B" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        <circle cx="80.0" cy="22.0" r="2" fill="#B1252B" />
                      </svg>
                    </div>
                    <div>
                      {[["negativo", "Negativo"], ["neutro", "Neutro"], ["positivo", "Positivo"]].map(([k, lbl]) => (
                        <div key={k} className={`vg-stat-row ${k}`}>
                          <div className="dot"></div><span className="nombre">{lbl}</span>
                          <span className="valor">{med.sentimiento[k].pct}% ({med.sentimiento[k].n})</span>
                        </div>
                      ))}
                    </div>
                  </div>
                  <div className="vg-stat-block">
                    <div className="vg-stat-block-head">
                      <div className="vg-stat-block-title">Atención mediática</div>
                      <svg className="sparkline" viewBox="0 0 80 24" width="80" height="24">
                        <polygon points="0,24 0.0,9.1 13.3,20.5 26.7,2.0 40.0,16.8 53.3,22.0 66.7,14.0 80.0,10.5 80,24" fill="#2D7A3E" opacity="0.12" />
                        <polyline points="0.0,9.1 13.3,20.5 26.7,2.0 40.0,16.8 53.3,22.0 66.7,14.0 80.0,10.5" fill="none" stroke="#2D7A3E" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                        <circle cx="80.0" cy="10.5" r="2" fill="#2D7A3E" />
                      </svg>
                    </div>
                    <div>
                      {[["atendido", "Atendidos"], ["en_proceso", "En proceso"], ["pendiente", "Pendientes"], ["sin_atencion", "Sin atención directa"]].map(([k, lbl]) => (
                        <div key={k} className={`vg-stat-row ${k}`}>
                          <div className="dot"></div><span className="nombre">{lbl}</span>
                          <span className="valor">{med.atencion[k].pct}% ({med.atencion[k].n})</span>
                        </div>
                      ))}
                    </div>
                    <div className="vg-stat-block-foot"><small>* Marcada manualmente por equipo de captura</small></div>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* Columna derecha: capas + mapa */}
          <div className="vg-right">
            <div className="vg-capas-row">
              {[
                { capa: "ciudadana", label: "Seguridad ciudadana", num: VG.total_2025, detail: "Capa operativa SSC" },
                { capa: "redes", label: "Redes sociales", num: S.resumen_redes.total, detail: "Cuentas X, FB, influencers" },
                { capa: "medios", label: "Medios", num: S.resumen_medios.total, detail: "Directorio curado" },
              ].map((c) => (
                <button key={c.capa} className={"vg-capa-btn" + (!dropdownValue && capaActiva === c.capa ? " active" : "")} onClick={() => seleccionarCapa(c.capa)}>
                  {c.label}
                  <span className="capa-num">{typeof c.num === "number" ? c.num.toLocaleString("es-MX") : c.num}</span>
                  <span className="vg-capa-detail">{c.detail}</span>
                  <span className="vg-detalle-btn" role="link" title={`Detalle de ${c.label} (pendiente)`} style={{ cursor: "pointer" }}
                    onClick={(ev) => { ev.stopPropagation(); }}>Ver detalle →</span>
                </button>
              ))}
            </div>

            <div className="vg-mapa-wrap">
              <div id="vg-leaflet-map" ref={mapEl}></div>
            </div>

            <select className="vg-dropdown" value={dropdownValue} onChange={(e) => setDropdownValue(e.target.value)}>
              <option value="">SELECCIONA UNA OPCIÓN DE CAPAS</option>
              <option value="sectores">Sectores SSC (8)</option>
              <option value="cuadrantes">Cuadrantes (98)</option>
              <option value="subcat_alta">Subcategorías de alto impacto</option>
              <option value="hot">Hotspots por sentimiento negativo</option>
            </select>
            <div style={{ fontSize: 11, color: "#9a948e", textAlign: "right", marginTop: 4 }}>Mapa · capas v2 · build 05-jun-2026</div>
          </div>
        </div>
      )}

      {/* ===== MODAL DETALLE ===== */}
      {modal && <ModalDetalle tipo={modal} periodo={modalPeriodo} setPeriodo={setModalPeriodo} onClose={() => setModal(null)} />}
    </div>
  );
}

/* ===== Modal de detalle histórico (gráfico + tabla) ===== */
function ModalDetalle({ tipo, periodo, setPeriodo, onClose }) {
  const n = periodo === "dia" ? 1 : periodo === "semana" ? 7 : 30;
  const datos = VG_HISTORICO.slice(-n);
  const campoY = tipo === "ssc" ? "casos_op" : "publicaciones_med";
  const colorBarra = tipo === "ssc" ? "#9D1C2E" : "#1B3A6B";
  const tituloGrafico = tipo === "ssc" ? "Total de casos" : "Publicaciones mediáticas";
  const maxVal = Math.max(...datos.map((d) => d[campoY]), 1);
  const svgH = 200, svgW = Math.max(640, datos.length * 22);
  const paso = (svgW - 50) / Math.max(datos.length, 1);

  return (
    <div className={"vg-modal" + (tipo === "med" ? " vg-modal-mediatico" : "")} style={{ display: "flex" }}>
      <div className="vg-modal-backdrop" onClick={onClose}></div>
      <div className="vg-modal-content">
        <div className="vg-modal-header">
          <div>
            <div className="vg-modal-label">{tipo === "ssc" ? "Capa operativa · SSC / Fuerza GAM" : "Capa percepción · Medios + Redes"}</div>
            <h2>{tipo === "ssc" ? "Detalle Seguridad Ciudadana" : "Detalle Resumen Mediático"}</h2>
          </div>
          <button className="vg-modal-close" onClick={onClose}>×</button>
        </div>
        <div className="vg-modal-body">
          <div className="vg-modal-tabs">
            {[["dia", "Día"], ["semana", "Semana (7d)"], ["mes", "Mes (30d)"]].map(([p, lbl]) => (
              <button key={p} className={"vg-modal-tab" + (periodo === p ? " active" : "")} onClick={() => setPeriodo(p)}>{lbl}</button>
            ))}
          </div>
          <div className="vg-grafico-hist">
            <svg viewBox={`0 0 ${svgW} ${svgH}`} width="100%" preserveAspectRatio="xMinYMid meet" style={{ height: 200 }}>
              <line x1="30" y1={svgH - 30} x2={svgW - 10} y2={svgH - 30} stroke="#E5DFD8" strokeWidth="1" />
              {datos.map((d, i) => {
                const x = 30 + i * paso;
                const w = Math.max(8, paso - 4);
                const h = (d[campoY] / maxVal) * (svgH - 60);
                const y = svgH - 30 - h;
                const mostrarLabel = n <= 7 || i % Math.max(1, Math.ceil(n / 10)) === 0;
                return (
                  <g key={i}>
                    <rect x={x} y={y} width={w} height={h} fill={colorBarra} rx="2" />
                    {mostrarLabel && <text x={x + w / 2} y={svgH - 12} textAnchor="middle" fontSize="9" fill="#5A5550" fontFamily="monospace">{d.dia}</text>}
                  </g>
                );
              })}
              <g transform="translate(30, 10)">
                <rect width="10" height="10" fill={colorBarra} /><text x="14" y="9" fontSize="10" fill="#5A5550">{tituloGrafico}</text>
              </g>
            </svg>
          </div>
          <div>
            <table className="modal-historico-tabla">
              <thead>
                {tipo === "ssc" ? (
                  <tr><th>Día</th><th className="num">Casos</th><th className="num">Publicaciones</th><th className="num">Sent. neg</th></tr>
                ) : (
                  <tr><th>Día</th><th className="num">Publicaciones</th><th className="num">Casos op</th><th className="num">Sent. neg</th><th className="num">% Atención</th></tr>
                )}
              </thead>
              <tbody>
                {[...datos].reverse().map((d, i) => tipo === "ssc" ? (
                  <tr key={i}><td>{d.dia}</td><td className="num"><strong>{d.casos_op}</strong></td><td className="num">{d.publicaciones_med}</td><td className="num">{d.sentimiento_negativo_pct}%</td></tr>
                ) : (
                  <tr key={i}><td>{d.dia}</td><td className="num"><strong>{d.publicaciones_med}</strong></td><td className="num">{d.casos_op}</td><td className="num">{d.sentimiento_negativo_pct}%</td><td className="num">{d.atencion_mediatica_pct}%</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
