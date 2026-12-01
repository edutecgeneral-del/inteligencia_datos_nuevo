// Shell del Geoportal de Territorio.
// Capas y FILTROS viven en dos widgets sobre el mapa (estilo control de Leaflet): al hacer clic
// cada uno despliega su panel flotante. El visualizador ocupa todo el ancho útil. El panel derecho de métricas (Promoción/Movilización) llega en F4–F5.
import { useEffect, useMemo, useState, useCallback, useRef } from 'react';
import GeoportalMapa, { claveDeCapa } from './GeoportalMapa.jsx';
import ControlesCuestionario from './ControlesCuestionario.jsx';
import CalidadCaptura from './CalidadCaptura.jsx';
import PanelPromocion from './PanelPromocion.jsx';
import PanelMovilizacion from './PanelMovilizacion.jsx';
import PanelBrigadeo from './PanelBrigadeo.jsx';
import CarruselFotos from './CarruselFotos.jsx';
import GraficaPastel from './GraficaPastel.jsx';
import GraficaCategorias from './GraficaCategorias.jsx';
import GraficaBrigadistas from './GraficaBrigadistas.jsx';
import GraficaExtremos from './GraficaExtremos.jsx';
import TablaAtributos from './TablaAtributos.jsx';
import KpisEncabezado from './KpisEncabezado.jsx';
import VentanaFlotante from './VentanaFlotante.jsx';
import PlaneacionTerritorio from './PlaneacionTerritorio.jsx';
import PanelAltas from './PanelAltas.jsx';
import PanelCaptura from './PanelCaptura.jsx';
import { CAPAS, GRUPOS, capasDeGrupo } from './registroCapas.js';
import './PanelGeoportal.css';
import { opcionesCampana } from './campanaActiva.js';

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

// SECCIONES del módulo: se derivan del registro (GRUPOS), nada escrito a mano.
// Cada sección = grupos compartidos (capas base) + un grupo propio (electoral / promoción /
// movilización…). Los títulos, el orden y las capas vienen de registroCapas.js, así que
// cualquier cliente (tenant) ve la misma estructura; lo que cambia es el DATO por ámbito.
const GRUPOS_COMPARTIDOS = GRUPOS.filter((g) => g.compartido).map((g) => g.id);
const SECCIONES = GRUPOS.filter((g) => !g.compartido).map((g) => ({
  id: g.id,
  titulo: g.titulo,
  panelModulo: !!g.panelModulo,
  panorama: !!g.panoramaGeneral,
  grupos: [...GRUPOS_COMPARTIDOS, g.id],
  // Claves de apertura de los encabezados propios de la sección (subgrupos, o el grupo mismo).
  claves: g.subgrupos ? g.subgrupos.map((x) => x.id) : [g.id],
}));
// Clave del encabezado colapsable al que pertenece una capa (su subgrupo o su grupo).
const claveGrupo = (c) => c.subgrupo || c.grupo;
// Bloques del panel izquierdo de un grupo: uno por subgrupo (si los declara) o uno solo.
const bloquesDeGrupo = (g) => (g.subgrupos
  ? g.subgrupos.map((sg) => ({
      id: sg.id, titulo: sg.titulo, compartido: false,
      capas: capasDeGrupo(g.id).filter((c) => c.subgrupo === sg.id),
    }))
  : [{ id: g.id, titulo: g.titulo, compartido: !!g.compartido, aviso: g.aviso, capas: capasDeGrupo(g.id) }]);

