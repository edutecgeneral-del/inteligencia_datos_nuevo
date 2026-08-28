// CarruselFotos.jsx — ventana emergente con las fotos de un punto. Arrastrable, minimizable,
// expandible y cerrable. Navegación entre fotos con flechas. Reutiliza el patrón de la tabla.
import { useState, useRef, useCallback, useEffect } from "react";
import "./CarruselFotos.css";

// Prefija rutas relativas con el origen del backend (las fotos se sirven desde ahí).
const ORIGEN = (import.meta.env.VITE_API_URL || "http://localhost:3001").replace(/\/api.*$/, "");
const url = (f) => (f && f.startsWith("http") ? f : `${ORIGEN}${f || ""}`);

export default function CarruselFotos({ fotos = [], titulo, onCerrar }) {
  const [i, setI] = useState(0);
  const [min, setMin] = useState(false);
  const [pos, setPos] = useState({ x: 160, y: 120 });
  const [tam, setTam] = useState({ w: 420, h: 360 });
  const [expandida, setExpandida] = useState(false);
  const arrastre = useRef(null);
  const resize = useRef(null);

  useEffect(() => {
    const mv = (e) => {
      if (arrastre.current) {
        setPos({
          x: Math.max(0, Math.min(window.innerWidth - 200, e.clientX - arrastre.current.dx)),
          y: Math.max(0, Math.min(window.innerHeight - 60, e.clientY - arrastre.current.dy)),
        });
      } else if (resize.current) {
        setTam({
          w: Math.max(260, Math.min(window.innerWidth - pos.x - 8, resize.current.w + (e.clientX - resize.current.x))),
          h: Math.max(220, Math.min(window.innerHeight - pos.y - 8, resize.current.h + (e.clientY - resize.current.y))),
        });
      }
    };
    const up = () => { arrastre.current = null; resize.current = null; };
    window.addEventListener("mousemove", mv);
    window.addEventListener("mouseup", up);
    return () => { window.removeEventListener("mousemove", mv); window.removeEventListener("mouseup", up); };
  }, [pos]);

  const onDown = useCallback((e) => {
    arrastre.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y }; e.preventDefault();
  }, [pos]);
  const onResizeDown = useCallback((e) => {
    resize.current = { x: e.clientX, y: e.clientY, w: tam.w, h: tam.h }; e.preventDefault(); e.stopPropagation();
  }, [tam]);
  const toggleExpandir = () => {
    if (expandida) { setExpandida(false); setTam({ w: 420, h: 360 }); setPos({ x: 160, y: 120 }); }
    else { setExpandida(true); setPos({ x: 30, y: 30 }); setTam({ w: window.innerWidth - 60, h: window.innerHeight - 60 }); }
  };

  const n = fotos.length;
  const ir = (d) => setI((v) => (v + d + n) % n);

  return (
    <div className={"cf-win" + (min ? " min" : "")}
      style={{ left: pos.x, top: pos.y, width: min ? undefined : tam.w, height: min ? undefined : tam.h }}>
      <div className="cf-barra" onMouseDown={onDown}>
        <div className="cf-titulo"><span className="cf-grip">⠿</span><b>{titulo || "Fotos"}</b>
          {n > 0 && <span className="cf-n">{i + 1}/{n}</span>}</div>
        <div className="cf-acciones">
          <button className="cf-ico" onClick={toggleExpandir} title={expandida ? "Restaurar" : "Expandir"}>▢</button>
          <button className="cf-ico" onClick={() => setMin((v) => !v)} title={min ? "Restaurar" : "Minimizar"}>{min ? "▣" : "—"}</button>
          <button className="cf-ico" onClick={onCerrar} title="Cerrar">✕</button>
        </div>
      </div>

      {!min && (
        <div className="cf-cuerpo">
          {n === 0 ? (
            <div className="cf-vacio">Este registro no tiene fotos.</div>
          ) : (
            <>
              <div className="cf-visor">
                <img src={url(fotos[i])} alt={`Foto ${i + 1}`} />
              </div>
              {n > 1 && (
                <>
                  <button className="cf-nav izq" onClick={() => ir(-1)} title="Anterior">‹</button>
                  <button className="cf-nav der" onClick={() => ir(1)} title="Siguiente">›</button>
                  <div className="cf-puntos">
                    {fotos.map((_, j) => (
                      <span key={j} className={"cf-punto" + (j === i ? " on" : "")} onClick={() => setI(j)} />
                    ))}
                  </div>
                </>
              )}
            </>
          )}
        </div>
      )}
      {!min && <div className="cf-resize" onMouseDown={onResizeDown} />}
    </div>
  );
}
