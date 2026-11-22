// Panel derecho de MOVILIZACIÓN Y DEFENSA DEL VOTO. Aparece cuando el grupo 'movilización'
// está expandido. Con `embebido` devuelve sólo su contenido (sin el aside), para vivir
// dentro del panel derecho unificado junto a la gráfica de categorías.
//
// Fase 6c: una persona = un registro que avanza (contactado → transportado opcional → votó).
//   · Embudo contra la meta de movilización: contactadas (todas), transportadas, votaron.
//   · Meta de votos (la define el admin en Planeación): voto duro INDICATIVO (no es voto
//     asegurado), lo que debe aportar la movilización y en cuántas secciones no alcanza.
// Fase 7b: incidencias de la jornada (semáforo de gravedad que elige quien reporta), con la
// lista de la campaña o de la casilla elegida en el mapa, y «Marcar atendida» para quien edita.
import { useState, useEffect, useCallback } from 'react';
import { opcionesCampana } from './campanaActiva.js';
import { GRAVEDAD_INCIDENCIA } from './registroCapas.js';

const API = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/geoportal';
const API_DEF = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/defensa';
const ORIGEN = (import.meta.env.VITE_API_URL || 'http://localhost:3001').replace(/\/api.*$/, '');
const urlFoto = (u) => (String(u || '').startsWith('/') ? ORIGEN + u : u);
const horaCorta = (t) => (t ? new Date(t).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : '');
const etiquetaCasilla = (clave) => { const m = String(clave || '').match(/^\d+-0*(\d+)-(.+)$/); return m ? `${m[1]} ${m[2]}` : clave; };

// ───────────── Conteo rápido (7c): avance de actas, votos por contendiente y verificación ─────────────
const ESTADO_ACTA = { capturada: 'Por verificar', verificada: 'Verificada', con_inconsistencia: 'Con inconsistencia' };
const INCONSISTENCIA = { suma: 'La suma no cuadra con el total', excede_ln: 'Más votos que lista nominal' };

// Número del acta: se muestra o, al corregir, se edita (fuera del modal para no perder el foco).
function NumActa({ editando, valor, base, etiqueta, onCambio }) {
  if (!editando) return <b>{nf(base)}</b>;
  return <input className="pm-va-in" inputMode="numeric" value={valor} aria-label={`Corregir ${etiqueta}`}
    onChange={(e) => onCambio(e.target.value.replace(/\D/g, '').slice(0, 4))} />;
}

