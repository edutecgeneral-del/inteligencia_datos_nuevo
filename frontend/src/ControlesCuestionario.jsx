// Controles de la capa «Resultados del cuestionario» (fase 8 · 8e).
// Una sola capa para todo el cuestionario de la campaña: aquí se elige la pregunta y qué mostrar.
// Los parámetros van a est.params de la capa → GeoportalMapa los manda al servidor.
import { useEffect, useState } from 'react';
import { opcionesCampana } from './campanaActiva.js';
import './ControlesCuestionario.css';

const API = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/geoportal';
const GRIS = '#d5d9de';

// Opciones de «Qué mostrar» según la pregunta.
export function modosDe(q) {
  if (!q) return [];
  if (q.tipo === 'escala' || q.tipo === 'numero') return [{ valor: 'promedio', etiqueta: 'Promedio por sección' }];
  if (q.tipo === 'texto') return [{ valor: 'dominante', etiqueta: 'Cuántas respuestas hay' }];
  const m = [{ valor: 'dominante', etiqueta: 'Respuesta más frecuente' }];
  (q.opciones || []).forEach((o) => m.push({ valor: `op:${o.clave}`, etiqueta: `% que respondió «${o.etiqueta}»${o.archivada ? ' (archivada)' : ''}` }));
  if (q.base && q.opciones_base?.length) {
    m.push({ valor: 'base_dominante', etiqueta: 'Equivalencia base: más frecuente (incluye histórico)' });
    q.opciones_base.forEach((o) => m.push({ valor: `base:${o.clave}`, etiqueta: `Equivalencia base: % «${o.etiqueta}»` }));
  }
  return m;
}

