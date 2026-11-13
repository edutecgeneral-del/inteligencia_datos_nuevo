import { useState, useEffect, useRef, useCallback } from "react";
import "./MapaConceptual.css";

import { opcionesCampana } from "./campanaActiva.js";
/*
 * MapaConceptual — vista de "Estrategia General" (documento §4).
 * Grafo SVG: nodos (Problema, Mensaje, Personaje, Audiencias) con su frase-resumen
 * real, aristas con evidencia del Diagnóstico, arrastrables y clicables.
 *
 * Todo desde /api/estrategia-mapa (core.estrategia_mapa_config):
 *  - nodo: resumen, estado, columna (color), con_evidencia (libro), editado_reciente (lápiz)
 *  - arista: etiqueta + evidencia (texto y fuente)
 * Interacción: arrastrar nodo (guarda posición), clic en nodo → editar tarjeta,
 * clic en arista → panel de evidencia. Datos de ejemplo van marcados como semilla.
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

// Color por columna (misma paleta del lienzo).
const COLOR_COLUMNA = {
  identidad:       "#534AB7",
  posicionamiento: "#993C1D",
  despliegue:      "#0F6E56",
};
const NODO_W = 170, NODO_H = 76;

export default function MapaConceptual({ municipioId = 1, puedeEditar, onEditarNodo, onCerrar }) {
  const [mapa, setMapa] = useState(null);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState(null);
  const [aristaSel, setAristaSel] = useState(null);
  const [pos, setPos] = useState({});           // posiciones locales {clave:{x,y}}
  const svgRef = useRef(null);
  const drag = useRef(null);                     // {clave, dx, dy}

  useEffect(() => {
    let vivo = true;
    setCargando(true); setError(null);
    fetch(`${API}/api/estrategia-mapa?municipio=${municipioId}`, opcionesCampana())
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => {
        if (!vivo) return;
        setMapa(d);
        const p = {};
        (d.nodos || []).forEach((n) => { p[n.clave] = { x: n.x ?? 100, y: n.y ?? 100 }; });
        setPos(p);
        setCargando(false);
      })
      .catch((e) => { if (vivo) { setError(e.message); setCargando(false); } });
    return () => { vivo = false; };
  }, [municipioId]);

  // Guarda la posición de un nodo tras soltarlo (solo admin).
  const guardarPos = useCallback((clave, x, y) => {
    if (!puedeEditar) return;
    fetch(`${API}/api/estrategia-mapa/posicion`, opcionesCampana({
      method: "PUT", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ municipio: municipioId, clave, x, y }),
    })).catch(() => { /* best-effort */ });
  }, [municipioId, puedeEditar]);

  function coordSVG(e) {
    const svg = svgRef.current;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const m = svg.getScreenCTM().inverse();
    return pt.matrixTransform(m);
  }

  function onNodoDown(e, clave) {
    if (!puedeEditar) return;
    e.stopPropagation();
    const c = coordSVG(e);
    drag.current = { clave, dx: c.x - pos[clave].x, dy: c.y - pos[clave].y, movido: false };
  }
  function onMove(e) {
    if (!drag.current) return;
    const c = coordSVG(e);
    const { clave, dx, dy } = drag.current;
    drag.current.movido = true;
    setPos((prev) => ({ ...prev, [clave]: { x: c.x - dx, y: c.y - dy } }));
  }
  function onUp() {
    if (drag.current && drag.current.movido) {
      const { clave } = drag.current;
      const p = pos[clave];
      guardarPos(clave, Math.round(p.x), Math.round(p.y));
    }
    drag.current = null;
  }

  if (cargando) return <div className="mc-loader">Cargando mapa conceptual…</div>;
  if (error) return <div className="mc-error">No se pudo cargar: {error}</div>;
  if (!mapa) return null;

  const nodos = mapa.nodos || [];
  const aristas = mapa.aristas || [];
  const centro = (clave) => {
    const p = pos[clave]; if (!p) return { x: 0, y: 0 };
    return { x: p.x + NODO_W / 2, y: p.y + NODO_H / 2 };
  };

  return (
    <div className="mc-wrap">
      <div className="mc-barra">
        <div>
          <div className="mc-eyebrow">ESTRATEGIA / MAPA CONCEPTUAL</div>
          <h2 className="mc-titulo">Estrategia General</h2>
        </div>
        <div className="mc-barra-acc">
          {mapa.tiene_semilla && <span className="mc-semilla-badge">Datos de ejemplo</span>}
          <button className="mc-volver" onClick={onCerrar}>← Volver al lienzo</button>
        </div>
      </div>

      <div className="mc-lienzo">
        <svg
          ref={svgRef} className="mc-svg" viewBox="0 0 640 440" preserveAspectRatio="xMidYMid meet"
          onMouseMove={onMove} onMouseUp={onUp} onMouseLeave={onUp}
        >
          {/* Aristas */}
          {aristas.map((a) => {
            const o = centro(a.origen), d = centro(a.destino);
            const mx = (o.x + d.x) / 2, my = (o.y + d.y) / 2;
            const activa = aristaSel?.id === a.id;
            return (
              <g key={a.id} className="mc-arista" onClick={() => setAristaSel(a)}>
                <line x1={o.x} y1={o.y} x2={d.x} y2={d.y}
                  className={"mc-arista-linea" + (activa ? " activa" : "")} />
                {a.etiqueta && (
                  <g transform={`translate(${mx},${my})`}>
                    <rect x="-42" y="-11" width="84" height="22" rx="11" className="mc-arista-chip" />
                    <text className="mc-arista-txt" textAnchor="middle" dy="4">{a.etiqueta}</text>
                  </g>
                )}
              </g>
            );
          })}

          {/* Nodos */}
          {nodos.map((n) => {
            const p = pos[n.clave] || { x: 0, y: 0 };
            const color = COLOR_COLUMNA[n.columna] || "#9d1c2e";
            const vacio = n.estado === "vacio";
            return (
              <g key={n.clave}
                 transform={`translate(${p.x},${p.y})`}
                 className={"mc-nodo" + (puedeEditar ? " editable" : "") + (vacio ? " vacio" : "")}
                 onMouseDown={(e) => onNodoDown(e, n.clave)}
                 onClick={() => { if (!drag.current?.movido && onEditarNodo) onEditarNodo(n.clave); }}>
                <rect width={NODO_W} height={NODO_H} rx="12"
                  className="mc-nodo-caja" style={{ stroke: color }} />
                <rect width="5" height={NODO_H} rx="2.5" style={{ fill: color }} />
                <text className="mc-nodo-etq" x="16" y="22" style={{ fill: color }}>
                  {n.etiqueta.toUpperCase()}
                </text>
                <foreignObject x="14" y="28" width={NODO_W - 46} height={NODO_H - 34}>
                  <div className="mc-nodo-resumen">
                    {vacio ? <span className="mc-nodo-sin">Sin definir</span> : n.resumen}
                  </div>
                </foreignObject>
                {/* Íconos: libro (respaldo) / lápiz (editado reciente) */}
                <g transform={`translate(${NODO_W - 24},14)`} className="mc-nodo-iconos">
                  {n.con_evidencia && <text className="mc-ico" title="Respaldado por Diagnóstico">📖</text>}
                  {n.editado_reciente && <text className="mc-ico" y="16" title="Editado recientemente">✎</text>}
                </g>
              </g>
            );
          })}
        </svg>

        {/* Panel de evidencia al clic en arista (documento §1.4.1) */}
        {aristaSel && (
          <div className="mc-evidencia">
            <button className="mc-ev-cerrar" onClick={() => setAristaSel(null)}>✕</button>
            <div className="mc-ev-rel">
              {nombreNodo(nodos, aristaSel.origen)} <span className="mc-ev-flecha">→</span> {nombreNodo(nodos, aristaSel.destino)}
            </div>
            <div className="mc-ev-etq">{aristaSel.etiqueta}</div>
            {aristaSel.evidencia_texto ? (
              <>
                <div className="mc-ev-titulo">Evidencia del Diagnóstico</div>
                <p className="mc-ev-texto">“{aristaSel.evidencia_texto}”</p>
                {aristaSel.evidencia_fuente && <div className="mc-ev-fuente">— {aristaSel.evidencia_fuente}</div>}
              </>
            ) : (
              <div className="mc-ev-pendiente">Sin evidencia del Diagnóstico vinculada todavía.</div>
            )}
            {aristaSel.es_semilla && <div className="mc-ev-semilla">Ejemplo — reemplazar con datos reales</div>}
          </div>
        )}
      </div>

      <div className="mc-ayuda">
        {puedeEditar
          ? "Arrastra los nodos para reacomodar · clic en un nodo para editarlo · clic en una relación para ver su evidencia."
          : "Clic en una relación para ver su evidencia. La edición está reservada a administradores."}
      </div>
    </div>
  );
}

function nombreNodo(nodos, clave) {
  return nodos.find((n) => n.clave === clave)?.etiqueta || clave;
}
