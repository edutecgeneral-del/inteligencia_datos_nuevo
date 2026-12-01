// Calidad de captura (fase 8 · 8e): por capturista, señales de visitas dudosas.
// Toda la campaña elegida; lo ven superusuario, administrador y coordinador (permiso editar).
// Respeta el rango de fechas de Inteligencia de campo.
import { useEffect, useMemo, useState } from 'react';
import { opcionesCampana } from './campanaActiva.js';
import './CalidadCaptura.css';

const API = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/geoportal';

const COLUMNAS = [
  ['capturista', 'Capturista'], ['brigada', 'Brigada'], ['visitas', 'Visitas'],
  ['pct_efectivos', '% efectivos'], ['dias', 'Días'], ['por_dia', 'Por día'],
  ['tiempo_prom', 'Min. por diálogo'], ['alertas', 'Señales'],
];

export default function CalidadCaptura({ ambito, rango }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [soloAlertas, setSoloAlertas] = useState(false);
  const [orden, setOrden] = useState({ campo: 'alertas', desc: true });

  useEffect(() => {
    let vivo = true;
    setDatos(null); setError(null);
    const q = new URLSearchParams({ ambito: String(ambito ?? '') });
    if (rango?.desde) q.set('desde', rango.desde);
    if (rango?.hasta) q.set('hasta', rango.hasta);
    fetch(`${API}/campo-calidad?${q}`, opcionesCampana())
      .then((r) => r.json())
      .then((d) => { if (vivo) (d.ok ? setDatos(d) : setError(d.error || 'Sin permiso para ver la calidad de captura')); })
      .catch(() => vivo && setError('No se pudo cargar la calidad de captura'));
    return () => { vivo = false; };
  }, [ambito, rango?.desde, rango?.hasta]);

  const filas = useMemo(() => {
    const base = (datos?.capturistas || []).filter((x) => !soloAlertas || x.alertas.length);
    const val = (x) => (orden.campo === 'alertas' ? x.alertas.length : x[orden.campo]);
    return [...base].sort((a, b) => {
      const va = val(a), vb = val(b);
      const c = typeof va === 'string' || typeof vb === 'string'
        ? String(va ?? '').localeCompare(String(vb ?? ''), 'es') : (Number(va ?? -1) - Number(vb ?? -1));
      return (orden.desc ? -c : c) || b.visitas - a.visitas;
    });
  }, [datos, soloAlertas, orden]);

  if (error) return <p className="cc-aviso">{error}</p>;
  if (!datos) return <p className="cc-aviso">Cargando calidad de captura…</p>;

  const total = datos.capturistas.length;
  return (
    <div className="cc-root">
      <div className="cc-cab">
        <div className="cc-kpi"><b>{total}</b><span>capturistas</span></div>
        <div className={'cc-kpi' + (datos.con_alertas ? ' cc-kpi-alerta' : '')}><b>{datos.con_alertas}</b><span>con señales</span></div>
        <p className="cc-ayuda">
          Señales: diálogos efectivos de 1 minuto o menos, visitas a menos de 1 minuto de la anterior,
          3 o más visitas en el mismo punto el mismo día, visitas fuera de su sección y capturas en
          revisión por el candado de GPS. Son para revisar, no prueban que algo esté mal.
        </p>
        <label className="cc-solo">
          <input type="checkbox" checked={soloAlertas} onChange={(e) => setSoloAlertas(e.target.checked)} />
          Solo con señales
        </label>
      </div>
      {!filas.length ? <p className="cc-aviso">{total ? 'Nadie tiene señales en este periodo.' : 'Aún no hay visitas en este periodo.'}</p> : (
        <div className="cc-tabla-w">
          <table className="cc-tabla">
            <thead>
              <tr>
                {COLUMNAS.map(([k, t]) => (
                  <th key={k} aria-sort={orden.campo === k ? (orden.desc ? 'descending' : 'ascending') : 'none'}>
                    <button type="button" onClick={() => setOrden((o) => ({ campo: k, desc: o.campo === k ? !o.desc : true }))}>
                      {t}{orden.campo === k ? (orden.desc ? ' ▾' : ' ▴') : ''}
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {filas.map((x) => (
                <tr key={x.usuario_id ?? x.capturista} className={x.alertas.length ? 'cc-con' : ''}>
                  <td>{x.capturista}<small>Última: {x.ultima || '—'}</small></td>
                  <td>{x.brigada || '—'}</td>
                  <td className="cc-n">{x.visitas}</td>
                  <td className="cc-n">{x.pct_efectivos ?? '—'}%</td>
                  <td className="cc-n">{x.dias}</td>
                  <td className="cc-n">{x.por_dia ?? '—'}</td>
                  <td className="cc-n">{x.tiempo_prom ?? '—'}</td>
                  <td>
                    {x.alertas.length
                      ? <ul className="cc-alertas">{x.alertas.map((a) => <li key={a}>{a}</li>)}</ul>
                      : <span className="cc-ok">Sin señales</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
