// Shell del Geoportal de Territorio.
// Panel de capas (izq) colapsable: dentro van los FILTROS (sección / UT-colonia) —también
// colapsables— y los grupos de capas con sus controles y leyenda-filtro. El visualizador
// ocupa el centro. El panel derecho de métricas (Promoción/Movilización) llega en F4–F5.
import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import GeoportalMapa from './GeoportalMapa.jsx';
import PanelPromocion from './PanelPromocion.jsx';
import PanelMovilizacion from './PanelMovilizacion.jsx';
import PanelBrigadeo from './PanelBrigadeo.jsx';
import CarruselFotos from './CarruselFotos.jsx';
import GraficaPastel from './GraficaPastel.jsx';
import GraficaCategorias from './GraficaCategorias.jsx';
import GraficaBrigadistas from './GraficaBrigadistas.jsx';
import GraficaExtremos from './GraficaExtremos.jsx';
import TablaAtributos from './TablaAtributos.jsx';
import { CAPAS, GRUPOS, capasDeGrupo } from './registroCapas.js';
import './PanelGeoportal.css';

const API = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/geoportal';

// Catálogo de escalas de filtro: etiqueta + placeholder. El orden define cómo se apilan.
const ESCALAS_FILTRO = {
  distrito_federal: { etiqueta: 'Distrito federal', ph: 'Agrega distritos…' },
  distrito_local:   { etiqueta: 'Distrito local',   ph: 'Agrega distritos…' },
  zona_territorial: { etiqueta: 'Zona territorial', ph: 'Agrega zonas…' },
  ut_colonia:       { etiqueta: 'UT-colonia',       ph: 'Agrega colonias…' },
  seccion:          { etiqueta: 'Sección',          ph: 'Agrega secciones…' },
  casilla:          { etiqueta: 'Casilla',          ph: 'Agrega casillas…' },
};
const ORDEN_ESCALAS = ['distrito_federal', 'distrito_local', 'zona_territorial', 'ut_colonia', 'seccion', 'casilla'];
// Escalas que NO son filtro interno (son el propio ámbito o más grandes).
const ESCALAS_EXCLUIDAS = ['municipio', 'entidad', 'pais', 'nacional'];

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
    Object.fromEntries(GRUPOS.map((g) => [g.id, false])));
  // Qué módulo muestra el panel derecho (el último de promoción/movilización que se expandió).
  const [moduloLateral, setModuloLateral] = useState('promocion');
  // Punto 2: selector Actividades/Brigadas dentro del grupo de promoción del voto.
  const [vistaPromocion, setVistaPromocion] = useState('actividades'); // 'actividades' | 'brigadas'

  // Sincroniza el selector con la capa activa del grupo promoción: si se enciende
  // la capa de brigadas, el selector pasa a "Brigadas"; si se enciende una de
  // actividades/conocimiento, pasa a "Actividades".
  useEffect(() => {
    const brigActiva = estadoCapas['brigadeo_puntos']?.activa;
    const actActiva = ['promocion_puntos', 'promocion_cobertura', 'conocimiento_seccion', 'conocimiento_ut']
      .some((id) => estadoCapas[id]?.activa);
    if (brigActiva && !actActiva) setVistaPromocion('brigadas');
    else if (actActiva && !brigActiva) setVistaPromocion('actividades');
  }, [estadoCapas]);
  const toggleGrupo = useCallback((id) => setGruposAbiertos((p) => {
    const nuevo = { ...p, [id]: !p[id] };
    if ((id === 'promocion' || id === 'movilizacion') && nuevo[id]) setModuloLateral(id);
    return nuevo;
  }), []);

  // Filtros MÚLTIPLES: arrays de secciones / colonias seleccionadas.
  // Filtros MULTIESCALA: { escala: [valores] }. Opciones vienen de /filtro-opciones del ámbito.
  const [filtros, setFiltros] = useState({});
  const [opcionesFiltro, setOpcionesFiltro] = useState({ escalas: [] });
  const [metas, setMetas] = useState({});           // endpoint -> meta (rango precalculado)
  const [seleccion, setSeleccion] = useState(null);
  // Conteos por categoría que emite el mapa (ya filtrados) → alimentan las gráficas.
  const [conteos, setConteos] = useState({});
  const [cruces, setCruces] = useState({});           // { capaId: { capturista: { cat: nº } } }
  const [vistaPanel, setVistaPanel] = useState('resumen'); // 'resumen' | 'desglose'
  const [graficaExpandida, setGraficaExpandida] = useState(false); // gráfica por promotor a panel completo
  const [graficaSel, setGraficaSel] = useState(null); // capa elegida cuando hay varias con gráfica
  const [derechaColapsada, setDerechaColapsada] = useState(false); // colapsar el panel derecho
  const recibirConteos = useCallback((c) => setConteos(c), []);
  const recibirCruces = useCallback((c) => setCruces(c), []);
  const [resumenes, setResumenes] = useState({}); // { capaId: [ {__id,__nombre,...} ] }
  const recibirResumen = useCallback((r) => setResumenes(r), []);
  const [filasTabla, setFilasTabla] = useState({}); // { capaId: [propsCompletas] }
  const recibirFilas = useCallback((f) => setFilasTabla(f), []);
  const [tablaAbierta, setTablaAbierta] = useState(false);
  const [fechaBrigadeo, setFechaBrigadeo] = useState(null); // filtro de calendario del brigadeo
  const [fechaPromocion, setFechaPromocion] = useState(null); // filtro de calendario de actividades
  const [fechasPromocion, setFechasPromocion] = useState([]);  // fechas disponibles de actividades

  // Cargar fechas de actividades (para el calendario de la vista expandida).
  useEffect(() => {
    fetch(`${API}/promocion-fechas?ambito=${ambito}`, { credentials: 'include' })
      .then((r) => r.json()).then((d) => d.ok && setFechasPromocion(d.fechas || [])).catch(() => {});
  }, [ambito]);
  const [fotosAbiertas, setFotosAbiertas] = useState(null); // { fotos, titulo } o null

  const arrastrando = useRef(null);

  // Opciones de los filtros MULTIESCALA del ámbito (desde /filtro-opciones) + metas de bandas.
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const qs = ambito != null ? `?ambito=${ambito}` : '';
        const [s, u, fo] = await Promise.all([
          fetch(`${API}/seccion-base${qs}`, { credentials: 'include' }).then((r) => r.json()),
          fetch(`${API}/ut-base${qs}`, { credentials: 'include' }).then((r) => r.json()),
          fetch(`${API}/filtro-opciones${qs}`, { credentials: 'include' }).then((r) => r.json()),
        ]);
        if (!vivo) return;
        setOpcionesFiltro(fo && fo.escalas ? fo : { escalas: [] });
        setFiltros({}); // al cambiar de ámbito, se limpian los filtros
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
            <>
            <div className="gp-capas-scroll">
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
            </div>

              {/* Filtros: bloque FIJO al pie del panel (no scrollea con las capas). */}
              <section className="gp-grupo gp-filtros-b gp-filtros-fijos">
                <h4 className="gp-grupo-h" onClick={() => setFiltrosAbiertos((v) => !v)}>
                  Filtros {filtrosAbiertos ? '▾' : '▸'}
                </h4>
                {filtrosAbiertos && (
                  <div className="gp-filtros-campos">
                    {ORDEN_ESCALAS
                      .filter((e) => (opcionesFiltro.escalas || []).includes(e) && !ESCALAS_EXCLUIDAS.includes(e))
                      .map((e) => (
                        <MultiTypeahead
                          key={e}
                          etiqueta={ESCALAS_FILTRO[e].etiqueta}
                          placeholder={ESCALAS_FILTRO[e].ph}
                          opciones={(opcionesFiltro[e] || []).map(String)}
                          seleccion={filtros[e] || []}
                          onCambiar={(sel) => setFiltros((p) => ({ ...p, [e]: sel }))}
                        />
                      ))}
                    {ORDEN_ESCALAS.filter((e) => (opcionesFiltro.escalas || []).includes(e) && !ESCALAS_EXCLUIDAS.includes(e)).length === 0 && (
                      <div className="gp-leyenda-vacia">Sin filtros disponibles para este ámbito.</div>
                    )}
                  </div>
                )}
              </section>
            </>
          )}
        </aside>

        {/* Visualizador */}
        <div className="gp-visor">
          <GeoportalMapa
            ambito={ambito}
            estadoCapas={estadoCapas}
            orden={ordenZ}
            filtros={filtros}
            onTooltip={alSeleccionar}
            onMeta={recibirMeta}
            onConteos={recibirConteos}
            onCruces={recibirCruces}
            onResumen={recibirResumen}
            onFilas={recibirFilas}
            fechaBrigadeo={fechaBrigadeo}
            fechaPromocion={fechaPromocion}
          />
          {/* VENTANA FLOTANTE: tabla de atributos de la capa dominante */}
          {tablaAbierta && (() => {
            const capaDom = ordenZ
              .map((id) => CAPAS.find((c) => c.id === id))
              .find((c) => c && estadoCapas[c.id]?.activa && gruposAbiertos[c.grupo]);
            if (!capaDom) return null;
            return (
              <TablaAtributos
                capa={capaDom}
                filas={filasTabla[capaDom.id] || []}
                onCerrar={() => setTablaAbierta(false)}
              />
            );
          })()}
        </div>

        {/* Carrusel de fotos del punto de brigadeo seleccionado */}
        {fotosAbiertas && (
          <CarruselFotos
            fotos={fotosAbiertas.fotos}
            titulo={fotosAbiertas.titulo}
            onCerrar={() => setFotosAbiertas(null)}
          />
        )}

        {/* Panel derecho. Regla:
            - Sólo cuentan los grupos DESPLEGADOS.
            - Manda la capa ACTIVA que esté más arriba en el panel de capas: su grupo define
              el contenido (datos generales del módulo ARRIBA + gráfica de la capa ABAJO).
            - Si no hay capa activa pero un módulo (promoción/movilización) está desplegado,
              se muestra ese módulo (comportamiento previo). Colapsable. */}
        {(() => {
          const unidadDe = (c) => {
            if (!c) return 'elementos';
            if (c.geom === 'poligono') return 'secciones';
            if (c.id === 'movilizacion_puntos') return 'votantes';
            if (c.id === 'movilizacion_casillas' || c.id === 'casillas_base') return 'casillas';
            if (c.id === 'promocion_puntos') return 'actividades';
            return 'elementos';
          };

          // Capa activa dominante: la más arriba en el orden del panel, entre grupos desplegados.
          const capaDominante = orden
            .map((id) => CAPAS.find((c) => c.id === id))
            .find((c) => c && estadoCapas[c.id]?.activa && gruposAbiertos[c.grupo]);
          let grupoActivo = capaDominante?.grupo || null;
          // Sin capa activa: cae al módulo desplegado (promoción o movilización).
          if (!grupoActivo)
            grupoActivo = gruposAbiertos.promocion ? 'promocion'
              : gruposAbiertos.movilizacion ? 'movilizacion' : null;
          if (!grupoActivo) return null;

          // Capas CON gráfica del grupo activo (en orden del panel); la [0] es la más arriba.
          const capasGraficaGrupo = orden
            .map((id) => CAPAS.find((c) => c.id === id))
            .filter((c) => c && c.grupo === grupoActivo && c.categoria && estadoCapas[c.id]?.activa);
          const capaGraf = capasGraficaGrupo.find((c) => c.id === graficaSel) || capasGraficaGrupo[0] || null;

          return (
            <aside className={`pm-root ${derechaColapsada ? 'pm-col' : ''}`}>
              <button className="pm-tog" onClick={() => setDerechaColapsada((v) => !v)}
                title={derechaColapsada ? 'Expandir' : 'Colapsar'}>
                {derechaColapsada ? '‹' : '›'}
              </button>
              {!derechaColapsada && (
                <div className="pm-cont">
                  {/* Punto 2: selector Actividades/Brigadas en el grupo de promoción */}
                  {grupoActivo === 'promocion' && !graficaExpandida && (
                    <div className="pm-selvista">
                      <button className={'pm-selvista-b' + (vistaPromocion === 'actividades' ? ' on' : '')}
                        onClick={() => setVistaPromocion('actividades')}>Actividades</button>
                      <button className={'pm-selvista-b' + (vistaPromocion === 'brigadas' ? ' on' : '')}
                        onClick={() => setVistaPromocion('brigadas')}>Brigadas</button>
                    </div>
                  )}

                  {/* BRIGADAS: métricas de brigadeo (resumen, diálogo, contacto) */}
                  {grupoActivo === 'promocion' && vistaPromocion === 'brigadas' && (
                    <PanelBrigadeo ambito={ambito} fecha={fechaBrigadeo} onFecha={setFechaBrigadeo}
                      filtros={filtros}
                      capaActiva={estadoCapas['brigadeo_puntos']?.activa}
                      seleccion={seleccion?.capaId === 'brigadeo_puntos' ? seleccion.props : null}
                      onFotos={(fotos, titulo) => setFotosAbiertas({ fotos, titulo })} />
                  )}

                  {/* DATOS GENERALES del módulo — siempre ARRIBA */}
                  {grupoActivo === 'movilizacion' &&
                    <PanelMovilizacion ambito={ambito} seleccion={seleccion} abierto={true} embebido />}
                  {grupoActivo === 'promocion' && vistaPromocion === 'actividades' && !graficaExpandida && !capaDominante?.conocimiento &&
                    <PanelPromocion ambito={ambito} seleccion={seleccion} abierto={true} embebido
                      fecha={fechaPromocion} onFecha={setFechaPromocion} />}

                  {/* PASTEL de conocimiento del candidato (ámbito o unidad seleccionada) */}
                  {grupoActivo === 'promocion' && vistaPromocion === 'brigadas' ? null : capaDominante?.conocimiento && (() => {
                    const filas = filasTabla[capaDominante.id] || [];
                    const selMismaCapa = seleccion?.capaId === capaDominante.id ? seleccion.props : null;
                    let conoce, efectivos, alcance;
                    if (selMismaCapa) {
                      conoce = selMismaCapa.conocen || 0;
                      efectivos = selMismaCapa.efectivos || 0;
                      alcance = capaDominante.conocimiento.unidad === 'ut'
                        ? (selMismaCapa.nombre || 'Colonia')
                        : `Sección ${selMismaCapa.seccion}`;
                    } else {
                      conoce = filas.reduce((a, f) => a + (f.conocen || 0), 0);
                      efectivos = filas.reduce((a, f) => a + (f.efectivos || 0), 0);
                      alcance = 'Todo el ámbito (toca una unidad para ver su detalle)';
                    }
                    return (
                      <GraficaPastel titulo="Conocimiento del candidato"
                        alcance={alcance} conoce={conoce} efectivos={efectivos} />
                    );
                  })()}

                  {/* PANEL DE EXTREMOS (secciones/colonias): cifras del ámbito + top/bottom */}
                  {!(grupoActivo === 'promocion' && vistaPromocion === 'brigadas') && capaDominante?.resumen && (() => {
                    const R = capaDominante.resumen;
                    const filas = resumenes[capaDominante.id] || [];
                    const n = filas.length;
                    const lnTotal = filas.reduce((a, f) => a + (Number(f.lista_nominal) || 0), 0);
                    const conLn = filas.filter((f) => f.lista_nominal != null && f.participacion != null);
                    const sumLn = conLn.reduce((a, f) => a + Number(f.lista_nominal), 0);
                    const partGeneral = sumLn > 0
                      ? conLn.reduce((a, f) => a + f.participacion * f.lista_nominal, 0) / sumLn : null;
                    const conPart = filas.filter((f) => f.participacion != null);
                    const media = conPart.length
                      ? conPart.reduce((a, f) => a + f.participacion, 0) / conPart.length : null;
                    const capdel = R.unidad.charAt(0).toUpperCase() + R.unidad.slice(1);

                    const cifras = R.vista === 'brecha'
                      ? [{ valor: media != null ? `${media.toFixed(1)}%` : '—', etiqueta: 'Media del ámbito' }]
                      : [
                          { valor: n.toLocaleString('es-MX'), etiqueta: `${capdel}s` },
                          { valor: lnTotal.toLocaleString('es-MX'), etiqueta: 'Lista nominal' },
                          { valor: partGeneral != null ? `${partGeneral.toFixed(1)}%` : '—', etiqueta: 'Participación gral.' },
                        ];
                    const esBrecha = R.vista === 'brecha';
                    return (
                      <GraficaExtremos
                        titulo={capaDominante.nombre}
                        unidadNombre={R.unidad}
                        cifras={cifras}
                        filas={filas}
                        campoValor={esBrecha ? 'brecha_participacion' : 'participacion'}
                        formato="pct"
                        etiquetaValor={esBrecha ? 'Brecha vs media' : 'Participación'}
                        divergente={esBrecha}
                      />
                    );
                  })()}

                  {/* GRÁFICA de la capa activa — ABAJO. En promoción, solo en vista actividades. */}
                  {!(grupoActivo === 'promocion' && vistaPromocion !== 'actividades') && !capaDominante?.resumen && capaGraf && (
                    <>
                      {capasGraficaGrupo.length > 1 && (
                        <div className="gc-sel">
                          <label className="gc-sel-lbl">Gráfica de la capa</label>
                          <select value={capaGraf.id} onChange={(e) => setGraficaSel(e.target.value)}>
                            {capasGraficaGrupo.map((c) => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                          </select>
                        </div>
                      )}
                      {/* Punto 3: la capa de actividades muestra SOLO la gráfica por promotor
                          (sin selector de vista ni "resumen por categoría"). Otras capas con
                          desglose conservan las dos vistas. */}
                      {capaGraf.desglose && capaGraf.id !== 'promocion_puntos' && (
                        <div className="gc-sel">
                          <label className="gc-sel-lbl">Vista</label>
                          <select value={vistaPanel} onChange={(e) => setVistaPanel(e.target.value)}>
                            <option value="resumen">Resumen por categoría</option>
                            <option value="desglose">Por {capaGraf.desglose.unidad}</option>
                          </select>
                        </div>
                      )}
                      {capaGraf.desglose && (capaGraf.id === 'promocion_puntos' || vistaPanel === 'desglose') ? (
                        <GraficaBrigadistas
                          titulo={capaGraf.id === 'promocion_puntos' ? null : capaGraf.nombre}
                          unidad={capaGraf.desglose.unidad}
                          agente={capaGraf.desglose.agente}
                          cruce={cruces[capaGraf.id] || {}}
                          categoria={capaGraf.categoria}
                          expandible={capaGraf.id === 'promocion_puntos'}
                          expandido={graficaExpandida}
                          onExpandir={() => setGraficaExpandida(true)}
                          onVolver={() => setGraficaExpandida(false)}
                          fecha={fechaPromocion} onFecha={setFechaPromocion} fechas={fechasPromocion}
                        />
                      ) : (
                        <GraficaCategorias
                          titulo={capaGraf.nombre}
                          unidad={unidadDe(capaGraf)}
                          conteos={conteos[capaGraf.id] || {}}
                          categoria={capaGraf.categoria}
                        />
                      )}
                    </>
                  )}

                  {/* Botón: mostrar tabla de datos de la capa dominante */}
                  {capaDominante && (
                    <button className="pm-tabla-btn" title="Mostrar tabla de datos"
                      onClick={() => setTablaAbierta(true)}>
                      <span className="pm-tabla-ico">▤</span> Tabla de datos
                    </button>
                  )}
                </div>
              )}
            </aside>
          );
        })()}
      </div>
    </div>
  );
}

