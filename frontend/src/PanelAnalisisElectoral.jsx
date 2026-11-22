// PanelAnalisisElectoral.jsx
// Módulo de Análisis Electoral del sistema de campañas GAM.
// Consume dos endpoints reales (nada hardcodeado):
//   GET /api/electoral/analisis       -> { config, resumen, secciones[] }
//   GET /api/electoral/secciones-geo  -> FeatureCollection de polígonos reales
// Todos los rótulos (partido enfocado, término municipal) salen de config.
//
// El diseño replica el mockup aprobado: 5 paneles (lealtad, volatilidad,
// voto duro, participación comparada, brecha), tema día/noche por tokens,
// mapas Leaflet + gráficos Recharts, filtros con autocompletado y toggle de rango.

import { useState, useEffect, useMemo } from 'react';
import 'leaflet/dist/leaflet.css';
import './PanelAnalisisElectoral.css';
import { opcionesCampana } from './campanaActiva.js';
import {
  PanelLealtad, PanelVolatilidad, PanelVotoDuro, PanelParticipacion, PanelBrecha
} from './panelesElectoral';

// Misma convención que el shell (App.jsx): base = VITE_API_URL, rutas bajo /api.
// El router electoral se monta en el backend en /api/electoral (ver server.js).
const API = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/electoral';

/* ================================================================= */

export default function PanelAnalisisElectoral({ ambitoId = null }) {
  const [estado, setEstado] = useState('cargando'); // cargando | listo | error
  const [errMsg, setErrMsg] = useState('');
  const [data, setData] = useState(null);       // { config, resumen, secciones[] }
  const [geo, setGeo] = useState(null);         // FeatureCollection con props.seccion
  const [tab, setTab] = useState('lealtad');

  /* ---- carga de datos reales ---- */
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const opts = opcionesCampana();   // sesión + campaña elegida
        // ambitoId opcional: cuando se incrusta en el Diagnóstico de un ámbito
        // concreto (o un superusuario mira otro), se pasa como query param.
        // Sin él, el backend deriva el ámbito de la sesión (flujo normal).
        const q = ambitoId != null ? `?ambito=${encodeURIComponent(ambitoId)}` : '';
        const [rA, rG] = await Promise.all([
          fetch(`${API}/analisis${q}`, opts),
          fetch(`${API}/secciones-geo${q}`, opts),
        ]);
        if (!rA.ok) throw new Error('No se pudo cargar el análisis electoral.');
        if (!rG.ok) throw new Error('No se pudieron cargar los polígonos de sección.');
        const [aj, gj] = await Promise.all([rA.json(), rG.json()]);
        if (!vivo) return;
        if (!aj.secciones || !aj.secciones.length) throw new Error('El análisis no devolvió secciones.');
        setData(aj);
        setGeo(gj);
        setEstado('listo');
      } catch (e) {
        if (!vivo) return;
        setErrMsg(e.message || 'Error de carga.');
        setEstado('error');
      }
    })();
    return () => { vivo = false; };
  }, [ambitoId]);

  /* ---- índice sección->indicadores, y GeoJSON enriquecido con indicadores ---- */
  const secIndex = useMemo(() => {
    if (!data) return null;
    const m = new Map();
    for (const s of data.secciones) m.set(Number(s.seccion), s);
    return m;
  }, [data]);

  // GeoJSON con las propiedades de análisis pegadas a cada feature por número de sección
  const geoEnriquecido = useMemo(() => {
    if (!geo || !secIndex) return null;
    return {
      type: 'FeatureCollection',
      features: geo.features.map(f => {
        const num = Number(f.properties.seccion);
        const ind = secIndex.get(num) || {};
        return { ...f, properties: { ...f.properties, ...ind, seccion: num } };
      }),
    };
  }, [geo, secIndex]);

  if (estado === 'cargando') {
    return (
      <div className="panel-electoral">
        <div className="pe-loading"><div className="pe-spin" /><div>Cargando análisis electoral…</div></div>
      </div>
    );
  }
  if (estado === 'error') {
    return (
      <div className="panel-electoral">
        <div className="disc err">{errMsg}</div>
        <div className="pe-empty">No fue posible mostrar el análisis. Revisa tu conexión y vuelve a intentar.</div>
      </div>
    );
  }

  return (
    <PanelListo
      data={data}
      geo={geoEnriquecido}
      secList={data.secciones}
      tab={tab}
      setTab={setTab}
    />
  );
}

/* ================================================================= */
/*  Subcomponente con los datos ya cargados: aquí vive toda la UI     */
/* ================================================================= */

