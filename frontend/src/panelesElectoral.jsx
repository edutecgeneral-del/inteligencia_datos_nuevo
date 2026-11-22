// panelesElectoral.jsx
// Los 5 subpaneles del Análisis Electoral, con datos reales y polígonos reales.
// Cada panel replica su versión del mockup aprobado. Rótulos desde config.
// Sin años fijos: los años salen de config.anios (las elecciones analizadas del cargo de la
// campaña) y config.anios_participacion; las llaves por año son pct_AAAA, margen_AAAA, part_*_AAAA.

import { useState, useMemo } from 'react';
import {
  ScatterChart, Scatter, XAxis, YAxis, CartesianGrid, Tooltip as RTooltip,
  ReferenceLine, Cell, ResponsiveContainer, LineChart, Line, Legend
} from 'recharts';
import { useSeccionesMap } from './useSeccionesMap';
import { BuscadorSeccion, ToggleRango, MapCtl, useTema } from './controlesElectoral';

/* ---- helpers de color (compartidos, leen tokens del scope del panel) ---- */
const RL = [[43,95,176],[130,160,205],[232,224,208],[200,120,110],[157,28,46]];
const RG = [[209,64,64],[224,165,42],[46,158,91]];
function ramp(t, stops) {
  t = Math.max(0, Math.min(1, t));
  const seg = t * (stops.length - 1), i = Math.floor(seg), f = seg - i;
  const a = stops[i], b = stops[Math.min(i + 1, stops.length - 1)];
  return `rgb(${Math.round(a[0]+(b[0]-a[0])*f)},${Math.round(a[1]+(b[1]-a[1])*f)},${Math.round(a[2]+(b[2]-a[2])*f)})`;
}
const leal = v => ramp((v - 15) / 70, RL);
const rgSem = b => ramp((b + 15) / 30, RG);
function pc(n) { const el = document.querySelector('.panel-electoral'); return el ? getComputedStyle(el).getPropertyValue(n).trim() : ''; }
function dirVol(v) { return v > 5 ? 'crecio' : v < -5 ? 'perdio' : 'mantuvo'; }
function dirColor(d) { return d === 'crecio' ? pc('--sem-alto') : d === 'perdio' ? pc('--sem-bajo') : pc('--estable'); }
const CLAS_SEM = { duro: '--sem-alto', blando: '--sem-med', oposicion: '--sem-bajo' };
const CN = { duro: 'Voto duro', blando: 'Voto blando', oposicion: 'Oposición', sin_datos: 'Sin datos' };
function clasColor(c) { return pc(CLAS_SEM[c] || '--estable'); }
const gradientCss = stops => `linear-gradient(90deg,${stops.map((c,i)=>`rgb(${c.join(',')}) ${i/(stops.length-1)*100}%`).join(',')})`;
const num = v => (v === null || v === undefined ? null : Number(v));

/* ================= PANEL 01 · LEALTAD ================= */
export function PanelLealtad({ geo, secList, cfg, bloque, termino, nombreEleccion, anios }) {
  const tema = useTema();
  const [anio, setAnio] = useState(anios[anios.length - 1]);
  const [secHi, setSecHi] = useState(null);
  const [gsOn, setGsOn] = useState(false);
  const [gsMin, setGsMin] = useState(15);
  const campoPct = `pct_${anio}`;

  const styleFn = (p) => {
    const v = num(p[campoPct]);
    const sel = secHi && p.seccion === secHi;
    const pass = (!secHi || sel) && (!gsOn || (v != null && v >= gsMin));
    return {
      fillColor: v == null ? '#bbb' : leal(v),
      weight: sel ? 3 : 0.7,
      color: sel ? pc('--guinda') : pc('--poly-line'),
      fillOpacity: pass ? 0.85 : 0.12,
    };
  };
  const tooltipFn = (p) => `<div class="s">SECCIÓN ${p.seccion}</div>` +
    anios.map((y) => `<div class="r"><span>${y}</span><b>${fmtPct(p['pct_' + y])}</b></div>`).join('');

  const { elRef } = useSeccionesMap({ geo, tema, styleFn, tooltipFn, deps: [anio, secHi, gsOn, gsMin, tema] });

  // resumen municipal por año (promedio de pct)
  const prom = useMemo(() => promedioPct(secList, anios), [secList, anios]);
  const actual = prom[anio];

  return (
    <div className="panel on">
      <div className="phead"><h2>Mapa de lealtad partidista</h2>
        <p>Porcentaje de voto que obtuvo <b>{bloque}</b> en cada sección, en cada elección de {nombreEleccion}. Colores cálidos donde el partido es más fuerte; fríos donde es más débil. Cambia el año para ver cómo se movió el territorio.</p></div>
      <div className="grid">
        <div className="card map"><div ref={elRef} className="mapbox" />
          <div className="mapstack">
            <MapCtl title="Leyenda">
              <h4>Año de elección</h4>
              <div className="yr">
                {anios.map(y => (
                  <button key={y} className={anio===y?'on':''} onClick={()=>setAnio(y)}>{y}</button>
                ))}
              </div>
              <h4 style={{marginTop:14}}>Voto del partido enfocado</h4>
              <div className="lg-grad" style={{ background: gradientCss(RL) }} />
              <div className="lg-lbl"><span>15%</span><span>50%</span><span>85%</span></div>
              <div className="note">Cada polígono es una sección. Pasa el cursor para ver todos los años.</div>
            </MapCtl>
            <MapCtl title="Buscar sección">
              <BuscadorSeccion secciones={secList}
                colorFn={s => s[campoPct]!=null ? leal(num(s[campoPct])) : '#bbb'}
                metaFn={s => fmtPct(s[campoPct])}
                onPick={setSecHi} />
              <div className="note">Escribe un número para resaltar esa sección en el mapa.</div>
              <ToggleRango label="Mínimo a mostrar" min={15} max={85} value={gsMin}
                on={gsOn} setOn={setGsOn} onChange={setGsMin} fmt={v=>v+'%'}
                note="Recorre para ocultar las secciones por debajo del valor." />
            </MapCtl>
          </div>
        </div>
        <div className="side">
          <div className="stat"><h3>Voto del partido enfocado · {elArt(termino)}</h3>
            <div className="big">{actual != null ? actual.toFixed(1) : '—'}<small>%</small></div>
            <div className="big-lbl">de los votos válidos en {anio}</div>
            <TrendLealtad prom={prom} anio={anio} anios={anios} />
          </div>
          <div className="stat"><h3>Cómo evolucionó, elección por elección</h3>
            <EvoLealtad prom={prom} anios={anios} />
          </div>
        </div>
      </div>
    </div>
  );
}