// meta = la de los parámetros actuales (null mientras carga); metaPrevia = la última recibida.
export default function ControlesCuestionario({ ambito, est, meta, metaPrevia, onParams }) {
  const [preguntas, setPreguntas] = useState(null);
  const [error, setError] = useState(null);
  const [textos, setTextos] = useState(null);
  const params = est?.params || {};

  useEffect(() => {
    let vivo = true;
    setPreguntas(null); setError(null);
    fetch(`${API}/campo-preguntas?ambito=${ambito}`, opcionesCampana())
      .then((r) => r.json())
      .then((d) => { if (vivo) (d.ok ? setPreguntas(d.preguntas || []) : setError(d.error || 'No se pudo cargar')); })
      .catch(() => vivo && setError('No se pudo cargar el cuestionario'));
    return () => { vivo = false; };
  }, [ambito]);

  const m = meta || metaPrevia || null;
  const clave = params.pregunta || m?.pregunta || preguntas?.find((p) => !p.archivada)?.clave;
  const q = preguntas?.find((p) => p.clave === clave) || null;
  const modos = modosDe(q);
  const modo = params.modo || meta?.modo || modos[0]?.valor;
  const esTexto = q?.tipo === 'texto';
  const lecturaBase = String(modo || '').startsWith('base');

  useEffect(() => {
    if (!esTexto || !clave) { setTextos(null); return undefined; }
    let vivo = true;
    fetch(`${API}/campo-textos?ambito=${ambito}&pregunta=${encodeURIComponent(clave)}`, opcionesCampana())
      .then((r) => r.json()).then((d) => vivo && setTextos(d.ok ? d.textos : []))
      .catch(() => vivo && setTextos([]));
    return () => { vivo = false; };
  }, [ambito, clave, esTexto]);

  const cambiar = (cambios) => onParams({ ...params, pregunta: clave, ...cambios });

  if (error) return <div className="cq-root"><p className="cq-aviso">{error}</p></div>;
  if (!preguntas) return <div className="cq-root"><p className="cq-aviso">Cargando preguntas…</p></div>;
  if (!preguntas.length) return <div className="cq-root"><p className="cq-aviso">La campaña aún no tiene cuestionario.</p></div>;

  const vigentes = preguntas.filter((p) => !p.archivada);
  const anteriores = preguntas.filter((p) => p.archivada);
  const listo = !!meta && meta.pregunta === clave;
  const numerica = q?.tipo === 'escala' || q?.tipo === 'numero';
  const opciones = listo ? (meta.opciones || []) : [];
  const maxPct = Math.max(1, ...opciones.map((o) => o.pct || 0));

  return (
    <div className="cq-root">
      <label className="cq-campo">
        <span>Pregunta</span>
        <select aria-label="Pregunta" value={clave || ''}
          onChange={(e) => onParams({ pregunta: e.target.value, brigada: params.brigada })}>
          {vigentes.map((p) => <option key={p.clave} value={p.clave}>{p.texto}</option>)}
          {anteriores.length > 0 && (
            <optgroup label="De versiones anteriores">
              {anteriores.map((p) => <option key={p.clave} value={p.clave}>{p.texto}</option>)}
            </optgroup>
          )}
        </select>
      </label>

      {modos.length > 1 && (
        <label className="cq-campo">
          <span>Qué mostrar</span>
          <select aria-label="Qué mostrar" value={modo || ''} onChange={(e) => cambiar({ modo: e.target.value, version: undefined })}>
            {modos.map((m) => <option key={m.valor} value={m.valor}>{m.etiqueta}</option>)}
          </select>
        </label>
      )}

      <div className="cq-fila">
        <label className="cq-campo">
          <span>Brigada</span>
          <select aria-label="Brigada" value={params.brigada || ''} onChange={(e) => cambiar({ brigada: e.target.value || undefined })}>
            <option value="">Todas</option>
            {(m?.brigadas || []).map((b) => <option key={b} value={b}>{b}</option>)}
          </select>
        </label>
        {!lecturaBase && (m?.versiones || []).length > 1 && (
          <label className="cq-campo">
            <span>Versión</span>
            <select aria-label="Versión" value={params.version || ''} onChange={(e) => cambiar({ version: e.target.value || undefined })}>
              <option value="">Todas</option>
              {m.versiones.map((v) => <option key={v} value={v}>v{v}</option>)}
            </select>
          </label>
        )}
      </div>

      {!listo ? <p className="cq-aviso">Calculando…</p> : (
        <>
          <p className="cq-resumen">
            <b>{(meta.n_total || 0).toLocaleString('es-MX')}</b> respuestas
            {' · '}{meta.secciones_con_datos} {meta.secciones_con_datos === 1 ? 'sección' : 'secciones'} con datos
            {lecturaBase && <span className="cq-nota"> · incluye visitas de antes del cuestionario</span>}
          </p>

          {numerica && (
            <div className="cq-num">
              <div className="cq-num-v">{meta.promedio ?? '—'}</div>
              <div className="cq-num-l">promedio general</div>
              {meta.rango && (
                <div className="cq-rampa">
                  <div className="cq-rampa-barra" />
                  <div className="cq-rampa-lbl"><span>{meta.rango.min}</span><span>{meta.rango.max}</span></div>
                </div>
              )}
            </div>
          )}

          {!numerica && !esTexto && (
            <ul className="cq-dist" aria-label="Distribución de respuestas">
              {opciones.map((o) => (
                <li key={o.clave} className={String(modo) === `op:${o.clave}` || String(modo) === `base:${o.clave}` ? 'on' : ''}>
                  <span className="cq-sw" style={{ background: o.color || GRIS }} />
                  <span className="cq-et">{o.etiqueta}</span>
                  <span className="cq-barra"><i style={{ width: `${(100 * (o.pct || 0)) / maxPct}%`, background: o.color || GRIS }} /></span>
                  <span className="cq-pct">{o.pct}%</span>
                </li>
              ))}
            </ul>
          )}

          <p className="cq-leyenda">
            <span className="cq-sw" style={{ background: GRIS }} />
            Gris: sin datos o menos de {meta.umbral} respuestas
            {meta.secciones_pocos_datos > 0 && ` (${meta.secciones_pocos_datos} con pocos datos)`}
          </p>

          {esTexto && (
            <div className="cq-textos">
              <div className="cq-textos-h">Respuestas más recientes</div>
              {!textos ? <p className="cq-aviso">Cargando…</p>
                : !textos.length ? <p className="cq-aviso">Aún no hay respuestas.</p>
                : (
                  <ul>
                    {textos.map((t) => (
                      <li key={t.id}><q>{t.texto}</q><small>Sección {t.seccion ?? '—'} · {t.fecha}</small></li>
                    ))}
                  </ul>
                )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
