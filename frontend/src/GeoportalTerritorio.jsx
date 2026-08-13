import { useEffect, useRef, useState } from "react";
import { useLeaflet } from "./useLeaflet";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/territorio";

/* escala de color coroplética: blanco (0) → rojo (max). Rojo = más actividad. */
function colorEscala(v, max) {
  if (!v || v <= 0) return "#ffffff";
  const t = Math.min(1, v / (max || 1));
  // interpolar blanco → guinda
  const r = Math.round(255 - t * (255 - 157));
  const g = Math.round(255 - t * (255 - 28));
  const b = Math.round(255 - t * (255 - 46));
  return `rgb(${r},${g},${b})`;
}

/*
 * Geoportal del Mapa de Promoción del Voto. Leaflet puro.
 * Capas: (a) coroplético actividades totales, (b) coroplético propaganda,
 *        (c) puntos de actividades (clic → onSeleccionar).
 * props: { ambito, catalogoActividades, catalogoTipos, onSeleccionar }
 */
export default function GeoportalTerritorio({ ambito, catalogoActividades = [], catalogoTipos = [], onSeleccionar }) {
  const L = useLeaflet();
  const contenedor = useRef(null);
  const mapaRef = useRef(null);
  const capasRef = useRef({ total: null, propaganda: null, puntos: null });
  const geojsonRef = useRef(null);

  const [capaActiva, setCapaActiva] = useState("total"); // 'total' | 'propaganda'
  const [mostrarPuntos, setMostrarPuntos] = useState(true);
  const [filtroActividad, setFiltroActividad] = useState("");
  const [filtroTipo, setFiltroTipo] = useState("");
  const [panelAbierto, setPanelAbierto] = useState(true);
  const [maxTotal, setMaxTotal] = useState(1);
  const [maxProp, setMaxProp] = useState(1);
  const [listo, setListo] = useState(false);

  // 1. Inicializar el mapa cuando Leaflet esté listo
  useEffect(() => {
    if (!L || !contenedor.current || mapaRef.current) return;
    const mapa = L.map(contenedor.current, { zoomControl: true, scrollWheelZoom: true })
      .setView([19.33, -99.15], 13); // centro aprox D30 Coyoacán
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "© OpenStreetMap", maxZoom: 19,
    }).addTo(mapa);
    mapaRef.current = mapa;
    setListo(true);
    return () => { mapa.remove(); mapaRef.current = null; };
  }, [L]);

  // 2. Cargar el GeoJSON del coroplético
  useEffect(() => {
    if (!listo) return;
    const params = new URLSearchParams();
    if (ambito != null) params.set("ambito", ambito);
    fetch(`${API}/mapa?${params}`, { credentials: "include" })
      .then((r) => r.json())
      .then((gj) => {
        geojsonRef.current = gj;
        setMaxTotal(Number(gj.max_total) || 1);
        setMaxProp(Number(gj.max_propaganda) || 1);
        dibujarCoropletico();
      })
      .catch(() => {});
  }, [listo, ambito]);

  // 3. Redibujar coroplético al cambiar de capa
  function dibujarCoropletico() {
    const L2 = window.L, mapa = mapaRef.current, gj = geojsonRef.current;
    if (!L2 || !mapa || !gj) return;
    ["total", "propaganda"].forEach((k) => {
      if (capasRef.current[k]) { mapa.removeLayer(capasRef.current[k]); capasRef.current[k] = null; }
    });
    const campo = capaActiva === "propaganda" ? "act_propaganda" : "total_act";
    const max = capaActiva === "propaganda" ? maxProp : maxTotal;
    const capa = L2.geoJSON(gj, {
      style: (f) => ({
        fillColor: colorEscala(f.properties[campo], max),
        weight: 0.6, color: "#b4ac9e", fillOpacity: 0.75,
      }),
      onEachFeature: (f, layer) => {
        const p = f.properties;
        layer.bindTooltip(
          `Sección ${p.seccion}<br>${p[campo]} ${capaActiva === "propaganda" ? "de propaganda" : "actividades"}` +
          (p.prioritaria ? "<br><b>prioritaria</b>" : ""),
          { sticky: true }
        );
      },
    }).addTo(mapa);
    capasRef.current[capaActiva] = capa;
    try { mapa.fitBounds(capa.getBounds(), { padding: [20, 20] }); } catch (e) {}
  }
  useEffect(() => { if (listo) dibujarCoropletico(); }, [capaActiva, maxTotal, maxProp]);

  // 4. Cargar/actualizar puntos según filtros
  useEffect(() => {
    if (!listo) return;
    const mapa = mapaRef.current, L2 = window.L;
    if (capasRef.current.puntos) { mapa.removeLayer(capasRef.current.puntos); capasRef.current.puntos = null; }
    if (!mostrarPuntos) return;

    const params = new URLSearchParams();
    if (ambito != null) params.set("ambito", ambito);
    if (filtroActividad) params.set("actividad", filtroActividad);
    if (filtroTipo) params.set("tipo", filtroTipo);
    fetch(`${API}/puntos?${params}`, { credentials: "include" })
      .then((r) => r.json())
      .then((pts) => {
        const grupo = L2.layerGroup();
        pts.forEach((pt) => {
          const m = L2.circleMarker([pt.lat, pt.lng], {
            radius: 6, fillColor: pt.color || "#2a78d6", color: "#fff",
            weight: 1.5, fillOpacity: 0.9,
          });
          m.bindTooltip(`${pt.actividad} · ${pt.fecha}`);
          m.on("click", () => cargarDetalle(pt.id));
          grupo.addLayer(m);
        });
        grupo.addTo(mapa);
        capasRef.current.puntos = grupo;
      })
      .catch(() => {});
  }, [listo, ambito, mostrarPuntos, filtroActividad, filtroTipo]);

  function cargarDetalle(id) {
    fetch(`${API}/actividad/${id}`, { credentials: "include" })
      .then((r) => r.json())
      .then((det) => onSeleccionar && onSeleccionar(det))
      .catch(() => {});
  }

  return (
    <div className="terr-geo">
      <div ref={contenedor} className="terr-mapa" />

      {/* Widget colapsable de capas y filtros */}
      <div className={"terr-control" + (panelAbierto ? " abierto" : "")}>
        <button className="terr-control-toggle" onClick={() => setPanelAbierto((v) => !v)}>
          {panelAbierto ? "▸ Capas" : "◂"}
        </button>
        {panelAbierto && (
          <div className="terr-control-body">
            <div className="terr-control-sec">
              <div className="terr-control-t">Capa coroplética</div>
              <label className="terr-radio">
                <input type="radio" name="capa" checked={capaActiva === "total"}
                  onChange={() => setCapaActiva("total")} /> Actividades totales
              </label>
              <label className="terr-radio">
                <input type="radio" name="capa" checked={capaActiva === "propaganda"}
                  onChange={() => setCapaActiva("propaganda")} /> Solo propaganda
              </label>
              <div className="terr-escala">
                <span>menos</span>
                <span className="terr-escala-barra" />
                <span>más</span>
              </div>
            </div>

            <div className="terr-control-sec">
              <label className="terr-check">
                <input type="checkbox" checked={mostrarPuntos}
                  onChange={(e) => setMostrarPuntos(e.target.checked)} /> Ubicación de actividades
              </label>
            </div>

            <div className="terr-control-sec">
              <div className="terr-control-t">Filtros de puntos</div>
              <select className="terr-select" value={filtroActividad}
                onChange={(e) => setFiltroActividad(e.target.value)} disabled={!mostrarPuntos}>
                <option value="">Toda actividad</option>
                {catalogoActividades.map((a) => <option key={a.id} value={a.id}>{a.nombre}</option>)}
              </select>
              <select className="terr-select" value={filtroTipo}
                onChange={(e) => setFiltroTipo(e.target.value)} disabled={!mostrarPuntos}>
                <option value="">Todo tipo</option>
                {catalogoTipos.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
              </select>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
