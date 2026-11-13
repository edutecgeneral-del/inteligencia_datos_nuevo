// Panel derecho de MOVILIZACIÓN Y DEFENSA DEL VOTO. Aparece cuando el grupo 'movilización'
// está expandido. Muestra el nº de votantes confirmados y un semáforo; al seleccionar una
// sección, su detalle. Con `embebido` devuelve sólo su contenido (sin el aside), para vivir
// dentro del panel derecho unificado junto a la gráfica de categorías.
import { useState, useEffect } from 'react';
import { opcionesCampana } from './campanaActiva.js';

const API = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/geoportal';
const nf = (v) => (v == null ? '—' : Number(v).toLocaleString('es-MX'));
const SEM = {
  verde:    { color: '#2e9e5b', texto: 'En meta (>80%)' },
  amarillo: { color: '#e0a52a', texto: 'Por alcanzar (50–80%)' },
  rojo:     { color: '#d14040', texto: 'Rezagado (<50%)' },
  sin_meta: { color: '#9a94ab', texto: 'Sin meta definida' },
};

export default function PanelMovilizacion({ ambito, seleccion, abierto, embebido }) {
  const [colapsado, setColapsado] = useState(false);
  const [gen, setGen] = useState(null);
  const [detalle, setDetalle] = useState(null); // { seccion, meta, confirmados, faltan, semaforo }

  useEffect(() => {
    let vivo = true;
    setGen(null);
    fetch(`${API}/movilizacion-metricas?ambito=${ambito}`, opcionesCampana())
      .then((r) => r.json()).then((m) => { if (vivo) setGen(m); }).catch(() => {});
    return () => { vivo = false; };
  }, [ambito]);

  useEffect(() => {
    if (!seleccion) { setDetalle(null); return; }
    const { props } = seleccion;
    if (props.seccion_id == null) return; // sólo reacciona a selección de sección
    let vivo = true;
    fetch(`${API}/movilizacion-seccion/${props.seccion_id}?ambito=${ambito}`, opcionesCampana())
      .then((r) => r.json()).then((d) => { if (vivo) setDetalle(d); }).catch(() => {});
    return () => { vivo = false; };
  }, [seleccion, ambito]);

  if (!abierto) return null;
  const sem = gen ? (SEM[gen.semaforo] || SEM.sin_meta) : null;

  const cuerpo = (
    <>
      <h3 className="pm-titulo">Movilización y defensa</h3>

      {gen && (
        <div className="pm-bloque">
          <div className="pm-mov-cifra">
            <div className="pm-mov-n">{nf(gen.confirmados)}</div>
            <div className="pm-mov-l">votantes confirmados para votar</div>
          </div>
          <div className="pm-semaforo">
            <span className="pm-sem-luz" style={{ background: sem.color }} />
            <div className="pm-sem-txt">
              <b>{gen.pct != null ? `${gen.pct}% de la meta` : 'Sin meta'}</b>
              <span>{sem.texto}</span>
            </div>
          </div>
          <div className="pm-kpis">
            <Kpi valor={nf(gen.contactados)} etiqueta="Contactados" />
            <Kpi valor={nf(gen.transportados)} etiqueta="Transportados" />
            <Kpi valor={nf(gen.confirmados)} etiqueta="Confirmados" />
          </div>
          <div className="pm-kpis">
            <Kpi valor={nf(gen.meta)} etiqueta="Meta" />
            <Kpi valor={nf(gen.faltan)} etiqueta="Faltan" />
            <Kpi valor={nf(gen.invalidos)} etiqueta="Inválidos" />
          </div>
        </div>
      )}
      {!gen && <div className="pm-vacio">Cargando métricas…</div>}

      {detalle && (
        <div className="pm-bloque pm-detalle">
          <div className="pm-detalle-h">Sección {detalle.confirmados != null ? '' : ''}{seleccion?.props?.seccion ?? ''}</div>
          <div className="pm-kpis">
            <Kpi valor={nf(detalle.confirmados)} etiqueta="Confirmados" />
            <Kpi valor={nf(detalle.meta)} etiqueta="Meta" />
            <Kpi valor={nf(detalle.faltan)} etiqueta="Faltan" />
          </div>
          {detalle.pct != null && (
            <div className="pm-cob-pct">{detalle.pct}% de la meta de la sección</div>
          )}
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
