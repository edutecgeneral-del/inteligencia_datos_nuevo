// Shell del Geoportal de Territorio.
// Panel de capas (izq) colapsable: dentro van los FILTROS (sección / UT-colonia) —también
// colapsables— y los grupos de capas con sus controles y leyenda-filtro. El visualizador
// ocupa el centro. El panel derecho de métricas (Promoción/Movilización) llega en F4–F5.
import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import GeoportalMapa from './GeoportalMapa.jsx';
import PanelPromocion from './PanelPromocion.jsx';
import PanelMovilizacion from './PanelMovilizacion.jsx';
import { CAPAS, GRUPOS, capasDeGrupo } from './registroCapas.js';
import './PanelGeoportal.css';

const API = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/geoportal';

export default function PanelGeoportal({ municipioId, ambitoId, usuario }) {
  const ambito = ambitoId ?? municipioId ?? null;

  // Estado por capa: activa / relleno / opacidad / cats (categorías o bandas visibles).
  const [estadoCapas, setEstadoCapas] = useState(() =>
    Object.fromEntries(CAPAS.map((c) => [c.id, {
      activa: c.fija ? true : !!c.activaPorDefecto, relleno: true, opacidad: 0.9,
      cats: c.categoria ? Object.fromEntries(c.categoria.valores.map((v) => [v, true])) : undefined,
    }]))
  );
  // Dos órdenes independientes:
  //  - `orden`  = orden de la LISTA del panel; sólo cambia al ARRASTRAR.
  //  - `ordenZ` = superposición en el MAPA (z-order); cambia al SELECCIONAR (la última
  //               encendida al frente) y también al arrastrar (se resincroniza con el panel).
  const [orden, setOrden] = useState(() => CAPAS.map((c) => c.id));
  const [ordenZ, setOrdenZ] = useState(() => CAPAS.map((c) => c.id));

  const [panelAbierto, setPanelAbierto] = useState(true);
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(true);
  // Cada grupo de capas (base/electoral/promoción/movilización) colapsable, todos abiertos al inicio.
  const [gruposAbiertos, setGruposAbiertos] = useState(() =>
    Object.fromEntries(GRUPOS.map((g) => [g.id, true])));
  // Qué módulo muestra el panel derecho (el último de promoción/movilización que se expandió).
  const [moduloLateral, setModuloLateral] = useState('promocion');
  const toggleGrupo = useCallback((id) => setGruposAbiertos((p) => {
    const nuevo = { ...p, [id]: !p[id] };
    if ((id === 'promocion' || id === 'movilizacion') && nuevo[id]) setModuloLateral(id);
    return nuevo;
  }), []);

  // Filtros MÚLTIPLES: arrays de secciones / colonias seleccionadas.
  const [filtroSeccion, setFiltroSeccion] = useState([]);
  const [filtroUt, setFiltroUt] = useState([]);
  const [opciones, setOpciones] = useState({ secciones: [], uts: [] });
  const [metas, setMetas] = useState({});           // endpoint -> meta (rango precalculado)
  const [seleccion, setSeleccion] = useState(null);

  const arrastrando = useRef(null);

  // Opciones de los filtros (números de sección y nombres de UT del ámbito).
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const qs = ambito != null ? `?ambito=${ambito}` : '';
        const [s, u] = await Promise.all([
          fetch(`${API}/seccion-base${qs}`, { credentials: 'include' }).then((r) => r.json()),
          fetch(`${API}/ut-base${qs}`, { credentials: 'include' }).then((r) => r.json()),
        ]);
        if (!vivo) return;
        const secciones = (s.features || []).map((f) => String(f.properties.seccion))
          .sort((a, b) => Number(a) - Number(b));
        const uts = [...new Set((u.features || []).map((f) => f.properties.nombre))]
          .filter(Boolean).sort();
        setOpciones({ secciones, uts });
        // Guardar el meta (rango + bandas precalculadas) desde ya: cuando el usuario
        // encienda una capa de bandas, la leyenda aparece al instante (sin "Calculando…").
        setMetas((prev) => ({
          ...prev,
          '/api/geoportal/seccion-base': s.meta || prev['/api/geoportal/seccion-base'] || null,
          '/api/geoportal/ut-base': u.meta || prev['/api/geoportal/ut-base'] || null,
        }));
      } catch { /* el mapa muestra su propio estado vacío */ }
    })();
    return () => { vivo = false; };
  }, [ambito]);

  const setCapa = useCallback((id, cambios) => {
    setEstadoCapas((prev) => ({ ...prev, [id]: { ...prev[id], ...cambios } }));
  }, []);

  // Encender/apagar una capa. Al ENCENDER, la capa se coloca ENCIMA de las ya activas en el
  // MAPA (frente del z-order); el nombre en el panel NO se mueve (sólo el arrastre lo mueve).
  const toggleActiva = useCallback((id, activa) => {
    setEstadoCapas((prev) => ({ ...prev, [id]: { ...prev[id], activa } }));
    if (activa) setOrdenZ((prev) => [...prev.filter((x) => x !== id), id]);
    // Si se APAGA la capa de donde vino la selección, su detalle desaparece del panel.
    else setSeleccion((sel) => (sel && sel.capaId === id ? null : sel));
  }, []);

  // Encender/apagar una categoría o banda de una capa (leyenda = filtro).
  const setCat = useCallback((id, valor, visible) => {
    setEstadoCapas((prev) => ({
      ...prev, [id]: { ...prev[id], cats: { ...(prev[id].cats || {}), [valor]: visible } },
    }));
  }, []);

  const reordenar = useCallback((desde, hacia) => {
    if (!desde || desde === hacia) return;
    // Mueve 'desde' respecto a 'hacia' respetando la dirección; el mismo orden resultante se
    // aplica a la lista del panel y al z-order del mapa (arrastrar controla ambos).
    const mover = (prev) => {
      const iDesde = prev.indexOf(desde);
      const iHacia = prev.indexOf(hacia);
      if (iDesde < 0 || iHacia < 0) return prev;
      const cp = prev.filter((x) => x !== desde);
      let ins = cp.indexOf(hacia);
      if (iDesde < iHacia) ins += 1;
      cp.splice(ins, 0, desde);
      return cp;
    };
    setOrden(mover);
    setOrdenZ(mover);
  }, []);

  const alSeleccionar = useCallback((capaId, props) => setSeleccion({ capaId, props }), []);
  const recibirMeta = useCallback((endpoint, meta) => {
    setMetas((prev) => (prev[endpoint] ? prev : { ...prev, [endpoint]: meta }));
  }, []);

  return (
    <div className="gp-root">
      <div className="gp-cuerpo">
        {/* Panel de capas (izq): filtros + capas */}
        <aside className={`gp-capas ${panelAbierto ? '' : 'gp-capas-col'}`}>
          <button className="gp-capas-tog" onClick={() => setPanelAbierto((v) => !v)}>
            {panelAbierto ? '‹ Capas' : '›'}
          </button>
          {panelAbierto && (
            <div className="gp-capas-cont">
              {GRUPOS.map((g) => {
                const capas = capasDeGrupo(g.id)
                  .slice()
                  .sort((a, b) => orden.indexOf(b.id) - orden.indexOf(a.id));
                const abierto = gruposAbiertos[g.id];
                if (!capas.length) {
                  return (
                    <section key={g.id} className="gp-grupo gp-grupo-vacio">
                      <h4 className="gp-grupo-h" onClick={() => toggleGrupo(g.id)}>
                        {g.titulo} {abierto ? '▾' : '▸'}
                      </h4>
                      {abierto && <p className="gp-proximo">En construcción</p>}
                    </section>
                  );
                }
                return (
                  <section key={g.id} className="gp-grupo">
                    <h4 className="gp-grupo-h" onClick={() => toggleGrupo(g.id)}>
                      {g.titulo} {abierto ? '▾' : '▸'}
                    </h4>
                    {abierto && capas.map((c) => {
                      const est = estadoCapas[c.id];
                      const activa = c.fija ? true : est.activa;
                      return (
                        <div
                          key={c.id}
                          className="gp-capa"
                          onDragOver={(e) => e.preventDefault()}
                          onDrop={() => { reordenar(arrastrando.current, c.id); arrastrando.current = null; }}
                        >
                          <label className="gp-capa-fila">
                            <span
                              className="gp-capa-drag"
                              title="Arrastra para reordenar"
                              draggable
                              onDragStart={(e) => { arrastrando.current = c.id; e.dataTransfer.effectAllowed = 'move'; }}
                              onDragEnd={() => { arrastrando.current = null; }}
                            >⠿</span>
                            {c.fija ? (
                              <span className="gp-capa-fija" title="Capa base: siempre visible">◉</span>
                            ) : (
                              <input
                                type="checkbox"
                                checked={est.activa}
                                onChange={(e) => toggleActiva(c.id, e.target.checked)}
                              />
                            )}
                            <span className="gp-capa-nombre">{c.nombre}</span>
                          </label>

                          {activa && c.controles && (
                            <div className="gp-capa-ctrl">
                              {c.controles.relleno && (
                                <label className="gp-ctrl-rel">
                                  <input
                                    type="checkbox"
                                    checked={est.relleno}
                                    onChange={(e) => setCapa(c.id, { relleno: e.target.checked })}
                                  />
                                  Relleno
                                </label>
                              )}
                              {c.controles.transparencia && (
                                <label className="gp-ctrl-op">
                                  Opacidad
                                  <input
                                    type="range" min="0.1" max="1" step="0.1"
                                    value={est.opacidad}
                                    onChange={(e) => setCapa(c.id, { opacidad: Number(e.target.value) })}
                                  />
                                </label>
                              )}
                            </div>
                          )}

                          {/* Leyenda + filtro por CATEGORÍA (tipo de votante, relato). */}
                          {activa && c.categoria && (
                            <div className="gp-cat-lista">
                              {c.categoria.valores.map((v) => (
                                <label key={v} className="gp-cat-item">
                                  <input
                                    type="checkbox"
                                    checked={est.cats?.[v] !== false}
                                    onChange={(e) => setCat(c.id, v, e.target.checked)}
                                  />
                                  <span className="gp-cat-sw" style={{ background: c.categoria.color(v) }} />
                                  {c.categoria.etiqueta(v)}
                                </label>
                              ))}
                            </div>
                          )}

                          {/* Leyenda de GRADIENTE (capas continuas, p. ej. participación):
                              variable continua, sin filtro por categorías. Su único control
                              es el toggle de encendido de la capa; la barra muestra el rango
                              real mínimo→máximo (precalculado en el meta). */}
                          {activa && c.leyendaGradiente && (() => {
                            const meta = metas[c.endpoint];
                            const fmt = (x) => (x == null ? '' : ` (${x > 0 ? '+' : ''}${Number(x).toFixed(1)} pts)`);
                            const mn = meta?.[c.leyendaGradiente.metaMin];
                            const mx = meta?.[c.leyendaGradiente.metaMax];
                            const tieneRango = mn != null && mx != null && Number(mx) > Number(mn);
                            const min = Number(mn), max = Number(mx);
                            const paso = tieneRango ? (max - min) / 100 : 1;
                            const rango = est.rango || { lo: min, hi: max };
                            const pctLo = tieneRango ? ((rango.lo - min) / (max - min)) * 100 : 0;
                            const pctHi = tieneRango ? ((rango.hi - min) / (max - min)) * 100 : 100;
                            const filtrado = est.rango && (rango.lo > min || rango.hi < max);
                            return (
                              <div className="gp-cat-lista">
                                {/* Toggle único (variable continua): muestra/oculta el coloreado. */}
                                <label className="gp-cat-item">
                                  <input
                                    type="checkbox"
                                    checked={est.cats?.continuo !== false}
                                    onChange={(e) => setCat(c.id, 'continuo', e.target.checked)}
                                  />
                                  <span className="gp-cat-sw"
                                    style={{ background: `linear-gradient(90deg, ${c.leyendaGradiente.colores.join(', ')})` }} />
                                  {c.nombre}
                                </label>
                                <div className="gp-grad">
                                  <div className="gp-grad-barra"
                                    style={{ background: `linear-gradient(90deg, ${c.leyendaGradiente.colores.join(', ')})` }} />
                                  {/* Slider de RANGO (dos manijas): filtra los polígonos por valor. */}
                                  {tieneRango && (
                                    <div className="gp-rango">
                                      <div className="gp-rango-activo"
                                        style={{ left: `${pctLo}%`, right: `${100 - pctHi}%` }} />
                                      <input type="range" className="gp-rango-in" min={min} max={max} step={paso}
                                        value={rango.lo}
                                        onChange={(e) => {
                                          const lo = Math.min(Number(e.target.value), rango.hi);
                                          setCapa(c.id, { rango: { lo, hi: rango.hi } });
                                        }} />
                                      <input type="range" className="gp-rango-in" min={min} max={max} step={paso}
                                        value={rango.hi}
                                        onChange={(e) => {
                                          const hi = Math.max(Number(e.target.value), rango.lo);
                                          setCapa(c.id, { rango: { lo: rango.lo, hi } });
                                        }} />
                                    </div>
                                  )}
                                  <div className="gp-grad-lbls">
                                    <span>{c.leyendaGradiente.etiquetaMin}{fmt(mn)}</span>
                                    <span>{c.leyendaGradiente.etiquetaMax}{fmt(mx)}</span>
                                  </div>
                                  {filtrado && (
                                    <div className="gp-rango-val">
                                      Mostrando {rango.lo.toFixed(1)} – {rango.hi.toFixed(1)}
                                      <button className="gp-rango-reset" onClick={() => setCapa(c.id, { rango: null })}>
                                        limpiar
                                      </button>
                                    </div>
                                  )}
                                </div>
                              </div>
                            );
                          })()}
                        </div>
                      );
                    })}
                  </section>
                );
              })}

              {/* Filtros al final del panel, colapsables igual que los grupos. */}
              <section className="gp-grupo gp-filtros-b">
                <h4 className="gp-grupo-h" onClick={() => setFiltrosAbiertos((v) => !v)}>
                  Filtros {filtrosAbiertos ? '▾' : '▸'}
                </h4>
                {filtrosAbiertos && (
                  <div className="gp-filtros-campos">
                    <MultiTypeahead
                      etiqueta="Sección"
                      placeholder="Agrega secciones…"
                      opciones={opciones.secciones}
                      seleccion={filtroSeccion}
                      onCambiar={setFiltroSeccion}
                    />
                    <MultiTypeahead
                      etiqueta="UT-colonia"
                      placeholder="Agrega colonias…"
                      opciones={opciones.uts}
                      seleccion={filtroUt}
                      onCambiar={setFiltroUt}
                    />
                  </div>
                )}
              </section>
            </div>
          )}
        </aside>

        {/* Visualizador */}
        <div className="gp-visor">
          <GeoportalMapa
            ambito={ambito}
            estadoCapas={estadoCapas}
            orden={ordenZ}
            filtroSeccion={filtroSeccion}
            filtroUt={filtroUt}
            onTooltip={alSeleccionar}
            onMeta={recibirMeta}
          />
        </div>

        {/* Panel derecho: muestra el módulo activo (promoción o movilización) según el grupo expandido */}
        {(() => {
          const modActivo =
            (moduloLateral === 'movilizacion' && gruposAbiertos.movilizacion) ? 'movilizacion'
            : (moduloLateral === 'promocion' && gruposAbiertos.promocion) ? 'promocion'
            : gruposAbiertos.movilizacion ? 'movilizacion'
            : gruposAbiertos.promocion ? 'promocion' : null;
          if (modActivo === 'movilizacion')
            return <PanelMovilizacion ambito={ambito} seleccion={seleccion} abierto={true} />;
          if (modActivo === 'promocion')
            return <PanelPromocion ambito={ambito} seleccion={seleccion} abierto={true} />;
          return null;
        })()}
      </div>
    </div>
  );
}