function VerificarActa({ id, onCerrar, onCambio }) {
  const [a, setA] = useState(null);
  const [puede, setPuede] = useState(false);
  const [editar, setEditar] = useState(null);     // { votos:{id:n}, no_registrados, nulos, total_acta }
  const [nota, setNota] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  useEffect(() => {
    fetch(`${API_DEF}/actas/${id}`, opcionesCampana()).then((r) => r.json())
      .then((x) => { if (x.ok) { setA(x.acta); setPuede(x.puede_verificar); setNota(x.acta.nota || ''); } else setError(x.error || 'No se pudo cargar'); })
      .catch(() => setError('Sin conexión'));
  }, [id]);
  useEffect(() => {
    const t = (e) => { if (e.key === 'Escape') onCerrar(); };
    window.addEventListener('keydown', t); return () => window.removeEventListener('keydown', t);
  }, [onCerrar]);

  const guardar = async (estado) => {
    setOcupado(true); setError('');
    try {
      const cuerpo = { estado, nota: nota.trim() || null, ...(editar ? { correccion: editar } : {}) };
      const r = await fetch(`${API_DEF}/actas/${id}/verificar`, opcionesCampana({
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }));
      const x = await r.json();
      if (!x.ok) { setError(x.error || 'No se pudo guardar'); return; }
      onCambio(); onCerrar();
    } catch { setError('Sin conexión'); } finally { setOcupado(false); }
  };
  const cambiar = (campo, opId, v) => setEditar((e) => (opId != null ? { ...e, votos: { ...e.votos, [opId]: v } } : { ...e, [campo]: v }));
  const num = (campo, opId, base, etiqueta) => (
    <NumActa editando={!!editar} base={base} etiqueta={etiqueta}
      valor={editar ? (opId != null ? editar.votos[opId] : editar[campo]) : ''}
      onCambio={(v) => cambiar(campo, opId, v)} />
  );

  return (
    <div className="pm-va-velo" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <div className="pm-va" role="dialog" aria-modal="true" aria-label="Verificar acta">
        <div className="pm-va-cab">
          <h3>Acta · casilla {a ? etiquetaCasilla(a.casilla) : ''}</h3>
          <button className="pm-va-x" onClick={onCerrar} aria-label="Cerrar">×</button>
        </div>
        {!a && !error && <div className="pm-vacio">Cargando…</div>}
        {error && <div className="pm-alerta-mov">{error}</div>}
        {a && (
          <div className="pm-va-cuerpo">
            <div className="pm-va-fotos">
              {a.fotos?.length ? a.fotos.map((f, i) => (
                <a key={i} href={urlFoto(f)} target="_blank" rel="noopener noreferrer"><img src={urlFoto(f)} alt={`Foto del acta ${i + 1}`} /></a>
              )) : <div className="pm-vacio">Sin foto</div>}
            </div>
            <div className="pm-va-datos">
              <div className="pm-inc-meta" style={{ margin: 0 }}>
                {a.ubicacion || ''} · capturó {a.capturista || '—'} a las {horaCorta(a.capturada_en)} · {ESTADO_ACTA[a.estado]}{a.corregida ? ' · corregida' : ''}
              </div>
              {a.inconsistencias?.length > 0 && (
                <div className="pm-va-inc">{a.inconsistencias.map((k) => <span key={k}>⚠ {INCONSISTENCIA[k] || k}</span>)}</div>
              )}
              <table className="pm-va-tabla">
                <tbody>
                  {a.opciones.map((o) => (
                    <tr key={o.id}><td>{o.etiqueta}</td><td className="pm-va-cont">{o.contendiente}</td><td>{num(null, o.id, o.votos, o.etiqueta)}</td></tr>
                  ))}
                  <tr><td colSpan={2}>Candidaturas no registradas</td><td>{num("no_registrados", null, a.no_registrados, "candidaturas no registradas")}</td></tr>
                  <tr><td colSpan={2}>Votos nulos</td><td>{num("nulos", null, a.nulos, "votos nulos")}</td></tr>
                  {!editar && <tr className="pm-va-suma"><td colSpan={2}>Suma</td><td><b>{nf(a.suma)}</b></td></tr>}
                  <tr className="pm-va-suma"><td colSpan={2}>Total del acta</td><td>{num("total_acta", null, a.total_acta, "total del acta")}</td></tr>
                  <tr><td colSpan={2}>Lista nominal</td><td>{nf(a.lista_nominal)}</td></tr>
                </tbody>
              </table>
              {puede && (
                <>
                  <input className="pm-va-nota" placeholder="Nota (obligatoria si tiene inconsistencia)" aria-label="Nota de verificación"
                    maxLength={500} value={nota} onChange={(e) => setNota(e.target.value)} />
                  <div className="pm-va-btns">
                    {!editar
                      ? <button className="pm-va-sec" onClick={() => setEditar({ votos: Object.fromEntries(a.opciones.map((o) => [o.id, String(o.votos)])),
                          no_registrados: String(a.no_registrados), nulos: String(a.nulos), total_acta: String(a.total_acta) })}>Corregir números</button>
                      : <button className="pm-va-sec" onClick={() => setEditar(null)}>Descartar corrección</button>}
                    <button className="pm-va-mal" disabled={ocupado} onClick={() => guardar('con_inconsistencia')}>Con inconsistencia</button>
                    <button className="pm-va-ok" disabled={ocupado} onClick={() => guardar('verificada')}>Verificada</button>
                  </div>
                </>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function ConteoRapido({ seleccion }) {
  const [d, setD] = useState(null);
  const [abierta, setAbierta] = useState(null);
  const cargar = useCallback(() => fetch(`${API_DEF}/actas`, opcionesCampana())
    .then((r) => r.json()).then((x) => { if (x.ok) setD(x); }).catch(() => {}), []);
  useEffect(() => { cargar(); const t = setInterval(cargar, 60000); return () => clearInterval(t); }, [cargar]);
  const actaSel = seleccion?.capaId === 'defensa_actas' ? seleccion.props?.acta_id : null;
  if (!d) return null;
  const r = d.resumen || {};
  const porRevisar = (d.actas || []).filter((a) => a.estado === 'capturada');
  return (
    <div className="pm-sub pm-conteo">
      <div className="pm-sub-h">Conteo rápido <span className="pm-indicativo">preliminar</span>{d.simulacro && <span className="pm-sim">simulacro</span>}</div>
      {!r.boleta ? <div className="pm-vacio">Sin boleta. El admin la configura en Planeación → Defensa del voto.</div> : (
        <>
          <div className="pm-barra">
            <div className="pm-barra-top"><span>Actas capturadas</span><b>{nf(r.capturadas)}<span className="pm-barra-meta"> / {nf(r.casillas)}</span></b></div>
            <div className="pm-barra-track"><div className="pm-barra-fill" style={{ width: `${Math.min(100, r.pct_actas || 0)}%`, background: '#5b8def' }} /></div>
            <div className="pm-barra-pie"><span>{nf(r.verificadas)} verificadas · {nf(r.por_verificar)} por verificar · {nf(r.con_inconsistencia)} con inconsistencia</span><b>{pf(r.pct_actas)}</b></div>
          </div>
          {r.capturadas > 0 && (
            <div className="pm-conteo-cont">
              {(d.contendientes || []).map((c) => (
                <div key={c.id} className={'pm-conteo-fila' + (c.es_propio ? ' propio' : '')}>
                  <div className="pm-barra-top"><span><i className="pm-punto" style={{ background: c.color || '#5B6B7A' }} />{c.nombre}</span>
                    <b>{nf(c.votos)} <span className="pm-barra-meta">{pf(c.pct)}</span></b></div>
                  <div className="pm-barra-track"><div className="pm-barra-fill" style={{ width: `${Math.min(100, c.pct || 0)}%`, background: c.color || '#5B6B7A' }} /></div>
                </div>
              ))}
              <div className="pm-nota-ind">
                Ventaja del primer lugar: {nf(r.ventaja)} votos · nulos {nf(r.nulos)} · no registrados {nf(r.no_registrados)}
                {r.participacion != null ? ` · participación ${pf(r.participacion)} en las casillas capturadas` : ''}.
                Porcentajes sobre los votos emitidos de las actas capturadas.
              </div>
            </div>
          )}
          {actaSel && <button className="pm-inc-mas" onClick={() => setAbierta(actaSel)}>Ver el acta de la casilla elegida</button>}
          {porRevisar.length > 0 && (
            <div className="pm-inc-lista" style={{ marginTop: 8 }}>
              {porRevisar.slice(0, 8).map((a) => (
                <div className="pm-inc-item" key={a.id}>
                  <div className="pm-inc-top"><i style={{ background: a.inconsistencias?.length ? '#e0a52a' : '#5b8def' }} />
                    <b>Casilla {etiquetaCasilla(a.casilla)} · total {nf(a.total)}</b></div>
                  {a.inconsistencias?.length > 0 && <div className="pm-inc-meta">⚠ {a.inconsistencias.map((k) => INCONSISTENCIA[k] || k).join(' · ')}</div>}
                  <button className="pm-inc-btn" onClick={() => setAbierta(a.id)}>Revisar</button>
                </div>
              ))}
              {porRevisar.length > 8 && <div className="pm-inc-res">y {porRevisar.length - 8} más por verificar</div>}
            </div>
          )}
        </>
      )}
      {abierta && <VerificarActa id={abierta} onCerrar={() => setAbierta(null)} onCambio={cargar} />}
    </div>
  );
}

// Incidencias de la jornada: semáforo de abiertas y lista (la más grave y abierta primero).
function Incidencias({ seleccion }) {
  const casilla = seleccion?.capaId === 'defensa_incidencias' ? seleccion.props?.casilla : null;
  const [d, setD] = useState(null);
  const [verTodas, setVerTodas] = useState(false);
  const [atendiendo, setAtendiendo] = useState(null);   // { id, nota }
  const [error, setError] = useState('');

  const cargar = useCallback(() => {
    const q = casilla ? `?casilla=${encodeURIComponent(casilla)}` : '';
    return fetch(`${API_DEF}/incidencias${q}`, opcionesCampana())
      .then((r) => r.json()).then((x) => { if (x.ok) setD(x); }).catch(() => {});
  }, [casilla]);

  useEffect(() => {
    setD(null); setVerTodas(false); cargar();
    const t = setInterval(cargar, 60000);   // el día de la jornada se actualiza solo cada minuto
    return () => clearInterval(t);
  }, [cargar]);

  const atender = async () => {
    setError('');
    try {
      const r = await fetch(`${API_DEF}/incidencias/${atendiendo.id}/atender`, opcionesCampana({
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ nota: atendiendo.nota || null }),
      }));
      const x = await r.json();
      if (!x.ok) { setError(x.error || 'No se pudo actualizar'); return; }
      setAtendiendo(null); cargar();
    } catch { setError('Sin conexión'); }
  };

  if (!d) return null;
  const r = d.resumen || {};
  const lista = d.incidencias || [];
  const visibles = verTodas ? lista : lista.slice(0, 6);
  return (
    <div className="pm-sub pm-inc">
      <div className="pm-sub-h">Incidencias de la jornada{casilla ? ` · casilla ${etiquetaCasilla(casilla)}` : ''}{d.simulacro && <span className="pm-sim">simulacro</span>}</div>
      {!r.total ? <div className="pm-vacio">{casilla ? 'Sin incidencias en esta casilla.' : 'Sin incidencias reportadas.'}</div> : (
        <>
          <div className="pm-inc-sem">
            {['rojo', 'amarillo', 'verde'].map((g) => (
              <div className="pm-inc-luz" key={g} title={GRAVEDAD_INCIDENCIA[g].etiqueta}>
                <i style={{ background: GRAVEDAD_INCIDENCIA[g].color }} /><b>{r[g] ?? 0}</b>
              </div>
            ))}
            <div className="pm-inc-res">abiertas por gravedad<br />{r.atendidas} atendidas · {r.total} en total{!casilla ? ` · ${r.casillas} casillas` : ''}</div>
          </div>
          <div className="pm-inc-lista">
            {visibles.map((i) => (
              <div className={'pm-inc-item' + (i.estado === 'atendida' ? ' atendida' : '')} key={i.id}>
                <div className="pm-inc-top">
                  <i style={{ background: GRAVEDAD_INCIDENCIA[i.estado === 'atendida' ? 'atendida' : i.gravedad]?.color }} />
                  <b>{i.tipo === 'otra' ? i.otro_texto : i.tipo_nombre}</b>
                </div>
                <div className="pm-inc-meta">
                  Casilla {etiquetaCasilla(i.casilla)} · {horaCorta(i.ocurrida_en)}{i.capturista ? ` · ${i.capturista}` : ''}
                  {i.estado === 'atendida' && ' · atendida'}
                </div>
                {i.descripcion && <div className="pm-inc-desc">{i.descripcion}</div>}
                {i.nota_atencion && <div className="pm-inc-nota">Atención: {i.nota_atencion}</div>}
                {i.fotos?.length > 0 && (
                  <div className="pm-inc-fotos">
                    {i.fotos.map((f, k) => (
                      <a key={k} href={urlFoto(f)} target="_blank" rel="noopener noreferrer"><img src={urlFoto(f)} alt={`Foto ${k + 1}`} /></a>
                    ))}
                  </div>
                )}
                {d.puede_atender && i.estado === 'abierta' && (atendiendo?.id === i.id ? (
                  <div className="pm-inc-atender">
                    <input placeholder="Nota (opcional)" aria-label="Nota de atención" maxLength={500}
                      value={atendiendo.nota} onChange={(e) => setAtendiendo({ ...atendiendo, nota: e.target.value })} />
                    <button onClick={atender}>Guardar</button>
                    <button className="pm-inc-x" onClick={() => setAtendiendo(null)}>Cancelar</button>
                  </div>
                ) : (
                  <button className="pm-inc-btn" onClick={() => { setError(''); setAtendiendo({ id: i.id, nota: '' }); }}>Marcar atendida</button>
                ))}
              </div>
            ))}
          </div>
          {error && <div className="pm-alerta-mov">{error}</div>}
          {lista.length > 6 && (
            <button className="pm-inc-mas" onClick={() => setVerTodas((v) => !v)}>
              {verTodas ? 'Ver menos' : `Ver todas (${lista.length})`}
            </button>
          )}
        </>
      )}
    </div>
  );
}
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

      <div className="pm-bloque"><ConteoRapido seleccion={seleccion} /></div>
      <div className="pm-bloque"><Incidencias seleccion={seleccion} /></div>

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