function TrendLealtad({ prom, anio, anios }) {
  const i = anios.indexOf(anio);
  if (i <= 0) return null;
  const anterior = anios[i - 1];
  const prev = prom[anterior];
  const cur = prom[anio];
  if (prev == null || cur == null) return null;
  const d = +(cur - prev).toFixed(1);
  const up = d >= 0;
  return <div className={'trend ' + (up ? 'up' : 'down')}>{up ? '▲ subió ' : '▼ bajó '}{Math.abs(d)} pts desde {anterior}</div>;
}
function EvoLealtad({ prom, anios }) {
  const years = anios;
  const vals = years.map(y => prom[y]).filter(v => v != null);
  const maxV = Math.max(...vals), minV = Math.min(...vals);
  const color = v => v === maxV ? pc('--sem-alto') : v === minV ? pc('--sem-bajo') : pc('--sem-med');
  return (
    <>
      <div className="evo">
        {years.map(y => {
          const v = prom[y];
          return (
            <div className="evo-row" key={y}>
              <span className="evo-yr">{y}</span>
              <div className="evo-track"><i style={{ width: (v!=null?v:0)+'%', background: v!=null?color(v):'#ccc' }} /></div>
              <span className="evo-val">{v != null ? v.toFixed(1)+'%' : '—'}</span>
            </div>
          );
        })}
      </div>
      <div className="evo-leg">
        <span><i style={{background:'var(--sem-alto)'}} />Más alto</span>
        <span><i style={{background:'var(--sem-med)'}} />Medio</span>
        <span><i style={{background:'var(--sem-bajo)'}} />Más bajo</span>
      </div>
    </>
  );
}