// MultiTypeahead: agrega VARIAS opciones (chips); el input busca y añade
function MultiTypeahead({ etiqueta, placeholder, opciones, seleccion, onCambiar }) {
  const [texto, setTexto] = useState('');
  const [abierto, setAbierto] = useState(false);
  const coincidencias = useMemo(() => {
    const q = texto.trim().toLowerCase();
    const disponibles = opciones.filter((o) => !seleccion.includes(o));
    if (!q) return disponibles.slice(0, 12);
    return disponibles.filter((o) => o.toLowerCase().includes(q)).slice(0, 12);
  }, [texto, opciones, seleccion]);

  const agregar = (o) => { onCambiar([...seleccion, o]); setTexto(''); };
  const quitar = (o) => onCambiar(seleccion.filter((x) => x !== o));

  return (
    <div className="gp-ta">
      <label className="gp-ta-lbl">{etiqueta}</label>
      <div className="gp-ta-box">
        <div className="gp-ta-control">
          {seleccion.map((o) => (
            <span key={o} className="gp-chip">
              {o}
              <button className="gp-chip-x" title="Quitar" onMouseDown={(e) => { e.preventDefault(); quitar(o); }}>×</button>
            </span>
          ))}
          <input
            className="gp-ta-input"
            placeholder={seleccion.length ? '' : placeholder}
            value={texto}
            onChange={(e) => { setTexto(e.target.value); setAbierto(true); }}
            onFocus={() => setAbierto(true)}
            onBlur={() => setTimeout(() => setAbierto(false), 150)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && coincidencias.length) { e.preventDefault(); agregar(coincidencias[0]); }
              if (e.key === 'Backspace' && !texto && seleccion.length) quitar(seleccion[seleccion.length - 1]);
            }}
          />
          {seleccion.length > 0 && (
            <button className="gp-ta-clear" title="Limpiar todo"
              onMouseDown={(e) => { e.preventDefault(); onCambiar([]); }}>Limpiar</button>
          )}
        </div>
        {abierto && coincidencias.length > 0 && (
          <ul className="gp-ta-lista">
            {coincidencias.map((o) => (
              <li key={o} onMouseDown={(e) => { e.preventDefault(); agregar(o); }}>{o}</li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