function PanelListo({ data, geo, secList, tab, setTab }) {
  const cfg = data.config;
  const resumen = data.resumen;
  const bloque = cfg.etiqueta_bloque;            // p.ej. "MORENA y su coalición"
  // término del territorio analizado (alcaldía / distrito / entidad / país) y nombre del cargo
  const termino = cfg.termino_territorial || cfg.termino_municipal || 'territorio';
  const nombreEleccion = cfg.nombre_eleccion || 'elección';   // p.ej. "diputación federal"
  const umbralDuro = Number(cfg.umbral_duro);
  const umbralOpo = Number(cfg.umbral_oposicion);
  // Años: los que manda el backend (sin años fijos); si faltan, se deducen de las llaves pct_AAAA.
  const anios = (cfg.anios && cfg.anios.length ? cfg.anios
    : [...new Set(secList.flatMap((s) => Object.keys(s)).filter((k) => /^pct_\d{4}$/.test(k)).map((k) => Number(k.slice(4))))].sort())
    .map(String);
  const aniosPart = (cfg.anios_participacion && cfg.anios_participacion.length ? cfg.anios_participacion : anios).map(String);
  const anioU = cfg.anio_ultimo != null ? String(cfg.anio_ultimo) : anios[anios.length - 1];
  const anioA = cfg.anio_anterior != null ? String(cfg.anio_anterior) : (anios.length > 1 ? anios[anios.length - 2] : null);

  const TABS = [
    { id: 'lealtad', n: '01', t: 'Lealtad partidista', d: 'Fuerza del partido por sección' },
    { id: 'volat',   n: '02', t: 'Volatilidad',        d: 'Cuánto cambió el voto' },
    { id: 'indice',  n: '03', t: 'Voto duro y blando', d: 'Comportamiento repetido' },
    { id: 'part',    n: '04', t: 'Participación comparada', d: `Esta elección vs las demás` },
    { id: 'brecha',  n: '05', t: 'Brecha de participación', d: 'Dónde se movilizó menos' },
  ];

  return (
    <div className="panel-electoral">
      <div className="pe-eyebrow">DIAGNÓSTICO · COMPONENTE 2.1</div>
      <h1 className="pe-title">Análisis Electoral <em>· {ambitoNombre(cfg, termino)}</em></h1>
      <div className="pe-ctx">
        <div className="item"><span className="k">Elecciones analizadas</span><span className="v">
          {anios.length ? anios.map((y, i) => <span key={y}>{i > 0 && ' · '}{i === anios.length - 1 ? <b>{y}</b> : y}</span>) : 'sin resultados'}</span></div>
        <div className="item"><span className="k">Secciones en {elTermino(termino)}</span><span className="v">{resumen.total_secciones}</span></div>
        <div className="item"><span className="k">Partido enfocado</span><span className="v"><b>{cfg.partido_ancla}</b>{bloqueSufijo(bloque, cfg.partido_ancla)}</span></div>
        <div className="item"><span className="k">Cargo analizado</span><span className="v" style={{textTransform:'capitalize'}}>{nombreEleccion}</span></div>
      </div>

      <div className="tabs">
        {TABS.map(t => (
          <button key={t.id} className={'tab' + (tab === t.id ? ' on' : '')} onClick={() => setTab(t.id)}>
            <span className="n">{t.n}</span><span className="t">{t.t}</span><span className="d">{t.d}</span>
          </button>
        ))}
      </div>

      {tab === 'lealtad' && <PanelLealtad geo={geo} secList={secList} cfg={cfg} bloque={bloque} termino={termino} nombreEleccion={nombreEleccion} anios={anios} />}
      {tab === 'volat'   && <PanelVolatilidad geo={geo} secList={secList} bloque={bloque} termino={termino} anioU={anioU} anioA={anioA} />}
      {tab === 'indice'  && <PanelVotoDuro geo={geo} secList={secList} resumen={resumen} bloque={bloque} umbralDuro={umbralDuro} umbralOpo={umbralOpo} anios={anios} />}
      {tab === 'part'    && <PanelParticipacion geo={geo} secList={secList} resumen={resumen} termino={termino} nombreEleccion={nombreEleccion} ambitoEleccion={cfg.ambito_eleccion} aniosPart={aniosPart} anioU={anioU} />}
      {tab === 'brecha'  && <PanelBrecha geo={geo} secList={secList} resumen={resumen} termino={termino} anioU={anioU} />}

      <div className="pe-foot">TABLERO ELECTORAL · MONITOREO ESTRATÉGICO · DATOS: INSTITUTO ELECTORAL LOCAL + INE (FEDERAL)</div>
    </div>
  );
}

/* nombre a mostrar del ámbito territorial analizado: el nombre del ámbito que manda el backend
   (territorio_nombre); si no viene, un genérico por nivel. Nada fijo de ningún ámbito. */
function ambitoNombre(cfg, termino) {
  if (cfg.territorio_nombre) return cfg.territorio_nombre;
  // genérico: "distrito federal 7", "entidad 9", etc.
  const clave = cfg.nivel_analisis === 'distrito_federal' ? cfg.distrito_f_cve
    : cfg.nivel_analisis === 'distrito_local' ? cfg.distrito_l_cve
    : cfg.nivel_analisis === 'municipio' ? cfg.municipio_cve
    : cfg.nivel_analisis === 'entidad' ? cfg.entidad_cve : null;
  const cap = termino.charAt(0).toUpperCase() + termino.slice(1);
  return clave != null ? `${cap} ${clave}` : cap;
}
// "la alcaldía" / "el distrito" / "el país" — artículo correcto para el rótulo de secciones
function elTermino(t) {
  const fem = /^(alcaldía|entidad|demarcación)/i.test(t);
  return (fem ? 'la ' : 'el ') + t;
}
// separa "MORENA" del resto de la etiqueta para resaltar solo el partido
function bloqueSufijo(bloque, ancla) {
  if (!bloque) return '';
  const i = bloque.indexOf(ancla);
  if (i === 0) return bloque.slice(ancla.length); // " y su coalición"
  return bloque === ancla ? '' : ` · ${bloque}`;
}