/* ================= PANEL 02 · VOLATILIDAD ================= */
export function PanelVolatilidad({ geo, secList, bloque, termino, anioU, anioA }) {
  // Margen de la última elección y de la anterior (llaves genéricas; si no, las del año).
  const mU = (s) => s.margen_ultimo !== undefined ? s.margen_ultimo : s['margen_' + anioU];
  const mA = (s) => s.margen_anterior !== undefined ? s.margen_anterior : s['margen_' + anioA];
  const tema = useTema();
  const [filtro, setFiltro] = useState('todas'); // todas|crecio|perdio|mantuvo
  const [volSec, setVolSec] = useState(null);

  const puntos = useMemo(() => secList
    .filter(s => mA(s) != null && mU(s) != null)
    .map(s => ({ x: num(mA(s)), y: num(mU(s)), vol: num(s.volatilidad), sec: Number(s.seccion), dir: dirVol(num(s.volatilidad)) })),
    [secList, anioU, anioA]);
  const dataScatter = puntos.filter(d => (filtro==='todas'||d.dir===filtro) && (!volSec||d.sec===volSec));

  const movPromedio = useMemo(() => {
    const vols = puntos.map(p => p.vol).filter(v => v != null);
    return vols.length ? +(vols.reduce((a,b)=>a+b,0)/vols.length).toFixed(1) : null;
  }, [puntos]);

  const filtradas = useMemo(() => secList
    .filter(s => s.volatilidad != null)
    .sort((a,b) => Math.abs(num(b.volatilidad)) - Math.abs(num(a.volatilidad))),
    [secList]);

  const tituloLista = { todas:'Todas las secciones', crecio:'Secciones donde creció', perdio:'Secciones donde perdió', mantuvo:'Secciones que se mantuvieron' }[filtro];

  const Tip = ({ active, payload }) => {
    if (!active || !payload || !payload.length) return null;
    const d = payload[0].payload;
    return (
      <div style={{ background:'#fff', border:'1px solid '+pc('--border-strong'), borderRadius:8, padding:'10px 12px', fontSize:12, color:'#2a2a33' }}>
        <div style={{ fontFamily:'JetBrains Mono', fontWeight:600, color:'#9d1c2e', marginBottom:6 }}>SECCIÓN {d.sec}</div>
        <div>Margen {anioA}: {d.x>0?'+':''}{d.x}</div>
        <div>Margen {anioU}: {d.y>0?'+':''}{d.y}</div>
        <div style={{ marginTop:4, fontWeight:600 }}>{d.dir==='crecio'?'▲ creció '+d.vol:d.dir==='perdio'?'▼ perdió '+Math.abs(d.vol):'se mantuvo'}</div>
      </div>
    );
  };

  return (
    <div className="panel on">
      <div className="phead"><h2>Volatilidad electoral</h2>
        <p>Cada punto es una sección. El eje horizontal muestra qué tan holgado fue el triunfo (o la derrota) del <b>partido enfocado</b> en <b>{anioA ?? '—'}</b>, el vertical en <b>{anioU ?? '—'}</b>. El color indica si <b>{bloque}</b> <b style={{color:'var(--sem-alto)'}}>creció</b>, <b style={{color:'var(--sem-bajo)'}}>perdió</b> terreno o <b style={{color:'var(--estable)'}}>se mantuvo</b>.</p></div>
      <div className="grid">
        <div className="card"><div className="chartbox"><div style={{height:540}}>
          <ResponsiveContainer width="100%" height={540}>
            <ScatterChart margin={{ top:20, right:24, bottom:44, left:14 }}>
              <CartesianGrid stroke={pc('--border')} />
              <XAxis type="number" dataKey="x" domain={[-70,90]} tick={{ fill:pc('--ink-3'), fontSize:11 }}
                     label={{ value:`Margen de victoria ${anioA ?? ''} (puntos)`, position:'bottom', fill:pc('--ink-3'), fontSize:12 }} />
              <YAxis type="number" dataKey="y" domain={[-70,90]} tick={{ fill:pc('--ink-3'), fontSize:11 }}
                     label={{ value:`Margen ${anioU ?? ''}`, angle:-90, position:'left', fill:pc('--ink-3'), fontSize:12 }} />
              <ReferenceLine segment={[{x:-70,y:-70},{x:90,y:90}]} stroke={pc('--ink-3')} strokeDasharray="6 4" />
              <RTooltip cursor={{ strokeDasharray:'3 3' }} content={<Tip />} />
              <Scatter data={dataScatter}>
                {dataScatter.map((d,i) => <Cell key={i} fill={dirColor(d.dir)} fillOpacity={0.85} />)}
              </Scatter>
            </ScatterChart>
          </ResponsiveContainer>
        </div></div></div>
        <div className="side">
          <div className="stat"><h3>Movimiento promedio {anioA ?? '—'} → {anioU ?? '—'}</h3>
            <div className="big">{movPromedio!=null?(movPromedio>0?'+':'')+movPromedio:'—'}<small> pts</small></div>
            <div className="big-lbl">a favor del partido enfocado, en {elArt(termino)}</div></div>
          <div className="stat"><h3>Cómo leer el gráfico</h3>
            <div className="chips">
              <div className="chip"><span className="sw" style={{background:'var(--sem-alto)'}} /><span className="lb">El partido creció</span></div>
              <div className="chip"><span className="sw" style={{background:'var(--sem-bajo)'}} /><span className="lb">El partido perdió</span></div>
              <div className="chip"><span className="sw" style={{background:'var(--estable)'}} /><span className="lb">Se mantuvo (±5 pts)</span></div>
            </div>
            <p style={{fontSize:12,color:'var(--ink-3)',lineHeight:1.6,marginTop:12}}>Sobre la diagonal el voto no cambió. Arriba el partido creció; abajo perdió terreno.</p></div>
          <div className="stat"><h3>{tituloLista}</h3>
            <div className="filterbar">
              <button className={'fbtn'+(filtro==='todas'?' on':'')} onClick={()=>setFiltro('todas')}>Todas</button>
              <button className={'fbtn'+(filtro==='crecio'?' on':'')} onClick={()=>setFiltro('crecio')}><span className="fd" style={{background:'var(--sem-alto)'}} />Creció</button>
              <button className={'fbtn'+(filtro==='perdio'?' on':'')} onClick={()=>setFiltro('perdio')}><span className="fd" style={{background:'var(--sem-bajo)'}} />Perdió</button>
              <button className={'fbtn'+(filtro==='mantuvo'?' on':'')} onClick={()=>setFiltro('mantuvo')}><span className="fd" style={{background:'var(--estable)'}} />Se mantuvo</button>
            </div>
            <div style={{marginBottom:12}}>
              <BuscadorSeccion secciones={secList} placeholder="Buscar Nº sección"
                colorFn={s => s.volatilidad!=null ? dirColor(dirVol(num(s.volatilidad))) : '#bbb'}
                metaFn={s => s.volatilidad!=null ? (num(s.volatilidad)>0?'+':'')+num(s.volatilidad) : '—'}
                onPick={setVolSec} />
            </div>
            <div style={{maxHeight:300,overflow:'auto'}}>
              <table className="tbl"><thead><tr><th>Sección</th><th>{anioA}</th><th>{anioU}</th><th>Cambio</th></tr></thead>
                <tbody>
                  {filtradas.map(s => {
                    const d = dirVol(num(s.volatilidad));
                    const show = (filtro==='todas'||d===filtro) && (!volSec||Number(s.seccion)===volSec);
                    const arrow = d==='crecio'?<span style={{color:'var(--sem-alto)'}}>▲</span>:d==='perdio'?<span style={{color:'var(--sem-bajo)'}}>▼</span>:<span style={{color:'var(--estable)'}}>■</span>;
                    return (
                      <tr key={s.seccion} className={show?'':'hid'}>
                        <td>{arrow} {s.seccion}</td>
                        <td>{fmtMargen(mA(s))}</td>
                        <td>{fmtMargen(mU(s))}</td>
                        <td style={{fontWeight:700,color:dirColor(d)}}>{num(s.volatilidad)>0?'+':''}{num(s.volatilidad)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ================= PANEL 03 · VOTO DURO ================= */
export function PanelVotoDuro({ geo, secList, resumen, bloque, umbralDuro, umbralOpo, anios }) {
  const tema = useTema();
  const [fClas, setFClas] = useState(null); // null|duro|blando|oposicion
  const [secHi, setSecHi] = useState(null);

  const styleFn = (p) => {
    const onClas = !fClas || p.clasificacion === fClas;
    const onSec = !secHi || p.seccion === secHi;
    const on = onClas && onSec;
    const sel = secHi && p.seccion === secHi;
    return {
      fillColor: clasColor(p.clasificacion),
      weight: sel ? 3 : 0.7,
      color: sel ? pc('--guinda') : pc('--poly-line'),
      fillOpacity: on ? 0.85 : 0.1,
    };
  };
  const tooltipFn = (p) => `<div class="s">SECCIÓN ${p.seccion}</div>
    <div class="r"><span>Categoría</span><b>${CN[p.clasificacion]||'—'}</b></div>
    <div class="r"><span>${anios.map((y) => String(y).slice(2)).join('·')}</span><b>${anios.map((y) => fmtPct(p['pct_' + y])).join(' · ')}</b></div>`;

  const { elRef } = useSeccionesMap({ geo, tema, styleFn, tooltipFn, deps: [fClas, secHi, tema] });

  const cnt = { duro: resumen.n_duras, blando: resumen.n_blandas, oposicion: resumen.n_oposicion };
  const tot = resumen.total_secciones;
  const filtradas = useMemo(() => secList.slice().sort((a,b)=>(a.clasificacion||'').localeCompare(b.clasificacion||'')), [secList]);

  return (
    <div className="panel on">
      <div className="phead"><h2>Voto duro, blando y oposición</h2>
        <p>Clasifica cada sección según cómo le fue a <b>{bloque}</b> en las {anios.length} elecciones analizadas ({anios.join(', ')}): <b style={{color:'var(--sem-alto)'}}>duro</b> — el partido se mantuvo arriba (más de {umbralDuro}%) en todas; <b style={{color:'var(--sem-med)'}}>blando</b> — su apoyo osciló, es voto disputado; <b style={{color:'var(--sem-bajo)'}}>oposición</b> — el partido nunca superó el {umbralOpo}%, son bastiones de otras fuerzas.</p></div>
      <div className="grid">
        <div className="card map"><div ref={elRef} className="mapbox" />
          <div className="mapstack">
            <MapCtl title="Leyenda">
              <div className="chips">
                <div className="chip"><span className="sw" style={{background:'var(--sem-alto)'}} /><span className="lb">Voto duro</span><span className="vl">{cnt.duro}</span></div>
                <div className="chip"><span className="sw" style={{background:'var(--sem-med)'}} /><span className="lb">Voto blando</span><span className="vl">{cnt.blando}</span></div>
                <div className="chip"><span className="sw" style={{background:'var(--sem-bajo)'}} /><span className="lb">Oposición</span><span className="vl">{cnt.oposicion}</span></div>
              </div>
              <div className="note">Usa los filtros de la lista para resaltar categorías en el mapa.</div>
            </MapCtl>
            <MapCtl title="Buscar sección">
              <BuscadorSeccion secciones={secList} colorFn={s=>clasColor(s.clasificacion)} metaFn={s=>CN[s.clasificacion]||'—'} onPick={setSecHi} />
              <div className="note">Escribe un número para resaltar esa sección.</div>
            </MapCtl>
          </div>
        </div>
        <div className="side">
          <div className="stat"><h3>Cómo se reparte el territorio</h3>
            <div>
              {['duro','blando','oposicion'].map(c => {
                const n = cnt[c], pct = tot?Math.round(n/tot*100):0;
                return (
                  <div key={c} style={{marginBottom:13}}>
                    <div style={{display:'flex',justifyContent:'space-between',fontSize:12.5,marginBottom:5}}>
                      <span style={{color:'var(--ink-3)'}}>{CN[c]}</span><span style={{fontWeight:700}}>{n} · {pct}%</span>
                    </div>
                    <div className="pbar"><i style={{width:pct+'%',background:clasColor(c)}} /></div>
                  </div>
                );
              })}
            </div>
          </div>
          <div className="stat"><h3>Secciones por categoría</h3>
            <div className="filterbar">
              <button className={'fbtn'+(!fClas?' on':'')} onClick={()=>setFClas(null)}>Todas</button>
              <button className={'fbtn'+(fClas==='duro'?' on':'')} onClick={()=>setFClas('duro')}><span className="fd" style={{background:'var(--sem-alto)'}} />Duro</button>
              <button className={'fbtn'+(fClas==='blando'?' on':'')} onClick={()=>setFClas('blando')}><span className="fd" style={{background:'var(--sem-med)'}} />Blando</button>
              <button className={'fbtn'+(fClas==='oposicion'?' on':'')} onClick={()=>setFClas('oposicion')}><span className="fd" style={{background:'var(--sem-bajo)'}} />Oposición</button>
            </div>
            <div style={{marginBottom:12}}>
              <BuscadorSeccion secciones={secList} placeholder="Buscar Nº sección" colorFn={s=>clasColor(s.clasificacion)} metaFn={s=>CN[s.clasificacion]||'—'} onPick={setSecHi} />
            </div>
            <div style={{maxHeight:300,overflow:'auto'}}>
              <table className="tbl"><thead><tr><th>Sección</th><th>Categoría</th><th>Prom.</th></tr></thead>
                <tbody>
                  {filtradas.map(s => {
                    const prom = promDe(s, anios);
                    const show = (!fClas||s.clasificacion===fClas) && (!secHi||Number(s.seccion)===secHi);
                    return (
                      <tr key={s.seccion} className={show?'':'hid'}>
                        <td>{s.seccion}</td>
                        <td><span className="dot" style={{background:clasColor(s.clasificacion)}} />{CN[s.clasificacion]||'—'}</td>
                        <td>{prom!=null?prom+'%':'—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ================= PANEL 04 · PARTICIPACIÓN COMPARADA ================= */
export function PanelParticipacion({ geo, secList, resumen, termino, nombreEleccion, ambitoEleccion, aniosPart, anioU }) {
  const cargo = cap(nombreEleccion);
  const tema = useTema();
  const [sub, setSub] = useState('lines'); // lines|mapa
  const [secHi, setSecHi] = useState(null);
  const [gsOn, setGsOn] = useState(false);
  const [gsMin, setGsMin] = useState(-15);

  // líneas: promedios municipales por año y tipo (desde secList)
  const lineData = useMemo(() => construyeLineas(secList, aniosPart, cargo), [secList, aniosPart, cargo]);
  const partU = useMemo(() => promParticipacion(secList, anioU), [secList, anioU]);
  // Años sin presidencia (elecciones intermedias): se explica en la nota.
  const intermedias = aniosPart.filter((y) => !secList.some((s) => s['part_pres_' + y] != null));

  const styleFn = (p) => {
    const b = num(p.brecha_local_federal);
    const sel = secHi && p.seccion === secHi;
    const pass = (!secHi || sel) && (!gsOn || (b != null && b >= gsMin));
    return {
      fillColor: b == null ? '#bbb' : rgSem(b),
      weight: sel ? 3 : 0.7,
      color: sel ? pc('--guinda') : pc('--poly-line'),
      fillOpacity: pass ? 0.85 : 0.12,
    };
  };
  const tooltipFn = (p) => `<div class="s">SECCIÓN ${p.seccion}</div>
    <div class="r"><span>${cargo} ${anioU ?? ''}</span><b>${fmtPct(p.part_princ_ultimo ?? p['part_local_' + anioU])}</b></div>
    <div class="r"><span>Brecha vs federal</span><b>${fmtBrecha(p.brecha_local_federal)}</b></div>`;
  const { elRef } = useSeccionesMap({ geo, tema, styleFn, tooltipFn, deps: [secHi, gsOn, gsMin, tema], });

  return (
    <div className="panel on">
      <div className="phead"><h2>Participación comparada</h2>
        <p>Qué porcentaje de la lista nominal salió a votar para <b>{nombreEleccion}</b>, comparado con las otras elecciones del mismo día. La diferencia revela cuánta gente votó para un cargo pero no para el otro.</p></div>
      <div className="subtabs">
        <button className={'subtab'+(sub==='lines'?' on':'')} onClick={()=>setSub('lines')}>Por tipo de elección</button>
        <button className={'subtab'+(sub==='mapa'?' on':'')} onClick={()=>setSub('mapa')}>Mapa por sección</button>
      </div>

      {sub==='lines' && (
        <div className="subview on">
          <div className="grid">
            <div className="card"><div className="chartbox"><div style={{height:460}}>
              <ResponsiveContainer width="100%" height={460}>
                <LineChart data={lineData} margin={{ top:20, right:30, bottom:20, left:0 }}>
                  <CartesianGrid stroke={pc('--border')} />
                  <XAxis dataKey="name" tick={{ fill:pc('--ink-3'), fontSize:12 }} />
                  <YAxis domain={[(d) => Math.max(0, Math.floor(d - 5)), (d) => Math.min(100, Math.ceil(d + 5))]} tick={{ fill:pc('--ink-3'), fontSize:11 }} label={{ value:'% participación', angle:-90, position:'insideLeft', fill:pc('--ink-3'), fontSize:12 }} />
                  <RTooltip contentStyle={{ background:'#fff', border:'1px solid '+pc('--border-strong'), borderRadius:8, color:'#2a2a33', fontSize:12 }} />
                  <Legend wrapperStyle={{ fontSize:12, color:pc('--ink-3') }} />
                  <Line type="monotone" dataKey={cargo} stroke={pc('--guinda')} strokeWidth={3} dot={{ r:5 }} connectNulls />
                  <Line type="monotone" dataKey="Presidencia" stroke={pc('--oposicion')} strokeWidth={2} dot={{ r:4 }} connectNulls />
                  <Line type="monotone" dataKey="Senaduría" stroke={pc('--estable')} strokeWidth={2} dot={{ r:4 }} connectNulls />
                  <Line type="monotone" dataKey="Diputación" stroke={pc('--blando')} strokeWidth={2} dot={{ r:4 }} connectNulls />
                </LineChart>
              </ResponsiveContainer>
            </div></div></div>
            <div className="side"><div className="stat"><h3>Participación {anioU ?? ''} · {termino}</h3>
              <div className="chips">
                <div className="chip"><span className="sw" style={{background:'var(--guinda)'}} /><span className="lb">{cargo}</span><span className="vl">{fmtPct(partU.princ)}</span></div>
                {partU.pres != null && <div className="chip"><span className="sw" style={{background:'var(--oposicion)'}} /><span className="lb">Presidencia</span><span className="vl">{fmtPct(partU.pres)}</span></div>}
                {partU.sen != null && <div className="chip"><span className="sw" style={{background:'var(--estable)'}} /><span className="lb">Senaduría</span><span className="vl">{fmtPct(partU.sen)}</span></div>}
                {partU.dip != null && <div className="chip"><span className="sw" style={{background:'var(--blando)'}} /><span className="lb">Diputación fed.</span><span className="vl">{fmtPct(partU.dip)}</span></div>}
              </div>
              <ActivableNota local={partU.princ} pres={partU.pres} termino={termino} />
              {intermedias.length > 0 && (
                <p style={{fontSize:11,color:'var(--ink-mute)',lineHeight:1.5,marginTop:10,paddingTop:10,borderTop:'1px solid var(--border-soft)'}}>En {intermedias.join(', ')} no hubo elección presidencial (intermedia); por eso presidencia y senaduría no aparecen esos años.</p>
              )}
            </div></div>
          </div>
        </div>
      )}

      {sub==='mapa' && (
        <div className="subview on">
          <div className="stat" style={{marginBottom:16}}><h3>Qué muestra este mapa</h3>
            <p style={{fontSize:12.5,color:'var(--ink-3)',lineHeight:1.6,margin:0}}>Cada sección comparada consigo misma: participación en la {termino} vs en la federal más alta del mismo año. Donde hay mucha diferencia, la gente llegó a la urna pero no votó lo local.</p></div>
          <div className="card map"><div ref={elRef} className="mapbox" />
            <div className="mapstack">
              <MapCtl title="Leyenda">
                <h4>Brecha local − federal</h4>
                <div className="lg-grad" style={{ background: gradientCss(RG) }} />
                <div className="lg-lbl"><span>−15 pts</span><span>0</span><span>+15 pts</span></div>
                <div className="note">Rojo: mucha más gente votó federal que local (fuga de voto local). Verde: participación pareja.</div>
              </MapCtl>
              <MapCtl title="Buscar sección">
                <BuscadorSeccion secciones={secList}
                  colorFn={s=>s.brecha_local_federal!=null?rgSem(num(s.brecha_local_federal)):'#bbb'}
                  metaFn={s=>fmtBrecha(s.brecha_local_federal)} onPick={setSecHi} />
                <ToggleRango label="Brecha mínima" min={-15} max={15} value={gsMin}
                  on={gsOn} setOn={setGsOn} onChange={setGsMin} fmt={v=>(v>0?'+':'')+v}
                  note="Muestra solo secciones con brecha igual o mayor al valor." />
              </MapCtl>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
function ActivableNota({ local, pres, termino }) {
  if (local == null || pres == null) return null;
  const d = +(pres - local).toFixed(1);
  if (d <= 0) return (
    <p style={{fontSize:12,color:'var(--ink-3)',lineHeight:1.6,marginTop:12}}>En el promedio municipal la participación local iguala o supera a la federal. El voto activable se detecta mejor sección por sección, en el mapa.</p>
  );
  return (
    <p style={{fontSize:12,color:'var(--ink-3)',lineHeight:1.6,marginTop:12}}>Los <b style={{color:'var(--ink-soft)'}}>{d} puntos</b> entre {termino} y presidencia son personas que <b style={{color:'var(--ink-soft)'}}>ya fueron a la casilla</b> y votaron presidente, pero no marcaron la boleta local. Es el voto más fácil de sumar: solo hay que convencerlos de completar la boleta.</p>
  );
}

/* ================= PANEL 05 · BRECHA ================= */
export function PanelBrecha({ geo, secList, resumen, termino, anioU }) {
  const tema = useTema();
  const [modo, setModo] = useState('todas'); // todas|menor|mayor
  const [secHi, setSecHi] = useState(null);
  const [gsOn, setGsOn] = useState(false);
  const [gsMin, setGsMin] = useState(-15);

  const prom = resumen.prom_participacion_ultima ?? resumen['prom_participacion_local_' + anioU];

  const styleFn = (p) => {
    const b = num(p.brecha_vs_promedio);
    const al = b != null && b <= -10;
    const sel = secHi && p.seccion === secHi;
    const pass = (!secHi || sel) && (!gsOn || (b != null && b >= gsMin));
    return {
      fillColor: b == null ? '#bbb' : rgSem(b),
      weight: sel ? 3 : (al ? 1.8 : 0.7),
      color: sel ? pc('--guinda') : (al ? pc('--sem-bajo') : pc('--poly-line')),
      fillOpacity: pass ? 0.85 : 0.12,
    };
  };
  const partDe = (p) => p.part_princ_ultimo ?? p['part_princ_' + anioU] ?? p['part_local_' + anioU];
  const tooltipFn = (p) => `<div class="s">SECCIÓN ${p.seccion}</div>
    <div class="r"><span>Participación</span><b>${fmtPct(partDe(p))}</b></div>
    <div class="r"><span>Brecha</span><b>${fmtBrecha(p.brecha_vs_promedio)}</b></div>`;
  const { elRef } = useSeccionesMap({ geo, tema, styleFn, tooltipFn, deps: [secHi, gsOn, gsMin, tema] });

  const rows = useMemo(() => {
    const conB = secList.filter(s => s.brecha_vs_promedio != null);
    if (modo === 'todas') return conB.slice().sort((a,b)=>num(a.brecha_vs_promedio)-num(b.brecha_vs_promedio));
    const asc = modo === 'menor';
    return conB.slice().sort((a,b)=>asc?num(a.brecha_vs_promedio)-num(b.brecha_vs_promedio):num(b.brecha_vs_promedio)-num(a.brecha_vs_promedio)).slice(0,20);
  }, [secList, modo]);
  const tituloLista = modo==='todas'?'Todas las secciones':modo==='menor'?'Las de menor participación':'Las de mayor participación';

  return (
    <div className="panel on">
      <div className="phead"><h2>Brecha de participación</h2>
        <p>Compara la participación de cada sección con el promedio de {elArt(termino)} en la última elección. Rojo abajo del promedio, verde arriba. Las secciones muy por debajo (10 puntos o más) son de <b>movilización prioritaria</b>.</p></div>
      <div className="grid">
        <div className="card map"><div ref={elRef} className="mapbox" />
          <div className="mapstack">
            <MapCtl title="Leyenda">
              <h4>Participación vs promedio ({prom!=null?prom+'%':'—'})</h4>
              <div className="lg-grad" style={{ background: gradientCss(RG) }} />
              <div className="lg-lbl"><span>−15 pts</span><span>0</span><span>+15 pts</span></div>
              <div className="chips" style={{marginTop:13}}>
                <div className="chip"><span className="sw" style={{background:'var(--sem-bajo)',boxShadow:'0 0 0 3px color-mix(in srgb,var(--sem-bajo) 25%,transparent)'}} /><span className="lb">En alerta</span><span className="vl">{resumen.n_alerta_movilizacion}</span></div>
              </div>
              <div className="note">Rojo = menor participación, verde = mayor. Las de alerta llevan borde.</div>
            </MapCtl>
            <MapCtl title="Buscar sección">
              <BuscadorSeccion secciones={secList}
                colorFn={s=>s.brecha_vs_promedio!=null?rgSem(num(s.brecha_vs_promedio)):'#bbb'}
                metaFn={s=>fmtBrecha(s.brecha_vs_promedio)} onPick={setSecHi} />
              <ToggleRango label="Brecha mínima" min={-15} max={15} value={gsMin}
                on={gsOn} setOn={setGsOn} onChange={setGsMin} fmt={v=>(v>0?'+':'')+v}
                note="Muestra solo secciones con brecha igual o mayor al valor." />
            </MapCtl>
          </div>
        </div>
        <div className="side">
          <div className="stat"><h3>Secciones en alerta</h3>
            <div className="big">{resumen.n_alerta_movilizacion}<small> secc.</small></div>
            <div className="big-lbl">10 o más puntos bajo el promedio</div></div>
          <div className="stat"><h3>{tituloLista}</h3>
            <div className="filterbar">
              <button className={'fbtn'+(modo==='todas'?' on':'')} onClick={()=>setModo('todas')}>Todas</button>
              <button className={'fbtn'+(modo==='menor'?' on':'')} onClick={()=>setModo('menor')}>Menor participación</button>
              <button className={'fbtn'+(modo==='mayor'?' on':'')} onClick={()=>setModo('mayor')}>Mayor participación</button>
            </div>
            <div style={{marginBottom:12}}>
              <BuscadorSeccion secciones={secList} placeholder="Buscar Nº sección"
                colorFn={s=>s.brecha_vs_promedio!=null?rgSem(num(s.brecha_vs_promedio)):'#bbb'}
                metaFn={s=>fmtBrecha(s.brecha_vs_promedio)} onPick={setSecHi} />
            </div>
            <div style={{maxHeight:340,overflow:'auto'}}>
              <table className="tbl"><thead><tr><th>Sección</th><th>Participó</th><th>Brecha</th></tr></thead>
                <tbody>
                  {rows.map(s => {
                    const b = num(s.brecha_vs_promedio), al = b != null && b <= -10;
                    const show = !secHi || Number(s.seccion)===secHi;
                    return (
                      <tr key={s.seccion} className={show?'':'hid'}>
                        <td>{al && <span className="dot" style={{background:'var(--sem-bajo)'}} />}{s.seccion}</td>
                        <td>{fmtPct(partDe(s))}</td>
                        <td style={{color:b<0?'var(--sem-bajo)':'var(--sem-alto)',fontWeight:600}}>{b>0?'+':''}{b}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------------- utilidades de formato y agregación ---------------- */
// "la alcaldía" / "el distrito federal" / "el país" — artículo correcto
function elArt(t) {
  const fem = /^(alcaldía|entidad|demarcación)/i.test(t || '');
  return (fem ? 'la ' : 'el ') + (t || 'territorio');
}
function fmtPct(v) { return v == null ? '—' : Number(v).toFixed(1) + '%'; }
function fmtMargen(v) { return v == null ? '—' : (Number(v) > 0 ? '+' : '') + Number(v); }
function fmtBrecha(v) { return v == null ? '—' : (Number(v) > 0 ? '+' : '') + Number(v) + ' pts'; }
function cap(t) { return t ? t.charAt(0).toUpperCase() + t.slice(1) : ''; }
function promDe(s, anios) {
  const vs = anios.map((y) => s['pct_' + y]).filter(v => v != null).map(Number);
  return vs.length ? Math.round(vs.reduce((a,b)=>a+b,0)/vs.length) : null;
}
function promedioPct(secList, anios) {
  const avg = a => a.length ? +(a.reduce((x,y)=>x+y,0)/a.length).toFixed(1) : null;
  const res = {};
  for (const y of anios) res[y] = avg(secList.map((s) => s['pct_' + y]).filter((v) => v != null).map(Number));
  return res;
}
// Participación promedio de la última elección: el cargo de la campaña y las federales del mismo año.
function promParticipacion(secList, anio) {
  const avg = (k) => {
    const a = secList.map((s) => s[k]).filter((v) => v != null).map(Number);
    return a.length ? +(a.reduce((x,y)=>x+y,0)/a.length).toFixed(1) : null;
  };
  const princ = avg('part_princ_' + anio);
  return { princ: princ != null ? princ : avg('part_local_' + anio), pres: avg('part_pres_' + anio), sen: avg('part_sen_' + anio), dip: avg('part_dip_' + anio) };
}
// promedios por año para el gráfico de líneas (null donde no hubo esa elección)
function construyeLineas(secList, anios, cargo) {
  return anios.map((y) => {
    const p = promParticipacion(secList, y);
    return { name: String(y), [cargo]: p.princ, 'Presidencia': p.pres, 'Senaduría': p.sen, 'Diputación': p.dip };
  });
}
