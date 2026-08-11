// controlesElectoral.jsx
// Controles compartidos por los paneles del módulo electoral:
//  - BuscadorSeccion: input con dropdown de sugerencias (autocompletar por número)
//  - ToggleRango: barrita deslizante que filtra secciones por un valor mínimo
//  - MapCtl: contenedor colapsable de leyenda/filtro (la cabecera y el botón ▲)

import { useState, useRef, useEffect } from 'react';

/* Buscador con autocompletado.
   secciones: array de objetos con .seccion (número).
   colorFn(sec)/metaFn(sec): color del punto y texto meta de cada sugerencia.
   onPick(num|null): aplica el resaltado (o lo limpia). */
export function BuscadorSeccion({ secciones, colorFn, metaFn, onPick, placeholder = 'Nº sección' }) {
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [hl, setHl] = useState(-1);
  const boxRef = useRef(null);

  const items = q.trim()
    ? secciones.filter(s => String(s.seccion).indexOf(q.trim()) === 0)
        .sort((a, b) => a.seccion - b.seccion).slice(0, 8)
    : [];

  function pick(s) { setQ(String(s.seccion)); onPick(Number(s.seccion)); setOpen(false); setHl(-1); }
  function clear() { setQ(''); onPick(null); setOpen(false); setHl(-1); }

  function onInput(v) {
    setQ(v);
    const n = parseInt(v, 10);
    onPick(isNaN(n) ? null : n);
    setOpen(!!v.trim());
    setHl(-1);
  }
  function onKey(e) {
    if (!open || !items.length) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setHl(h => Math.min(h + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHl(h => Math.max(h - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); pick(items[hl < 0 ? 0 : hl]); }
    else if (e.key === 'Escape') { setOpen(false); }
  }

  return (
    <div className="secfilter-wrap" ref={boxRef}>
      <div className="secfilter">
        <input
          value={q} placeholder={placeholder} inputMode="numeric" autoComplete="off"
          onChange={e => onInput(e.target.value)}
          onFocus={() => q.trim() && setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 180)}
          onKeyDown={onKey}
        />
        <button onClick={clear} title="Limpiar">×</button>
      </div>
      <div className={'acbox' + (open ? ' on' : '')}>
        {open && (items.length ? items.map((s, i) => (
          <div key={s.seccion} className={'acitem' + (i === hl ? ' hl' : '')}
               onMouseDown={() => pick(s)}>
            <span className="acdot" style={{ background: colorFn ? colorFn(s) : 'var(--guinda)' }} />
            Sección {s.seccion}
            <span className="acmeta">{metaFn ? metaFn(s) : ''}</span>
          </div>
        )) : <div className="acempty">Sin coincidencias</div>)}
      </div>
    </div>
  );
}

/* Toggle deslizante: filtra por un valor mínimo continuo.
   min/max/value/fmt controlan el rango; on/setOn el encendido; onChange(v) el valor. */
export function ToggleRango({ label, min, max, value, on, setOn, onChange, fmt = v => v, note }) {
  return (
    <>
      <div className="gslider-hd"><h4>Filtrar por rango</h4>
        <button className={'gs-mode' + (on ? ' on' : '')} onClick={() => setOn(!on)}>{on ? 'activo' : 'activar'}</button>
      </div>
      {on && (
        <div className="gslider">
          <div className="gslider-lbl"><span className="gs-t">{label}</span><span className="gs-v">{fmt(value)}</span></div>
          <input type="range" min={min} max={max} value={value} step="1"
                 onChange={e => onChange(parseInt(e.target.value, 10))} />
          <div className="gslider-note">{note}</div>
        </div>
      )}
    </>
  );
}

/* Contenedor colapsable para leyenda / buscador dentro del mapa. */
export function MapCtl({ title, children, startOpen = true }) {
  const [open, setOpen] = useState(startOpen);
  return (
    <div className={'mapctl' + (open ? '' : ' collapsed')}>
      <div className="mapctl-head">
        <span className="mapctl-title">{title}</span>
        <button className="mapctl-toggle" onClick={() => setOpen(o => !o)}>▲</button>
      </div>
      <div className="mapctl-body">{children}</div>
    </div>
  );
}

/* Hook simple para leer el tema actual (día/noche) y re-renderizar al cambiar. */
export function useTema() {
  const [tema, setTema] = useState(document.documentElement.dataset.tema || 'dia');
  useEffect(() => {
    const obs = new MutationObserver(() => setTema(document.documentElement.dataset.tema || 'dia'));
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['data-tema'] });
    return () => obs.disconnect();
  }, []);
  return tema;
}
