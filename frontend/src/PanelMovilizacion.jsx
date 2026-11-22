// Panel derecho de MOVILIZACIÓN Y DEFENSA DEL VOTO. Aparece cuando el grupo 'movilización'
// está expandido. Con `embebido` devuelve sólo su contenido (sin el aside), para vivir
// dentro del panel derecho unificado junto a la gráfica de categorías.
//
// Fase 6c: una persona = un registro que avanza (contactado → transportado opcional → votó).
//   · Embudo contra la meta de movilización: contactadas (todas), transportadas, votaron.
//   · Meta de votos (la define el admin en Planeación): voto duro INDICATIVO (no es voto
//     asegurado), lo que debe aportar la movilización y en cuántas secciones no alcanza.
import { useState, useEffect } from 'react';
import { opcionesCampana } from './campanaActiva.js';

const API = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/geoportal';
const nf = (v) => (v == null ? '—' : Number(v).toLocaleString('es-MX'));
const pf = (v) => (v == null ? '—' : `${Number(v).toLocaleString('es-MX', { maximumFractionDigits: 1 })}%`);
const SEM = {
  verde:    { color: '#2e9e5b', texto: 'En meta (>80%)' },
  amarillo: { color: '#e0a52a', texto: 'Por alcanzar (50–80%)' },
  rojo:     { color: '#d14040', texto: 'Rezagado (<50%)' },
  sin_meta: { color: '#9a94ab', texto: 'Sin meta definida' },
};
const PASOS = [
  { clave: 'contactados',   etiqueta: 'Contactadas',   color: '#5b8def', pct: 'pct_contactados' },
  { clave: 'transportados', etiqueta: 'Transportadas', color: '#e0a52a', pct: 'pct_transportados' },
  { clave: 'votaron',       etiqueta: 'Votaron',       color: '#2e9e5b', pct: 'pct_votaron' },
];

// Embudo de movilización: cada paso contra la meta (barra con tope 100%).
function Embudo({ e }) {
  if (!e) return null;
  return (
    <div className="pm-embudo">
      {PASOS.map((p) => (
        <div className="pm-barra" key={p.clave}>
          <div className="pm-barra-top">
            <span><i className="pm-punto" style={{ background: p.color }} />{p.etiqueta}</span>
            <b>{nf(e[p.clave])}<span className="pm-barra-meta"> / {e.meta != null ? nf(e.meta) : 'sin meta'}</span></b>
          </div>
          <div className="pm-barra-track">
            <div className="pm-barra-fill" style={{ width: `${Math.min(100, e[p.pct] || 0)}%`, background: p.color }} />
          </div>
          {e[p.pct] != null && <div className="pm-barra-pie"><span>personas</span><b>{pf(e[p.pct])}</b></div>}
        </div>
      ))}
    </div>
  );
}

// Meta de votos frente a voto duro (indicativo) y movilización.
function MetaVotos({ mv, seccion }) {
  if (!mv) return null;
  const r = seccion || mv.resumen || {};
  const metaVotos = seccion ? r.meta_votos : r.meta_total;
  const movMeta = seccion ? r.mov_meta : r.meta_movilizacion;
  if (metaVotos == null) {
    return (
      <div className="pm-sub">
        <div className="pm-sub-h">Meta de votos</div>
        <div className="pm-vacio">Sin meta de votos. La define el admin en Planeación → Movilización.</div>
      </div>
    );
  }
  const falta = seccion ? (r.brecha != null && r.brecha < 0 ? -r.brecha : 0) : r.faltante_movilizacion;
  return (
    <div className="pm-sub pm-mvotos">
      <div className="pm-sub-h">Meta de votos</div>
      <dl className="pm-dl">
        <dt>Meta de votos</dt><dd><b>{nf(metaVotos)}</b></dd>
        <dt>Voto duro</dt><dd>{nf(r.voto_duro)} <span className="pm-indicativo" title="Estimación con el porcentaje más bajo del partido en las elecciones disponibles">indicativo</span></dd>
        <dt>Debe aportar la movilización</dt><dd><b>{nf(r.por_movilizar)}</b></dd>
        <dt>Meta de movilización</dt><dd>{movMeta != null ? nf(movMeta) : 'sin meta'}</dd>
      </dl>
      {falta > 0
        ? <div className="pm-alerta-mov">
            {seccion ? `La meta de movilización no alcanza: faltan ${nf(falta)}.`
              : `En ${nf(r.secciones_no_alcanza)} secciones la meta de movilización no alcanza (faltan ${nf(falta)}).`}
          </div>
        : movMeta != null && <div className="pm-ok-mov">La meta de movilización cubre lo que falta.</div>}
      <div className="pm-nota-ind">El voto duro es una referencia histórica, no voto asegurado.</div>
      {!seccion && mv.referencia?.anio && (
        <div className="pm-nota-ind">
          Referencia {mv.referencia.anio}: participación {pf(mv.referencia.participacion)}
          {mv.referencia.primer_lugar ? ` · primer lugar ${mv.referencia.primer_lugar.nombre} (${pf(mv.referencia.primer_lugar.pct)})` : ''}.
        </div>
      )}
    </div>
  );
}

