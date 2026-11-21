// Panel derecho de PROMOCIÓN DEL VOTO. Con `embebido` devuelve sólo su contenido (sin el aside),
// para vivir dentro del panel derecho unificado junto a la gráfica de categorías.
//
// Fase 6b: cada actividad se mide en su unidad (volantes, recorridos, diálogos efectivos…) contra
// la meta de Planeación. Indicadores:
//   · avance general = promedio del avance de cada actividad (máx. 100% por actividad)
//   · cobertura      = por sección, actividades ya realizadas / actividades con meta; la del
//                      ámbito es el promedio de las secciones
// Con un día elegido en el calendario, avance y cobertura son lo ACUMULADO a ese día y se
// agrega lo realizado ese día; brigadas y equipos son los activos ese día.
import { useState, useEffect, useCallback } from 'react';
import { opcionesCampana } from './campanaActiva.js';

const API = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/geoportal';
const nf = (v) => (v == null ? '—' : Number(v).toLocaleString('es-MX'));
const pf = (v) => (v == null ? '—' : `${Number(v).toLocaleString('es-MX', { maximumFractionDigits: 1 })}%`);
// Mismo semáforo que Planeación: completa · 50% o más · menos de 50% · sin meta.
const colorPct = (v) => (v == null ? '#b9b4ab' : v >= 100 ? '#2d7a3e' : v >= 50 ? '#c17817' : '#c8483d');
const fechaCorta = (f) => {
  if (!f) return '';
  const [a, m, d] = String(f).slice(0, 10).split('-');
  return `${d}/${m}/${a}`;
};

// Agrupa las actividades por categoría (propaganda, territorial, apoyos), en el orden recibido.
function porCategoria(lista) {
  const grupos = [];
  (lista || []).forEach((t) => {
    const clave = t.categoria || 'otras';
    let g = grupos.find((x) => x.clave === clave);
    if (!g) { g = { clave, nombre: t.categoria_nombre || 'Otras', items: [] }; grupos.push(g); }
    g.items.push(t);
  });
  return grupos;
}

// Avance de una actividad contra su meta, con su unidad. `conDia` agrega lo realizado el día elegido.
function BarraMeta({ t, conDia }) {
  const sinMeta = !(t.meta > 0);
  const av = sinMeta ? null : Number(t.avance);
  return (
    <div className="pm-barra">
      <div className="pm-barra-top">
        <span><i className="pm-punto" style={{ background: t.color }} />{t.nombre}</span>
        <b>{nf(t.realizado)}<span className="pm-barra-meta"> / {sinMeta ? 'sin meta' : nf(t.meta)}</span></b>
      </div>
      <div className="pm-barra-track">
        <div className="pm-barra-fill" style={{ width: `${sinMeta ? 0 : Math.min(100, av)}%`, background: colorPct(av) }} />
      </div>
      <div className="pm-barra-pie">
        <span>{t.unidad}{t.modo === 'total' ? ' · meta de campaña' : ''}</span>
        <span>
          {!sinMeta && <b style={{ color: colorPct(av) }}>{pf(av)}</b>}
          {conDia && <> · {nf(t.realizado_dia)} ese día</>}
        </span>
      </div>
    </div>
  );
}

function Indicador({ valor, etiqueta, ayuda }) {
  return (
    <div className="pm-ind" title={ayuda}>
      <div className="pm-ind-n" style={{ color: colorPct(valor) }}>{valor == null ? '—' : pf(valor)}</div>
      <div className="pm-ind-l">{etiqueta}</div>
      <div className="pm-ind-track"><div style={{ width: `${Math.min(100, valor || 0)}%`, background: colorPct(valor) }} /></div>
    </div>
  );
}

function Kpi({ valor, etiqueta }) {
  return (
    <div className="pm-kpi"><div className="pm-kpi-n">{valor}</div><div className="pm-kpi-l">{etiqueta}</div></div>
  );
}

