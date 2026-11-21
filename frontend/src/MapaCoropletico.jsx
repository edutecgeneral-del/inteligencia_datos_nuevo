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

// Props (fase 5c):
//   datos        GeoJSON ya cargado (si viene, no se vuelve a pedir)
//   ancho        ancho lógico del SVG (la vista de redacción usa uno mayor)
//   seleccion    seccion_id resaltada
//   marcarRelato distingue con borde las secciones que ya tienen relato
//   atenuar      Set de seccion_id que NO pasan el filtro (se ven tenues)
// Props (fase 5d, para otros usos del mismo mapa; si no vienen, se colorea por tipo de votante):
//   colorDe(props)  color de relleno de la sección
//   marcaDe(props)  true → borde marcado (p. ej., sección prioritaria)
//   tipDe(props)    texto extra del tooltip
//   leyenda         [{ color, etiqueta, marca? }] en lugar de la de tipo de votante
export default function MapaCoropletico({ alto = 220, ancho = 320, onSeccion, datos = null, seleccion = null,
                                          marcarRelato = false, atenuar = null,
                                          colorDe = null, marcaDe = null, tipDe = null, leyenda = null }) {
  const [geoPropio, setGeo] = useState(null);
  const [cargando, setCargando] = useState(!datos);
  const [error, setError] = useState(null);
  const [hover, setHover] = useState(null);
  const geo = datos || geoPropio;

  useEffect(() => {
    if (datos) return undefined;
    let vivo = true;
    setCargando(true); setError(null);
    fetch(`${API}/api/estrategia/relato-mapa`, opcionesCampana())  // el ámbito sale de la campaña elegida
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { if (vivo) { setGeo(d); setCargando(false); } })
      .catch((e) => { if (vivo) { setError(e.message); setCargando(false); } });
    return () => { vivo = false; };
  }, [datos]);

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

    const W = ancho, H = alto;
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
  }, [geo, alto, ancho]);

  if (cargando && !geo) return <div className="cor-loader" style={{ height: alto }}>Cargando mapa…</div>;
  if (error) return <div className="cor-error">No se pudo cargar el mapa: {error}</div>;
  if (!proyectado) return <div className="cor-vacio" style={{ height: alto }}>Sin secciones para mostrar.</div>;

  const resumen = geo.resumen || {};

  return (
    <div className="cor-wrap">
      <svg viewBox={`0 0 ${proyectado.W} ${proyectado.H}`} className="cor-svg" preserveAspectRatio="xMidYMid meet">
        {proyectado.paths.map((p, i) => {
          const tipo = p.props?.tipo_votante;
          const color = colorDe ? colorDe(p.props || {}) : (COLOR_VOTANTE[tipo] || COLOR_VOTANTE._sin);
          const clases = "cor-seccion" + (hover === i ? " cor-hover" : "")
            + (marcarRelato && p.props?.tiene_relato ? " cor-con-relato" : "")
            + (marcaDe && marcaDe(p.props || {}) ? " cor-con-relato" : "")
            + (atenuar && atenuar.has(p.props?.seccion_id) ? " cor-tenue" : "");
          return (
            <path
              key={i} d={p.d} fill={color} className={clases}
              onMouseEnter={() => setHover(i)}
              onMouseLeave={() => setHover(null)}
              onClick={() => onSeccion && onSeccion(p.props)}
            />
          );
        })}
        {/* la sección elegida, encima de todas para que su borde se vea completo */}
        {seleccion != null && proyectado.paths.filter((p) => p.props?.seccion_id === seleccion).map((p) => (
          <path key="sel" d={p.d} fill="none" className="cor-sel" />
        ))}
      </svg>

      {/* Tooltip de la sección bajo el cursor */}
      {hover != null && proyectado.paths[hover] && (
        <div className="cor-tip">
          Sección {proyectado.paths[hover].props?.seccion}
          {proyectado.paths[hover].props?.tipo_votante &&
            <> · {ETIQUETA_VOTANTE[proyectado.paths[hover].props.tipo_votante]}</>}
          {marcarRelato && <> · {proyectado.paths[hover].props?.tiene_relato ? "con relato" : "sin relato"}</>}
          {tipDe && tipDe(proyectado.paths[hover].props || {}) && <> · {tipDe(proyectado.paths[hover].props || {})}</>}
        </div>
      )}

      {/* Leyenda */}
      {leyenda ? (
        <div className="cor-leyenda">
          {leyenda.map((l) => (
            <span key={l.etiqueta}><i className={l.marca ? "cor-ley-relato" : undefined}
              style={l.marca ? undefined : { background: l.color }} /> {l.etiqueta}</span>
          ))}
        </div>
      ) : (
      <div className="cor-leyenda">
        <span><i style={{ background: COLOR_VOTANTE.duro }} /> Duro</span>
        <span><i style={{ background: COLOR_VOTANTE.blando }} /> Blando</span>
        <span><i style={{ background: COLOR_VOTANTE.oposicion }} /> Oposición</span>
        {marcarRelato && <span><i className="cor-ley-relato" /> Con relato</span>}
      </div>
      )}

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