export default function PanelMovilizacion({ ambito, seleccion, abierto, embebido }) {
  const [colapsado, setColapsado] = useState(false);
  const [gen, setGen] = useState(null);
  const [mv, setMv] = useState(null);
  const [detalle, setDetalle] = useState(null);   // semáforo + embudo de la sección
  const [mvSec, setMvSec] = useState(null);       // meta de votos de la sección

  useEffect(() => {
    let vivo = true;
    setGen(null); setMv(null);
    fetch(`${API}/movilizacion-metricas?ambito=${ambito}`, opcionesCampana())
      .then((r) => r.json()).then((m) => { if (vivo) setGen(m); }).catch(() => {});
    fetch(`${API}/movilizacion-votos?ambito=${ambito}`, opcionesCampana())
      .then((r) => r.json()).then((m) => { if (vivo && m.ok) setMv(m); }).catch(() => {});
    return () => { vivo = false; };
  }, [ambito]);

  useEffect(() => {
    if (!seleccion) { setDetalle(null); setMvSec(null); return undefined; }
    const { props } = seleccion;
    if (props.seccion_id == null) return undefined; // sólo reacciona a selección de sección
    let vivo = true;
    fetch(`${API}/movilizacion-seccion/${props.seccion_id}?ambito=${ambito}`, opcionesCampana())
      .then((r) => r.json()).then((d) => { if (vivo) setDetalle(d); }).catch(() => {});
    fetch(`${API}/movilizacion-votos?ambito=${ambito}&seccion_id=${props.seccion_id}`, opcionesCampana())
      .then((r) => r.json()).then((d) => { if (vivo && d.ok) setMvSec(d.seccion); }).catch(() => {});
    return () => { vivo = false; };
  }, [seleccion, ambito]);

  if (!abierto) return null;
  const sem = gen ? (SEM[gen.semaforo] || SEM.sin_meta) : null;
  const votaron = gen?.votaron ?? gen?.confirmados;

  const cuerpo = (
    <>
      <h3 className="pm-titulo">Movilización y defensa</h3>

      {gen && (
        <div className="pm-bloque">
          <div className="pm-mov-cifra">
            <div className="pm-mov-n">{nf(votaron)}</div>
            <div className="pm-mov-l">personas que ya votaron</div>
          </div>
          <div className="pm-semaforo">
            <span className="pm-sem-luz" style={{ background: sem.color }} />
            <div className="pm-sem-txt">
              <b>{gen.pct != null ? `${gen.pct}% de la meta de movilización` : 'Sin meta de movilización'}</b>
              <span>{sem.texto}</span>
            </div>
          </div>
          <Embudo e={gen.embudo} />
          <div className="pm-kpis">
            <Kpi valor={nf(gen.embudo?.pendientes_votar)} etiqueta="Contactadas que aún no votan" />
            <Kpi valor={nf(gen.faltan)} etiqueta="Faltan para la meta" />
            <Kpi valor={nf(gen.invalidos)} etiqueta="No válidos" />
          </div>
          <MetaVotos mv={mv} />
        </div>
      )}
      {!gen && <div className="pm-vacio">Cargando métricas…</div>}

      {detalle && (
        <div className="pm-bloque pm-detalle">
          <div className="pm-detalle-h">Sección {seleccion?.props?.seccion ?? ''}</div>
          <Embudo e={detalle.embudo} />
          {detalle.pct != null && (
            <div className="pm-cob-pct">{detalle.pct}% de la meta de movilización de la sección</div>
          )}
          {mvSec && <MetaVotos mv={mv} seccion={mvSec} />}
        </div>
      )}
    </>
  );

  if (embebido) return cuerpo;

  return (
    <aside className={`pm-root ${colapsado ? 'pm-col' : ''}`}>
      <button className="pm-tog" onClick={() => setColapsado((v) => !v)} title={colapsado ? 'Expandir' : 'Colapsar'}>
        {colapsado ? '‹' : '›'}
      </button>
      {!colapsado && <div className="pm-cont">{cuerpo}</div>}
    </aside>
  );
}

function Kpi({ valor, etiqueta }) {
  return (
    <div className="pm-kpi"><div className="pm-kpi-n">{valor}</div><div className="pm-kpi-l">{etiqueta}</div></div>
  );
}
