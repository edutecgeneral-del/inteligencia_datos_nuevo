// GraficaBrigadistas — barras apiladas horizontales, una por capturista, ordenadas por total
// desc. Cada segmento es una categoría (tipo de actividad / estatus) con su color. Muestra el
// total por persona y, en el tooltip de cada segmento, su cantidad y porcentaje.
// La alimenta el cruce { persona: { categoria: nº } } que emite el mapa (respeta filtros).
// Lista ~10 visibles con scroll vertical; el alto no crece.

const nf = (v) => Number(v || 0).toLocaleString('es-MX');

export default function GraficaBrigadistas({ titulo, unidad = 'registros', cruce = {}, categoria, agente = 'capturista',
  expandible = false, expandido = false, onExpandir, onVolver, fecha, onFecha, fechas = [] }) {
  if (!categoria) return null;

  // Total por persona y orden desc.
  const filas = Object.entries(cruce).map(([persona, cats]) => {
    const total = categoria.valores.reduce((a, v) => a + (cats[v] || 0), 0);
    return { persona, cats, total };
  }).filter((f) => f.total > 0).sort((a, b) => b.total - a.total);

  const granTotal = filas.reduce((a, f) => a + f.total, 0);
  const maxTotal = filas.length ? filas[0].total : 0; // la barra más larga = 100% del ancho

  if (!filas.length) return <div className="gb-vacio">Sin datos para mostrar.</div>;

  // Vista COMPACTA con botón para expandir (solo si expandible y no expandido).
  if (expandible && !expandido) {
    return (
      <div className="gb">
        {titulo && <div className="gb-h">{titulo}</div>}
        <div className="gb-total">
          {filas.length} {agente}{filas.length !== 1 ? 's' : ''} · <b>{nf(granTotal)}</b> {unidad}
        </div>
        <button className="bd-verdetalle" onClick={onExpandir}>Ver detalle por capturista →</button>
      </div>
    );
  }

  return (
    <div className="gb">
      {expandido && <button className="bd-volver" onClick={onVolver}>‹ Volver</button>}
      {titulo && <div className="gb-h">{titulo}</div>}
      {expandido && <div className="gb-h">Detalle por capturista</div>}
      {/* Calendario dentro de la vista expandida (Fase B) */}
      {expandido && onFecha && (
        <>
          <div className="bd-cal">
            <label>Día</label>
            <input type="date" value={fecha || ''}
              min={fechas[0] || undefined} max={fechas[fechas.length - 1] || undefined}
              onChange={(e) => onFecha(e.target.value || null)} />
            {fecha && <button className="bd-cal-x" onClick={() => onFecha(null)} title="Ver histórico">✕</button>}
          </div>
          {!fecha && <div className="bd-cal-nota">Histórico (toda la campaña)</div>}
        </>
      )}
      <div className="gb-total">
        {filas.length} {agente}{filas.length !== 1 ? 's' : ''} · <b>{nf(granTotal)}</b> {unidad}
      </div>

      {/* Leyenda de categorías */}
      <div className="gb-leyenda">
        {categoria.valores.map((v) => (
          <span key={v} className="gb-leg-item">
            <span className="gb-leg-sw" style={{ background: categoria.color ? categoria.color(v) : '#888' }} />
            {categoria.etiqueta ? categoria.etiqueta(v) : v}
          </span>
        ))}
      </div>

      {/* Lista con scroll: ~10 visibles (sin límite si expandido) */}
      <div className={"gb-lista" + (expandido ? " expandido" : "")}>
        {filas.map(({ persona, cats, total }) => (
          <div className="gb-fila" key={persona}>
            <div className="gb-top">
              <span className="gb-persona" title={persona}>{persona}</span>
              <b className="gb-n">{nf(total)}</b>
            </div>
            <div className="gb-bar" style={{ width: `${maxTotal ? (100 * total) / maxTotal : 0}%` }}>
              {categoria.valores.map((v) => {
                const n = cats[v] || 0;
                if (!n) return null;
                const pct = total ? Math.round((100 * n) / total) : 0;
                const col = categoria.color ? categoria.color(v) : '#888';
                const et = categoria.etiqueta ? categoria.etiqueta(v) : v;
                return (
                  <div key={v} className="gb-seg" style={{ width: `${(100 * n) / total}%`, background: col }}
                    title={`${et}: ${nf(n)} (${pct}%)`} />
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
