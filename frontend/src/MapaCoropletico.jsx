import { useState, useEffect, useMemo } from "react";
import "./MapaCoropletico.css";

import { opcionesCampana } from "./campanaActiva.js";
/*
 * MapaCoropletico — mini-mapa de secciones electorales coloreadas por tipo de
 * votante (Relato Territorial, documento §1.1). SVG puro, sin librería de mapas.
 *
 * Lee el GeoJSON de /api/estrategia/relato-mapa (geo.secciones + el tipo de votante
 * que asigna Estrategia, tabla core.estrategia_relato_seccion). Proyecta los
 * polígonos con una proyección equirectangular simple (suficiente a escala municipal)
 * y colorea cada sección. La lógica de color se exporta para reutilizarla en el
 * módulo Territorio (que tendrá su propio motor de mapa a pantalla completa).
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

// Paleta por tipo de votante (reutilizable). Coherente con la barra del resumen.
export const COLOR_VOTANTE = {
  duro:      "#2d7a3e",   // verde: voto sólido
  blando:    "#c17817",   // ámbar: por convencer
  oposicion: "#c8bfb4",   // gris: voto de oposición (clasificación del análisis electoral)
  _sin:      "#ece7e0",   // sin asignar
};

export const ETIQUETA_VOTANTE = {
  duro: "Duro", blando: "Blando", oposicion: "Oposición",
};

export default function MapaCoropletico({ municipioId = 1, alto = 220, onSeccion }) {
  const [geo, setGeo] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [hover, setHover] = useState(null);

  useEffect(() => {
    let vivo = true;
    setCargando(true); setError(null);
    fetch(`${API}/api/estrategia/relato-mapa?municipio=${municipioId}`, opcionesCampana())
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { if (vivo) { setGeo(d); setCargando(false); } })
      .catch((e) => { if (vivo) { setError(e.message); setCargando(false); } });
    return () => { vivo = false; };
  }, [municipioId]);

  // Proyección: calcula el bounding box y mapea lon/lat a coordenadas SVG.
  const proyectado = useMemo(() => {
    if (!geo?.features?.length) return null;
    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
    const anillosPorFeature = geo.features.map((f) => {
      const polys = extraerAnillos(f.geometry);
      polys.forEach((anillo) => anillo.forEach(([x, y]) => {
        if (x < minX) minX = x; if (x > maxX) maxX = x;
        if (y < minY) minY = y; if (y > maxY) maxY = y;
      }));
      return { polys, props: f.properties };
    });

    const W = 320, H = alto;
    const escala = Math.min(W / (maxX - minX), H / (maxY - minY));
    const offX = (W - (maxX - minX) * escala) / 2;
    const offY = (H - (maxY - minY) * escala) / 2;
    // lat invertida (norte arriba)
    const px = (x) => offX + (x - minX) * escala;
    const py = (y) => H - (offY + (y - minY) * escala);

    const paths = anillosPorFeature.map(({ polys, props }) => ({
      d: polys.map((anillo) => "M" + anillo.map(([x, y]) => `${px(x).toFixed(1)},${py(y).toFixed(1)}`).join("L") + "Z").join(" "),
      props,
    }));
    return { paths, W, H };
  }, [geo, alto]);

  if (cargando) return <div className="cor-loader" style={{ height: alto }}>Cargando mapa…</div>;
  if (error) return <div className="cor-error">No se pudo cargar el mapa: {error}</div>;
  if (!proyectado) return <div className="cor-vacio" style={{ height: alto }}>Sin secciones para mostrar.</div>;

  const resumen = geo.resumen || {};

  return (
    <div className="cor-wrap">
      <svg viewBox={`0 0 ${proyectado.W} ${proyectado.H}`} className="cor-svg" preserveAspectRatio="xMidYMid meet">
        {proyectado.paths.map((p, i) => {
          const tipo = p.props?.tipo_votante;
          const color = COLOR_VOTANTE[tipo] || COLOR_VOTANTE._sin;
          return (
            <path
              key={i} d={p.d} fill={color}
              className={"cor-seccion" + (hover === i ? " cor-hover" : "")}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onClick={() => onSeccion && onSeccion(p.props)}
            />
          );
        })}
      </svg>

      {/* Tooltip de la sección bajo el cursor */}
      {hover != null && proyectado.paths[hover] && (
        <div className="cor-tip">
          Sección {proyectado.paths[hover].props?.seccion}
          {proyectado.paths[hover].props?.tipo_votante &&
            <> · {ETIQUETA_VOTANTE[proyectado.paths[hover].props.tipo_votante]}</>}
        </div>
      )}

      {/* Leyenda */}
      <div className="cor-leyenda">
        <span><i style={{ background: COLOR_VOTANTE.duro }} /> Duro</span>
        <span><i style={{ background: COLOR_VOTANTE.blando }} /> Blando</span>
        <span><i style={{ background: COLOR_VOTANTE.oposicion }} /> Oposición</span>
      </div>

      {resumen.tiene_semilla && <div className="cor-semilla">Datos de ejemplo</div>}
    </div>
  );
}

// Extrae los anillos exteriores de una geometría Polygon o MultiPolygon.
function extraerAnillos(geometry) {
  if (!geometry) return [];
  if (geometry.type === "Polygon") {
    return [geometry.coordinates[0]];  // anillo exterior
  }
  if (geometry.type === "MultiPolygon") {
    return geometry.coordinates.map((poly) => poly[0]);
  }
  return [];
}