export default function PanelGeoportal({ municipioId, ambitoId, usuario, campana, campanaId, contexto }) {
  const ambito = ambitoId ?? municipioId ?? null;

  // Sección activa (pestaña superior). Los filtros y su estado son COMUNES a todas las secciones.
  const [seccionId, setSeccionId] = useState(() => SECCIONES[0]?.id ?? null);
  // Pestañas a la derecha que reemplazan el mapa mientras están abiertas: «Planeación»
  // (fase 5d: metas y rutas), «Altas» y «Captura» (antes módulos sueltos del inicio; se
  // muestran según el permiso en la campaña elegida, y sus rutas lo exigen de todos modos).
  const [extra, setExtra] = useState(null); // null | 'planeacion' | 'altas' | 'captura'
  const enPlaneacion = extra === 'planeacion';
  const pestanasExtra = [
    { id: 'planeacion', titulo: 'Planeación', ver: true },
    { id: 'altas', titulo: 'Altas', ver: campana?.permisos?.dar_alta === true },
    { id: 'captura', titulo: 'Captura', ver: campana?.permisos?.capturar === true },
  ].filter((t) => t.ver);
  const seccion = SECCIONES.find((s) => s.id === seccionId) || null;
  // Grupos que se dibujan en el panel izquierdo: los de la sección (o todos si no hay secciones).
  const gruposVisibles = seccion
    ? seccion.grupos.map((id) => GRUPOS.find((g) => g.id === id)).filter(Boolean)
    : GRUPOS;
  const bloquesVisibles = gruposVisibles.flatMap(bloquesDeGrupo);
  // Capas encendidas de cada sección al salir de ella (para restaurarlas al volver).
  const activasPorSeccion = useRef({});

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

  // Ventanas de los widgets sobre el mapa. Cada una se abre/cierra por separado y es una
  // VentanaFlotante (movible, redimensionable y expandible).
  const [capasAbiertas, setCapasAbiertas] = useState(false);
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const [panoramaAbierto, setPanoramaAbierto] = useState(false);
  // Panorama de Inteligencia de campo: «Brigadas» o «Calidad de captura» (esta solo con permiso de
  // editar territorio: superusuario, administrador y coordinador).
  const [vistaCampo, setVistaCampo] = useState('brigadas');
  const puedeCalidad = campana?.permisos?.editar === true;
  const visorRef = useRef(null);
  // El geoportal ocupa toda la ventana: alto = ventana − barra superior del tablero (si existe).
  const rootRef = useRef(null);
  const [alto, setAlto] = useState(null);
  useEffect(() => {
    const medir = () => {
      const barra = document.querySelector('.app-topbar');
      setAlto(Math.max(420, window.innerHeight - (barra ? barra.getBoundingClientRect().height : 0)));
    };
    medir();
    window.addEventListener('resize', medir);
    return () => window.removeEventListener('resize', medir);
  }, []);
  // Rango de fechas del filtro de brigadeos: { desde, hasta } (YYYY-MM-DD, cualquiera puede faltar).
  const [fechaBrigadeo, setFechaBrigadeo] = useState(null); // filtro de día del brigadeo
  const [rangoBrigadeo, setRangoBrigadeo] = useState({ desde: null, hasta: null });
  const hayRango = !!(rangoBrigadeo.desde || rangoBrigadeo.hasta);
  // Día y rango son excluyentes: elegir uno limpia el otro.
  const cambiarDiaBrigadeo = useCallback((f) => {
    setFechaBrigadeo(f);
    if (f) setRangoBrigadeo({ desde: null, hasta: null });
  }, []);
  const cambiarRangoBrigadeo = useCallback((campo, valor) => {
    setRangoBrigadeo((r) => {
      const n = { ...r, [campo]: valor || null };
      if (n.desde && n.hasta && n.desde > n.hasta) { if (campo === 'desde') n.hasta = n.desde; else n.desde = n.hasta; }
      if (n.desde || n.hasta) setFechaBrigadeo(null);
      return n;
    });
  }, []);
  // Cada encabezado (capas base, grupo de la sección o subgrupo) es colapsable por clic y
  // inicia abierto. Colapsar sólo oculta la lista en el panel: no apaga las capas del mapa.
  const [gruposAbiertos, setGruposAbiertos] = useState(() =>
    Object.fromEntries(GRUPOS.flatMap((g) => [g.id, ...(g.subgrupos || []).map((x) => x.id)])
      .map((id) => [id, true])));
  // Qué módulo muestra el panel derecho (el último de promoción/movilización que se expandió).
  const [moduloLateral, setModuloLateral] = useState('promocion');
  const toggleGrupo = useCallback((id) => setGruposAbiertos((p) => {
    const nuevo = { ...p, [id]: !p[id] };
    if (SECCIONES.some((s) => s.id === id && s.panelModulo) && nuevo[id]) setModuloLateral(id);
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
  const [fechaPromocion, setFechaPromocion] = useState(null); // filtro de calendario de actividades
  const [fechasPromocion, setFechasPromocion] = useState([]);  // fechas disponibles de actividades

  // Cargar fechas de actividades (para el calendario de la vista expandida).
  useEffect(() => {
    fetch(`${API}/promocion-fechas?ambito=${ambito}`, opcionesCampana())
      .then((r) => r.json()).then((d) => d.ok && setFechasPromocion(d.fechas || [])).catch(() => {});
  }, [ambito]);
  const [fechasBrigadeo, setFechasBrigadeo] = useState([]);   // fechas disponibles de brigadeo
  useEffect(() => {
    fetch(`${API}/brigadeo-fechas?ambito=${ambito}`, opcionesCampana())
      .then((r) => r.json()).then((d) => d.ok && setFechasBrigadeo(d.fechas || [])).catch(() => {});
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
          fetch(`${API}/seccion-base${qs}`, opcionesCampana()).then((r) => r.json()),
          fetch(`${API}/ut-base${qs}`, opcionesCampana()).then((r) => r.json()),
          fetch(`${API}/filtro-opciones${qs}`, opcionesCampana()).then((r) => r.json()),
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

  // Encender/apagar TODAS las categorías de una capa de una vez (Todas / Ninguna).
  const setTodasCats = useCallback((id, valores, visible) => {
    setEstadoCapas((prev) => ({
      ...prev,
      [id]: { ...prev[id], cats: { ...(prev[id].cats || {}), ...Object.fromEntries(valores.map((v) => [v, visible])) } },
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

  // Cambiar de sección: el mapa muestra SOLO capas base + las de la sección elegida.
  // Se recuerdan las capas que cada sección tenía encendidas para restaurarlas al volver.
  // Filtros, orden de capas, opacidades y rangos NO se tocan.
  const cambiarSeccion = useCallback((nuevaId) => {
    if (nuevaId === seccionId) return;
    const guardar = seccionId;
    setEstadoCapas((prev) => {
      if (guardar) {
        activasPorSeccion.current[guardar] = CAPAS
          .filter((c) => c.grupo === guardar && prev[c.id]?.activa).map((c) => c.id);
      }
      const restaurar = activasPorSeccion.current[nuevaId]; // undefined = primera visita
      const sig = { ...prev };
      CAPAS.forEach((c) => {
        if (GRUPOS_COMPARTIDOS.includes(c.grupo)) return;        // las capas base no se tocan
        if (c.grupo !== nuevaId) sig[c.id] = { ...prev[c.id], activa: false };
        else if (restaurar) sig[c.id] = { ...prev[c.id], activa: restaurar.includes(c.id) };
      });
      return sig;
    });
    if (!SECCIONES.some((x) => x.id === nuevaId && x.panorama)) setPanoramaAbierto(false);
    setSeleccion(null);
    setGraficaSel(null);
    setGraficaExpandida(false);
    setTablaAbierta(false);
    setGruposAbiertos((p) => ({
      ...p, [nuevaId]: true,
      ...Object.fromEntries((SECCIONES.find((x) => x.id === nuevaId)?.claves || []).map((k) => [k, true])),
    }));
    if (SECCIONES.some((s) => s.id === nuevaId && s.panelModulo)) setModuloLateral(nuevaId);
    setSeccionId(nuevaId);
  }, [seccionId]);

  const alSeleccionar = useCallback((capaId, props) => setSeleccion({ capaId, props }), []);
  const recibirMeta = useCallback((endpoint, meta) => {
    // Las capas con calendario llegan como «endpoint?fecha=…»: el meta también se guarda bajo
    // el endpoint base, que es con el que la leyenda lo busca.
    const base = endpoint.split('?')[0];
    // Siempre el más reciente (al cambiar de ámbito, la misma clave trae datos nuevos).
    setMetas((prev) => ({ ...prev, [endpoint]: meta, [base]: meta }));
  }, []);

  return (
    <div className="gp-root" ref={rootRef} style={alto ? { height: alto } : undefined}>
      {/* Secciones del módulo (derivadas del registro): capas base + una sección a la vez */}
      {SECCIONES.length > 1 && (
        <nav className="gp-secciones" role="tablist" aria-label="Secciones del geoportal">
          {SECCIONES.map((s) => (
            <button
              key={s.id}
              role="tab"
              aria-selected={!extra && s.id === seccionId}
              className={'gp-seccion-b' + (!extra && s.id === seccionId ? ' on' : '')}
              onClick={() => { setExtra(null); cambiarSeccion(s.id); }}
            >
              {s.titulo}
            </button>
          ))}
          {pestanasExtra.map((t, i) => (
            <button
              key={t.id}
              role="tab"
              aria-selected={extra === t.id}
              className={'gp-seccion-b' + (i === 0 ? ' gp-seccion-plan' : '') + (extra === t.id ? ' on' : '')}
              onClick={() => setExtra(t.id)}
            >
              {t.titulo}
            </button>
          ))}
        </nav>
      )}
      {extra === 'altas' ? <div className="gp-extra"><PanelAltas campanaId={campanaId ?? campana?.id} contexto={contexto} /></div>
        : extra === 'captura' ? <div className="gp-extra"><PanelCaptura /></div>
        : enPlaneacion ? <PlaneacionTerritorio /> : (<>
      {/* KPIs generales (también siguen en el panel derecho de su módulo) */}
      <KpisEncabezado ambito={ambito} seccion={seccionId} fechaBrigadeo={fechaBrigadeo} fechaPromocion={fechaPromocion} />
      <div className="gp-cuerpo">
        {/* Visualizador */}
        <div className="gp-visor" ref={visorRef}>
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
            rangoFecha={rangoBrigadeo}
          />

          {/* WIDGETS sobre el mapa (estilo control de Leaflet): cada uno abre su ventana. */}
          <div className="gp-widgets leaflet-bar" role="toolbar" aria-label="Paneles del mapa">
            <button
              className={'gp-widget' + (capasAbiertas ? ' on' : '')}
              data-tip="Capas" aria-label="Capas" aria-expanded={capasAbiertas}
              onClick={() => setCapasAbiertas((v) => !v)}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
                <polygon points="12 3 3 8 12 13 21 8 12 3" />
                <polyline points="3 12.5 12 17.5 21 12.5" />
                <polyline points="3 17 12 22 21 17" />
              </svg>
            </button>
            <button
              className={'gp-widget' + (filtrosAbiertos ? ' on' : '')}
              data-tip="Filtros" aria-label="Filtros" aria-expanded={filtrosAbiertos}
              onClick={() => setFiltrosAbiertos((v) => !v)}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
                <polygon points="3 4 21 4 14 12.5 14 20 10 18 10 12.5 3 4" />
              </svg>
            </button>
            {seccion?.panorama && (
            <button
              className={'gp-widget' + (panoramaAbierto ? ' on' : '')}
              data-tip="Métricas generales" aria-label="Métricas generales" aria-expanded={panoramaAbierto}
              onClick={() => setPanoramaAbierto((v) => !v)}
            >
              <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor"
                strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
                <line x1="4" y1="20" x2="20" y2="20" />
                <rect x="5" y="11" width="3.5" height="9" />
                <rect x="10.25" y="5" width="3.5" height="15" />
                <rect x="15.5" y="8" width="3.5" height="12" />
              </svg>
            </button>
            )}
          </div>

          {/* PANORAMA GENERAL (panel inferior): métricas generales en horizontal */}
          {panoramaAbierto && seccion?.panorama && (
            <VentanaFlotante
              id="panorama" titulo="Panorama general" className="gp-vent-pano gp-pano"
              contenedorRef={visorRef} onCerrar={() => setPanoramaAbierto(false)}
            >
              {/* Promoción: avance y cobertura de sus actividades. Inteligencia de campo: brigadas. */}
              {seccionId === 'promocion' && (
                <PanelPromocion ambito={ambito} seleccion={null} abierto={true} embebido
                  fecha={fechaPromocion} onFecha={setFechaPromocion} />
              )}
              {seccionId === 'campo' && puedeCalidad && (
                <div className="gp-pano-tabs gp-pano-tabs-campo" role="tablist">
                  {[['brigadas', 'Brigadas'], ['calidad', 'Calidad de captura']].map(([id, t]) => (
                    <button key={id} type="button" role="tab" aria-selected={vistaCampo === id}
                      className={'gp-pano-tab' + (vistaCampo === id ? ' on' : '')}
                      onClick={() => setVistaCampo(id)}>{t}</button>
                  ))}
                </div>
              )}
              {seccionId === 'campo' && (!puedeCalidad || vistaCampo === 'brigadas') && (
                <PanelBrigadeo ambito={ambito} fecha={fechaBrigadeo} onFecha={cambiarDiaBrigadeo}
                  filtros={filtros}
                  capaActiva={estadoCapas['brigadeo_puntos']?.activa}
                  seleccion={null}
                  onFotos={(fotos, titulo) => setFotosAbiertas({ fotos, titulo })} />
              )}
              {seccionId === 'campo' && puedeCalidad && vistaCampo === 'calidad' && (
                <CalidadCaptura ambito={ambito} rango={rangoBrigadeo} />
              )}
            </VentanaFlotante>
          )}

          {/* CAPAS */}
          {capasAbiertas && (
            <VentanaFlotante id="capas" titulo="Capas" className="gp-vent-capas"
              contenedorRef={visorRef} onCerrar={() => setCapasAbiertas(false)}>
            <div className="gp-capas-scroll">
              {bloquesVisibles.map((g) => {
                const capas = g.capas
                  .slice()
                  .sort((a, b) => orden.indexOf(b.id) - orden.indexOf(a.id));
                const abierto = gruposAbiertos[g.id];
                if (!capas.length) {
                  if (g.compartido) return null;
                  return (
                    <section key={g.id} className="gp-grupo gp-grupo-vacio">
                      <h4 className="gp-grupo-h" onClick={() => toggleGrupo(g.id)}>
                        {g.titulo} {abierto ? '▾' : '▸'}
                      </h4>
                      {g.aviso && <p className="gp-aviso" role="note">{g.aviso}</p>}
                      {abierto && <p className="gp-proximo">En construcción</p>}
                    </section>
                  );
                }
                return (
                  <section key={g.id} className={'gp-grupo' + (g.compartido ? ' gp-grupo-base' : '')}>
                    <h4 className="gp-grupo-h" onClick={() => toggleGrupo(g.id)}>
                      {g.titulo} {abierto ? '▾' : '▸'}
                    </h4>
                    {g.aviso && <p className="gp-aviso" role="note">{g.aviso}</p>}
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

                          {/* Resultados del cuestionario: pregunta, qué mostrar y distribución. */}
                          {activa && c.cuestionario && (
                            <ControlesCuestionario
                              ambito={ambito} est={est}
                              meta={metas[claveDeCapa(c, fechaBrigadeo, fechaPromocion, est, rangoBrigadeo)] || null}
                              metaPrevia={metas[c.endpoint] || null}
                              onParams={(params) => setCapa(c.id, { params })}
                            />
                          )}

                          {/* Leyenda + filtro por CATEGORÍA (tipo de votante, relato). */}
                          {activa && c.categoria && (
                            <div className="gp-cat-lista">
                              {c.categoria.valores.length > 2 && (
                                <div className="gp-cat-todas">
                                  <button type="button" onClick={() => setTodasCats(c.id, c.categoria.valores, true)}>Todas</button>
                                  <span aria-hidden="true">·</span>
                                  <button type="button" onClick={() => setTodasCats(c.id, c.categoria.valores, false)}>Ninguna</button>
                                </div>
                              )}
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
                            const fmt = (x) => (x == null ? ''
                              : c.leyendaGradiente.formato ? c.leyendaGradiente.formato(x)
                              : ` (${x > 0 ? '+' : ''}${Number(x).toFixed(1)} pts)`);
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
            </VentanaFlotante>
          )}

          {/* FILTROS */}
          {filtrosAbiertos && (
            <VentanaFlotante id="filtros" titulo="Filtros" className="gp-vent-filtros"
              contenedorRef={visorRef} onCerrar={() => setFiltrosAbiertos(false)}>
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
            </VentanaFlotante>
          )}

          {/* VENTANA FLOTANTE: tabla de atributos de la capa dominante */}
          {tablaAbierta && (() => {
            // Capa dominante de la sección en pantalla (la propia primero; si no, una base).
            const candidatas = ordenZ
              .map((id) => CAPAS.find((c) => c.id === id))
              .filter((c) => c && estadoCapas[c.id]?.activa && gruposAbiertos[claveGrupo(c)]
                && (!seccion || seccion.grupos.includes(c.grupo)));
            const capaDom = candidatas.find((c) => c.grupo === seccionId) || candidatas[0];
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

          // Capa activa dominante: misma regla de siempre, pero acotada a la SECCIÓN en pantalla:
          // las capas base compartidas no definen el contenido del panel derecho (son lienzo).
          const capasSeccion = orden
            .map((id) => CAPAS.find((c) => c.id === id))
            .filter((c) => c && estadoCapas[c.id]?.activa && gruposAbiertos[claveGrupo(c)]
              && (!seccion || c.grupo === seccion.id));
          const capaDominante = capasSeccion[0] || null;
          // Capa para el botón de tabla: la de la sección o, si no hay, una base encendida.
          const capaTabla = capaDominante || orden
            .map((id) => CAPAS.find((c) => c.id === id))
            .find((c) => c && estadoCapas[c.id]?.activa && gruposAbiertos[claveGrupo(c)]
              && (!seccion || seccion.grupos.includes(c.grupo))) || null;
          let grupoActivo = capaDominante?.grupo || null;
          // Sin capa activa: si la sección tiene panel de módulo y está desplegada, se muestra.
          if (!grupoActivo && seccion?.panelModulo && seccion.claves.some((k) => gruposAbiertos[k]))
            grupoActivo = seccion.id;
          // Sólo capas base encendidas: panel sin métricas, con el acceso a la tabla de datos.
          if (!grupoActivo) grupoActivo = capaTabla?.grupo || null;
          if (!grupoActivo) return null;

          // Capas CON gráfica del grupo activo (en orden del panel); la [0] es la más arriba.
          const capasGraficaGrupo = orden
            .map((id) => CAPAS.find((c) => c.id === id))
            .filter((c) => c && c.grupo === grupoActivo && c.categoria && estadoCapas[c.id]?.activa);
          const capaGraf = capasGraficaGrupo.find((c) => c.id === graficaSel) || capasGraficaGrupo[0] || null;

          // Detalle propio de la capa dominante (registro: panelDetalle). Las métricas generales de
          // actividades y brigadas ya no van aquí: viven en el panel inferior "Panorama general".
          const detalleCapa = capaDominante?.panelDetalle || null;

          return (
            <aside className={`pm-root ${derechaColapsada ? 'pm-col' : ''}`}>
              <button className="pm-tog" onClick={() => setDerechaColapsada((v) => !v)}
                title={derechaColapsada ? 'Expandir' : 'Colapsar'}>
                {derechaColapsada ? '‹' : '›'}
              </button>
              {!derechaColapsada && (
                <div className="pm-cont">
                  {/* BRIGADEOS: filtros de fecha + detalle de la capa (gráfica, registro seleccionado,
                      avance por capturista), cada sección en su cuadro */}
                  {detalleCapa === 'brigadeo' && !graficaExpandida && (
                    <>
                      <div className="gp-caja">
                        <div className="gp-caja-h">Rango de fechas</div>
                        <div className="gp-rango-f">
                          <label>
                            <span>De</span>
                            <input type="date" value={rangoBrigadeo.desde || ''}
                              min={fechasBrigadeo[0] || undefined}
                              max={rangoBrigadeo.hasta || fechasBrigadeo[fechasBrigadeo.length - 1] || undefined}
                              onChange={(e) => cambiarRangoBrigadeo('desde', e.target.value)} />
                          </label>
                          <label>
                            <span>Hasta</span>
                            <input type="date" value={rangoBrigadeo.hasta || ''}
                              min={rangoBrigadeo.desde || fechasBrigadeo[0] || undefined}
                              max={fechasBrigadeo[fechasBrigadeo.length - 1] || undefined}
                              onChange={(e) => cambiarRangoBrigadeo('hasta', e.target.value)} />
                          </label>
                        </div>
                        {hayRango ? (
                          <div className="gp-caja-nota">
                            {rangoBrigadeo.desde ? `Desde ${rangoBrigadeo.desde}` : 'Desde el inicio'}
                            {rangoBrigadeo.hasta ? ` hasta ${rangoBrigadeo.hasta}` : ' hasta hoy'}
                            <button className="gp-caja-x"
                              onClick={() => setRangoBrigadeo({ desde: null, hasta: null })}>limpiar</button>
                          </div>
                        ) : (
                          <div className="gp-caja-nota">Sin rango: se muestra todo el periodo.</div>
                        )}
                      </div>
                      <div className="gp-caja">
                        <div className="gp-caja-h">Día</div>
                        <div className="bd-cal">
                          <input type="date" value={fechaBrigadeo || ''}
                            min={fechasBrigadeo[0] || undefined} max={fechasBrigadeo[fechasBrigadeo.length - 1] || undefined}
                            onChange={(e) => cambiarDiaBrigadeo(e.target.value || null)} />
                          {fechaBrigadeo && <button className="bd-cal-x" onClick={() => cambiarDiaBrigadeo(null)} title="Ver histórico">✕</button>}
                        </div>
                        {!fechaBrigadeo && !hayRango && <div className="gp-caja-nota">Mostrando histórico (toda la campaña).</div>}
                        {!fechaBrigadeo && hayRango && <div className="gp-caja-nota">Elegir un día reemplaza el rango.</div>}
                      </div>
                      <GraficaCategorias
                        titulo={capaDominante.nombre}
                        unidad={unidadDe(capaDominante)}
                        conteos={conteos[capaDominante.id] || {}}
                        categoria={capaDominante.categoria}
                      />
                      <PanelBrigadeo modo="detalle" ambito={ambito} fecha={fechaBrigadeo} onFecha={cambiarDiaBrigadeo}
                        filtros={filtros}
                        capaActiva={estadoCapas['brigadeo_puntos']?.activa}
                        rango={rangoBrigadeo}
                        seleccion={seleccion?.capaId === 'brigadeo_puntos' ? seleccion.props : null}
                        onFotos={(fotos, titulo) => setFotosAbiertas({ fotos, titulo })} />
                    </>
                  )}

                  {/* MOVILIZACIÓN: datos generales del módulo (sin cambios) */}
                  {grupoActivo === 'movilizacion' &&
                    <PanelMovilizacion ambito={ambito} seleccion={seleccion} abierto={true} embebido />}

                  {/* OTRAS ACTIVIDADES: calendario + detalle de la sección / actividad seleccionada */}
                  {detalleCapa === 'promocion' && !graficaExpandida &&
                    <PanelPromocion modo="detalle" ambito={ambito} seleccion={seleccion} abierto={true} embebido
                      fecha={fechaPromocion} onFecha={setFechaPromocion} />}

                  {/* PASTEL de conocimiento del candidato (ámbito o unidad seleccionada) */}
                  {capaDominante?.conocimiento && (() => {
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
                  {capaDominante?.resumen && (() => {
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

                  {/* GRÁFICA de la capa activa — ABAJO (brigadeos la muestra en su propio detalle). */}
                  {detalleCapa !== 'brigadeo' && !capaDominante?.resumen && capaGraf && (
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
                  {capaTabla && (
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
      </>)}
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