// Estado de una actividad dentro de una sección: ✓ realizada / ✗ pendiente / no aplica / sin meta.
function FilaActividadSeccion({ a }) {
  const noAplica = a.meta === 0;
  const sinMeta = a.meta == null;
  const estado = noAplica ? 'na' : a.hecha ? 'si' : 'no';
  return (
    <div className={`pm-act pm-act-${estado}`}>
      <span className="pm-act-ico" aria-hidden="true">{noAplica ? '–' : a.hecha ? '✓' : '✗'}</span>
      <div className="pm-act-txt">
        <div className="pm-act-top">
          <span>{a.nombre}</span>
          <b>{noAplica ? 'No aplica' : sinMeta ? `${nf(a.realizado)} ${a.unidad}`
            : `${nf(a.realizado)} / ${nf(a.meta)}`}</b>
        </div>
        {!noAplica && (
          <div className="pm-act-pie">
            <span>{sinMeta ? 'sin meta' : a.unidad}{a.meta_propia ? ' · meta propia' : ''}</span>
            <span>
              {a.ultima_fecha ? `último: ${fechaCorta(a.ultima_fecha)}` : 'sin registros'}
              {!sinMeta && <> · <b style={{ color: colorPct(a.avance) }}>{pf(a.avance)}</b></>}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

// modo 'general' → métricas generales (avance, cobertura, KPIs, avance por actividad): panel "Panorama general".
// modo 'detalle' → calendario + detalle de lo seleccionado en el mapa (panel derecho).
export default function PanelPromocion({ ambito, seleccion, abierto, embebido, fecha, onFecha, modo = 'general' }) {
  const [colapsado, setColapsado] = useState(false);
  const [gen, setGen] = useState(null);
  const [detalle, setDetalle] = useState(null);
  const [carrusel, setCarrusel] = useState(null);
  const [fechas, setFechas] = useState([]);

  // Fechas disponibles de actividades (una vez).
  useEffect(() => {
    fetch(`${API}/promocion-fechas?ambito=${ambito}`, opcionesCampana())
      .then((r) => r.json()).then((d) => d.ok && setFechas(d.fechas || [])).catch(() => {});
  }, [ambito]);

  useEffect(() => {
    if (modo === 'detalle') return undefined; // el detalle no usa las métricas generales
    let vivo = true;
    setGen(null);
    const qf = fecha ? `&fecha=${fecha}` : '';
    fetch(`${API}/promocion-metricas?ambito=${ambito}${qf}`, opcionesCampana())
      .then((r) => r.json()).then((m) => { if (vivo) setGen(m); }).catch(() => {});
    return () => { vivo = false; };
  }, [ambito, fecha, modo]);

  useEffect(() => {
    if (!seleccion) { setDetalle(null); return undefined; }
    const { capaId, props } = seleccion;
    let vivo = true;
    if (capaId === 'promocion_puntos' && props.id != null) {
      fetch(`${API}/promocion-actividad/${props.id}`, opcionesCampana())
        .then((r) => r.json()).then((d) => { if (vivo) setDetalle({ tipo: 'actividad', data: d }); })
        .catch(() => {});
    } else if (props.seccion_id != null) {
      const qf = fecha ? `&fecha=${fecha}` : '';
      fetch(`${API}/promocion-seccion/${props.seccion_id}?ambito=${ambito}${qf}`, opcionesCampana())
        .then((r) => r.json()).then((d) => { if (vivo) setDetalle({ tipo: 'seccion', data: d }); })
        .catch(() => {});
    }
    return () => { vivo = false; };
  }, [seleccion, ambito, fecha]);

  const abrirCarrusel = useCallback((fotos, idx) => setCarrusel({ fotos, idx: idx || 0 }), []);
  const cerrarCarrusel = useCallback(() => setCarrusel(null), []);
  const mover = useCallback((d) => setCarrusel((c) =>
    c ? { ...c, idx: (c.idx + d + c.fotos.length) % c.fotos.length } : c), []);

  useEffect(() => {
    if (!carrusel) return undefined;
    const h = (e) => { if (e.key === 'Escape') cerrarCarrusel(); if (e.key === 'ArrowRight') mover(1); if (e.key === 'ArrowLeft') mover(-1); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [carrusel, cerrarCarrusel, mover]);

  if (!abierto) return null;

  const g = gen?.general || {};
  const sec = detalle?.tipo === 'seccion' ? detalle.data : null;
  const act = detalle?.tipo === 'actividad' ? detalle.data : null;

  const cuerpo = (
    <>
      {modo === 'general' && <h3 className="pm-titulo">Promoción del voto</h3>}
      {/* Calendario: afecta capas de actividades y secciones, y las métricas (como en brigadas) */}
      {onFecha && (
        <>
          <div className="bd-cal">
            <label>Día</label>
            <input type="date" value={fecha || ''}
              min={fechas[0] || undefined} max={fechas[fechas.length - 1] || undefined}
              onChange={(e) => onFecha(e.target.value || null)} />
            {fecha && <button className="bd-cal-x" onClick={() => onFecha(null)} title="Ver histórico">✕</button>}
          </div>
          <div className="bd-cal-nota">
            {fecha ? `Avance y cobertura acumulados al ${fechaCorta(fecha)}` : 'Mostrando histórico (toda la campaña)'}
          </div>
        </>
      )}
      {modo === 'general' && gen && !gen.error && (
        <div className="pm-bloque">
          <div className="pm-indic">
            <Indicador valor={gen.avance_general} etiqueta="Avance general"
              ayuda="Promedio del avance de cada actividad contra su meta (máximo 100% por actividad)" />
            <Indicador valor={gen.cobertura} etiqueta="Cobertura"
              ayuda="Por sección: actividades ya realizadas entre las que tienen meta, aunque no se haya cumplido la meta. Es el promedio de las secciones." />
          </div>
          <div className="pm-cob-pct">
            {g.secciones_con_meta
              ? <>{nf(g.secciones_completas)} de {nf(g.secciones_con_meta)} secciones con todas sus actividades · {nf(g.secciones_sin_actividad)} sin ninguna</>
              : 'Aún no hay metas por sección: se definen en Planeación.'}
          </div>
          <div className="pm-kpis">
            <Kpi valor={nf(gen.brigadas_activas)} etiqueta="Brigadas activas" />
            <Kpi valor={nf(gen.equipos_activos)} etiqueta="Equipos activos" />
            <Kpi valor={nf(gen.total_fotos)} etiqueta="Fotos subidas" />
            <Kpi valor={nf(gen.promedio_diario_equipo)} etiqueta="Acciones/día por equipo" />
          </div>
          <div className="pm-sub">
            {porCategoria(gen.avance_tipo).map((grupo) => (
              <div className="pm-cat" key={grupo.clave}>
                <div className="pm-sub-h">{grupo.nombre}</div>
                {grupo.items.map((t) => <BarraMeta key={t.id} t={t} conDia={!!fecha} />)}
              </div>
            ))}
          </div>
        </div>
      )}
      {modo === 'general' && !gen && <div className="pm-vacio">Cargando métricas…</div>}
      {modo === 'general' && gen?.error && <div className="pm-vacio">{gen.error}</div>}

      {modo === 'detalle' && sec && (
        <div className="pm-bloque pm-detalle">
          <div className="pm-detalle-h">
            Sección {sec.seccion}
            {sec.prioritaria && <span className="pm-prior">Prioritaria</span>}
          </div>
          <div className="pm-indic">
            <Indicador valor={sec.cobertura} etiqueta={`Cobertura · ${nf(sec.hechas)} de ${nf(sec.con_meta)} actividades`}
              ayuda="Actividades ya realizadas en la sección entre las que tienen meta" />
            <Indicador valor={sec.avance} etiqueta="Avance de metas"
              ayuda="Promedio del avance de cada actividad de la sección (máximo 100% por actividad)" />
          </div>
          {porCategoria(sec.actividades).map((grupo) => (
            <div className="pm-sub" key={grupo.clave}>
              <div className="pm-sub-h">{grupo.nombre}</div>
              {grupo.items.map((a) => <FilaActividadSeccion key={a.id} a={a} />)}
            </div>
          ))}
          <div className="pm-kpis">
            <Kpi valor={nf(sec.brigadas?.length)} etiqueta="Brigadas" />
            <Kpi valor={nf(sec.equipos?.length)} etiqueta="Equipos" />
            <Kpi valor={nf(sec.total_fotos)} etiqueta="Fotos" />
          </div>
          {sec.equipos?.length > 0 && (
            <div className="pm-lideres">Líder(es) de equipo: {sec.equipos.join(', ')}</div>
          )}
          {sec.brigadas?.length > 0 && (
            <div className="pm-lideres">Brigada(s): {sec.brigadas.join(', ')}</div>
          )}
        </div>
      )}

      {modo === 'detalle' && act && (
        <div className="pm-bloque pm-detalle">
          <div className="pm-detalle-h" style={{ color: act.color }}>{act.actividad}</div>
          <dl className="pm-dl">
            <dt>Tipo</dt><dd>{act.tipo || '—'}</dd>
            <dt>Sección</dt><dd>{act.seccion ?? '—'}</dd>
            <dt>Colonia</dt><dd>{act.colonia || '—'}</dd>
            <dt>Fecha</dt><dd>{act.fecha ? fechaCorta(act.fecha) : '—'} {act.hora ? String(act.hora).slice(0, 5) : ''}</dd>
            <dt>Líder de equipo</dt><dd>{act.lider_equipo || act.lider_brigada || '—'}</dd>
            {act.responsable && (<><dt>Responsable</dt><dd>{act.responsable}</dd></>)}
            {act.pide_cantidad && act.cantidad != null && (<><dt>Cantidad</dt><dd>{nf(act.cantidad)} {act.unidad}</dd></>)}
            {act.duracion_min != null && (<><dt>Duración</dt><dd>{nf(act.duracion_min)} min</dd></>)}
            {act.dato_extra === 'asistentes' && (<><dt>Asistentes</dt><dd>{act.asistentes != null ? nf(act.asistentes) : 'No registrado'}</dd></>)}
            {act.notas && (<><dt>Notas</dt><dd>{act.notas}</dd></>)}
          </dl>
          {act.fotos?.length > 0 && (
            <div className="pm-foto-wrap">
              <img className="pm-foto" src={act.fotos[0]} alt="Actividad"
                onClick={() => abrirCarrusel(act.fotos, 0)} />
              {act.fotos.length > 1 && (
                <div className="pm-foto-n" onClick={() => abrirCarrusel(act.fotos, 0)}>
                  +{act.fotos.length - 1} fotos
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </>
  );

  const modal = carrusel && (
    <div className="pm-modal" onClick={cerrarCarrusel}>
      <div className="pm-modal-in" onClick={(e) => e.stopPropagation()}>
        <button className="pm-modal-x" onClick={cerrarCarrusel}>✕</button>
        <button className="pm-modal-nav pm-prev" onClick={() => mover(-1)}>‹</button>
        <img className="pm-modal-img" src={carrusel.fotos[carrusel.idx]} alt={`Foto ${carrusel.idx + 1}`} />
        <button className="pm-modal-nav pm-next" onClick={() => mover(1)}>›</button>
        <div className="pm-modal-cont">{carrusel.idx + 1} / {carrusel.fotos.length}</div>
      </div>
    </div>
  );

  if (embebido) return <>{cuerpo}{modal}</>;

  return (
    <aside className={`pm-root ${colapsado ? 'pm-col' : ''}`}>
      <button className="pm-tog" onClick={() => setColapsado((v) => !v)} title={colapsado ? 'Expandir' : 'Colapsar'}>
        {colapsado ? '‹' : '›'}
      </button>
      {!colapsado && <div className="pm-cont">{cuerpo}</div>}
      {modal}
    </aside>
  );
}