// MultiTypeahead: agrega VARIAS opciones (chips); el input busca y añade.
// Muestra hasta MAX_CHIPS chips y un indicador "+N" para no encimar cuando hay muchos.
const MAX_CHIPS = 4;
function MultiTypeahead({ etiqueta, placeholder, opciones, seleccion, onCambiar }) {
  const [texto, setTexto] = useState('');
  const [abierto, setAbierto] = useState(false);
  const [verTodos, setVerTodos] = useState(false); // expandir todos los chips
  const coincidencias = useMemo(() => {
    const q = texto.trim().toLowerCase();
    const disponibles = opciones.filter((o) => !seleccion.includes(o));
    if (!q) return disponibles;
    return disponibles.filter((o) => o.toLowerCase().includes(q));
  }, [texto, opciones, seleccion]);

  const agregar = (o) => { onCambiar([...seleccion, o]); setTexto(''); };
  const quitar = (o) => onCambiar(seleccion.filter((x) => x !== o));

  // Chips a mostrar: todos si verTodos, o los primeros MAX_CHIPS + indicador.
  const visibles = verTodos ? seleccion : seleccion.slice(0, MAX_CHIPS);
  const ocultos = seleccion.length - visibles.length;

  return (
    <div className="gp-ta">
      <label className="gp-ta-lbl">{etiqueta}</label>
      <div className="gp-ta-box">
        <div className="gp-ta-control">
          {visibles.map((o) => (
            <span key={o} className="gp-chip">
              {o}
              <button className="gp-chip-x" title="Quitar" onMouseDown={(e) => { e.preventDefault(); quitar(o); }}>×</button>
            </span>
          ))}
          {ocultos > 0 && (
            <button className="gp-chip gp-chip-mas" title="Ver todos"
              onMouseDown={(e) => { e.preventDefault(); setVerTodos(true); }}>
              +{ocultos} más
            </button>
          )}
          {verTodos && seleccion.length > MAX_CHIPS && (
            <button className="gp-chip gp-chip-mas" title="Contraer"
              onMouseDown={(e) => { e.preventDefault(); setVerTodos(false); }}>
              ‹ menos
            </button>
          )}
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
              onMouseDown={(e) => { e.preventDefault(); onCambiar([]); setVerTodos(false); }}>Limpiar</button>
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
