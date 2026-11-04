// Ventana flotante sobre el mapa: se MUEVE (arrastrando su barra), se REDIMENSIONA (bordes y
// esquinas) y se EXPANDE (botón ▢ o doble clic en la barra). Se usa para los paneles de los
// widgets (Capas, Filtros, Panorama general). Recuerda su lugar y tamaño mientras dure la sesión,
// aunque se cierre y se vuelva a abrir.
import { useCallback, useEffect, useRef, useState } from 'react';

const MEMORIA = {};                       // id -> { geo, exp }
const ASAS = ['n', 'e', 's', 'w', 'ne', 'nw', 'se', 'sw'];
const MIN_W = 300, MIN_H = 150;
const lim = (v, a, b) => Math.max(a, Math.min(b, v));

export default function VentanaFlotante({
  id, titulo, onCerrar, contenedorRef, className = '', extraEncabezado = null, children,
}) {
  const panelRef = useRef(null);
  const [geo, setGeoE] = useState(() => MEMORIA[id]?.geo ?? null);   // { left, top, width, height } | null
  const [exp, setExpE] = useState(() => MEMORIA[id]?.exp ?? false);
  const setGeo = useCallback((g) => { MEMORIA[id] = { ...MEMORIA[id], geo: g }; setGeoE(g); }, [id]);
  const setExp = useCallback((fn) => setExpE((v) => {
    const n = typeof fn === 'function' ? fn(v) : fn;
    MEMORIA[id] = { ...MEMORIA[id], exp: n };
    return n;
  }), [id]);

  // Si la ventana recordada ya no cabe en el visor (p. ej. ventana del navegador más chica), se ajusta.
  useEffect(() => {
    const cont = contenedorRef.current;
    if (!geo || !cont) return;
    const rc = cont.getBoundingClientRect();
    const width = Math.min(geo.width, rc.width), height = Math.min(geo.height, rc.height);
    const left = lim(geo.left, 0, Math.max(0, rc.width - width));
    const top = lim(geo.top, 0, Math.max(0, rc.height - height));
    if (width !== geo.width || height !== geo.height || left !== geo.left || top !== geo.top)
      setGeo({ left, top, width, height });
    // sólo al montar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const iniciar = useCallback((modo, e) => {
    if (e.button != null && e.button !== 0) return;
    if (e.target.closest && e.target.closest('button, input, select, label')) return;
    const cont = contenedorRef.current, panel = panelRef.current;
    if (!cont || !panel) return;
    e.preventDefault();
    const rc = cont.getBoundingClientRect(), rp = panel.getBoundingClientRect();
    const ini = { left: rp.left - rc.left, top: rp.top - rc.top, width: rp.width, height: rp.height };
    const x0 = e.clientX, y0 = e.clientY;
    setGeo(ini);
    const prevSel = document.body.style.userSelect;
    document.body.style.userSelect = 'none';
    const mover = (ev) => {
      const dx = ev.clientX - x0, dy = ev.clientY - y0;
      let { left, top, width, height } = ini;
      if (modo === 'mover') {
        left = lim(ini.left + dx, 0, Math.max(0, rc.width - width));
        top = lim(ini.top + dy, 0, Math.max(0, rc.height - height));
      } else {
        if (modo.includes('e')) width = lim(ini.width + dx, MIN_W, Math.max(MIN_W, rc.width - ini.left));
        if (modo.includes('s')) height = lim(ini.height + dy, MIN_H, Math.max(MIN_H, rc.height - ini.top));
        if (modo.includes('w')) {
          const nl = lim(ini.left + dx, 0, Math.max(0, ini.left + ini.width - MIN_W));
          width = ini.width + (ini.left - nl); left = nl;
        }
        if (modo.includes('n')) {
          const nt = lim(ini.top + dy, 0, Math.max(0, ini.top + ini.height - MIN_H));
          height = ini.height + (ini.top - nt); top = nt;
        }
      }
      setGeo({ left, top, width, height });
    };
    const fin = () => {
      window.removeEventListener('pointermove', mover);
      window.removeEventListener('pointerup', fin);
      window.removeEventListener('pointercancel', fin);
      document.body.style.userSelect = prevSel;
    };
    window.addEventListener('pointermove', mover);
    window.addEventListener('pointerup', fin);
    window.addEventListener('pointercancel', fin);
  }, [contenedorRef, setGeo]);

  const estilo = exp ? undefined : (geo ? {
    left: geo.left, top: geo.top, width: geo.width, height: geo.height,
    right: 'auto', bottom: 'auto', maxHeight: 'none',
  } : undefined);

  return (
    <div
      ref={panelRef}
      className={`gp-vent ${className}${exp ? ' gp-vent-exp' : ''}`}
      role="dialog" aria-label={titulo} style={estilo}
    >
      {!exp && ASAS.map((d) => (
        <div key={d} className={`gp-rs gp-rs-${d}`} onPointerDown={(e) => iniciar(d, e)} />
      ))}
      <div
        className="gp-vent-h"
        onPointerDown={(e) => { if (!exp) iniciar('mover', e); }}
        onDoubleClick={(e) => { if (!e.target.closest('button')) setExp((v) => !v); }}
        title={exp ? '' : 'Arrastra para mover · doble clic para expandir'}
      >
        <span className="gp-vent-t">{titulo}</span>
        {extraEncabezado && <div className="gp-vent-extra">{extraEncabezado}</div>}
        <button className="gp-vent-b" title={exp ? 'Restaurar tamaño' : 'Expandir'}
          aria-label={exp ? 'Restaurar tamaño' : 'Expandir'} onClick={() => setExp((v) => !v)}>
          {exp ? '❐' : '▢'}
        </button>
        <button className="gp-vent-b" title="Cerrar" aria-label="Cerrar" onClick={onCerrar}>✕</button>
      </div>
      <div className="gp-vent-cuerpo">{children}</div>
    </div>
  );
}
