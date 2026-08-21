// Panel derecho de PROMOCIÓN DEL VOTO. Aparece cuando el grupo 'promoción' está expandido.
// Muestra métricas generales siempre; al seleccionar una sección o un punto (clic en el mapa)
// reemplaza el detalle (no se acumula). Las fotos de una actividad abren un carrusel modal.
import { useState, useEffect, useCallback } from 'react';

const API = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/geoportal';

const nf = (v) => (v == null ? '—' : Number(v).toLocaleString('es-MX'));

// Barra de avance realizado/meta.
function Barra({ label, realizado, meta, color }) {
  const pct = meta > 0 ? Math.min(100, Math.round((100 * realizado) / meta)) : 0;
  return (
    <div className="pm-barra">
      <div className="pm-barra-top">
        <span>{label}</span>
        <b>{nf(realizado)}<span className="pm-barra-meta"> / {nf(meta)}</span></b>
      </div>
      <div className="pm-barra-track">
        <div className="pm-barra-fill" style={{ width: `${pct}%`, background: color || '#1F5D8A' }} />
      </div>
    </div>
  );
}

// Tarjeta de métrica compacta (número grande + etiqueta).
function Kpi({ valor, etiqueta }) {
  return (
    <div className="pm-kpi"><div className="pm-kpi-n">{valor}</div><div className="pm-kpi-l">{etiqueta}</div></div>
  );
}

export default function PanelPromocion({ ambito, seleccion, abierto }) {
  const [colapsado, setColapsado] = useState(false);
  const [gen, setGen] = useState(null);        // métricas generales
  const [detalle, setDetalle] = useState(null); // { tipo:'seccion'|'actividad', data }
  const [carrusel, setCarrusel] = useState(null); // { fotos:[], idx }

  // Métricas generales (siempre presentes) — se recargan al cambiar de ámbito.
  useEffect(() => {
    let vivo = true;
    setGen(null);
    fetch(`${API}/promocion-metricas?ambito=${ambito}`, { credentials: 'include' })
      .then((r) => r.json()).then((m) => { if (vivo) setGen(m); }).catch(() => {});
    return () => { vivo = false; };
  }, [ambito]);

  // Detalle según la selección en el mapa (sección o actividad). Se REEMPLAZA.
  useEffect(() => {
    if (!seleccion) { setDetalle(null); return; } // selección limpiada (p. ej. capa apagada) → sin detalle
    const { capaId, props } = seleccion;
    let vivo = true;
    if (capaId === 'promocion_puntos' && props.id != null) {
      fetch(`${API}/promocion-actividad/${props.id}`, { credentials: 'include' })
        .then((r) => r.json()).then((d) => { if (vivo) setDetalle({ tipo: 'actividad', data: d }); })
        .catch(() => {});
    } else if (props.seccion_id != null) {
      fetch(`${API}/promocion-seccion/${props.seccion_id}?ambito=${ambito}`, { credentials: 'include' })
        .then((r) => r.json()).then((d) => { if (vivo) setDetalle({ tipo: 'seccion', data: d }); })
        .catch(() => {});
    }
    return () => { vivo = false; };
  }, [seleccion, ambito]);

  const abrirCarrusel = useCallback((fotos, idx) => setCarrusel({ fotos, idx: idx || 0 }), []);
  const cerrarCarrusel = useCallback(() => setCarrusel(null), []);
  const mover = useCallback((d) => setCarrusel((c) =>
    c ? { ...c, idx: (c.idx + d + c.fotos.length) % c.fotos.length } : c), []);

  useEffect(() => {
    if (!carrusel) return;
    const h = (e) => { if (e.key === 'Escape') cerrarCarrusel(); if (e.key === 'ArrowRight') mover(1); if (e.key === 'ArrowLeft') mover(-1); };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [carrusel, cerrarCarrusel, mover]);

  if (!abierto) return null;

  return (
    <aside className={`pm-root ${colapsado ? 'pm-col' : ''}`}>
      <button className="pm-tog" onClick={() => setColapsado((v) => !v)} title={colapsado ? 'Expandir' : 'Colapsar'}>
        {colapsado ? '‹' : '›'}
      </button>
      {!colapsado && (
        <div className="pm-cont">
          <h3 className="pm-titulo">Promoción del voto</h3>

          {/* MÉTRICAS GENERALES (siempre) */}
          {gen && (
            <div className="pm-bloque">
              <Barra label="Cobertura acumulada" realizado={gen.secciones_cubiertas}
                meta={gen.secciones_total} color="#2e9e5b" />
              <div className="pm-cob-pct">{gen.cobertura_pct}% de las secciones con actividad</div>
              <div className="pm-kpis">
                <Kpi valor={nf(gen.brigadas_activas)} etiqueta="Brigadas activas" />
                <Kpi valor={nf(gen.total_fotos)} etiqueta="Fotos subidas" />
                <Kpi valor={nf(gen.promedio_diario_equipo)} etiqueta="Acciones/día por equipo" />
              </div>
              {gen.avance_tipo && (
                <div className="pm-sub">
                  <div className="pm-sub-h">Avance por actividad (campaña)</div>
                  {gen.avance_tipo.map((t) => (
                    <Barra key={t.clave} label={t.nombre} realizado={t.realizado} meta={t.meta} color={t.color} />
                  ))}
                </div>
              )}
            </div>
          )}
          {!gen && <div className="pm-vacio">Cargando métricas…</div>}

          {/* DETALLE por SECCIÓN */}
          {detalle?.tipo === 'seccion' && (
            <div className="pm-bloque pm-detalle">
              <div className="pm-detalle-h">Sección {detalle.data.seccion}</div>
              <Barra label="Cobertura de la sección" realizado={detalle.data.total_actividades}
                meta={detalle.data.meta_seccion} color="#2e9e5b" />
              <div className="pm-kpis">
                <Kpi valor={nf(detalle.data.brigadas_activas)} etiqueta="Brigadas" />
                <Kpi valor={nf(detalle.data.total_fotos)} etiqueta="Fotos" />
                <Kpi valor={nf(detalle.data.promedio_diario_equipo)} etiqueta="Acciones/día" />
              </div>
              {detalle.data.lideres?.length > 0 && (
                <div className="pm-lideres">Líder(es): {detalle.data.lideres.join(', ')}</div>
              )}
              {detalle.data.avance_tipo && (
                <div className="pm-sub">
                  <div className="pm-sub-h">Avance por actividad</div>
                  {detalle.data.avance_tipo.map((t) => (
                    <Barra key={t.clave} label={t.nombre} realizado={t.realizado} meta={t.meta} color={t.color} />
                  ))}
                </div>
              )}
            </div>
          )}

          {/* DETALLE por ACTIVIDAD (punto) */}
          {detalle?.tipo === 'actividad' && (
            <div className="pm-bloque pm-detalle">
              <div className="pm-detalle-h" style={{ color: detalle.data.color }}>{detalle.data.actividad}</div>
              <dl className="pm-dl">
                <dt>Tipo</dt><dd>{detalle.data.tipo || '—'}</dd>
                <dt>Sección</dt><dd>{detalle.data.seccion ?? '—'}</dd>
                <dt>Colonia</dt><dd>{detalle.data.colonia || '—'}</dd>
                <dt>Fecha</dt><dd>{detalle.data.fecha || '—'} {detalle.data.hora || ''}</dd>
                <dt>Brigada</dt><dd>{detalle.data.lider_brigada || '—'}</dd>
                {detalle.data.responsable && (<><dt>Responsable</dt><dd>{detalle.data.responsable}</dd></>)}
                {detalle.data.cantidad > 1 && (<><dt>Cantidad</dt><dd>{nf(detalle.data.cantidad)}</dd></>)}
                {detalle.data.notas && (<><dt>Notas</dt><dd>{detalle.data.notas}</dd></>)}
              </dl>
              {detalle.data.fotos?.length > 0 && (
                <div className="pm-foto-wrap">
                  <img className="pm-foto" src={detalle.data.fotos[0]} alt="Actividad"
                    onClick={() => abrirCarrusel(detalle.data.fotos, 0)} />
                  {detalle.data.fotos.length > 1 && (
                    <div className="pm-foto-n" onClick={() => abrirCarrusel(detalle.data.fotos, 0)}>
                      +{detalle.data.fotos.length - 1} fotos
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* MODAL CARRUSEL */}
      {carrusel && (
        <div className="pm-modal" onClick={cerrarCarrusel}>
          <div className="pm-modal-in" onClick={(e) => e.stopPropagation()}>
            <button className="pm-modal-x" onClick={cerrarCarrusel}>✕</button>
            <button className="pm-modal-nav pm-prev" onClick={() => mover(-1)}>‹</button>
            <img className="pm-modal-img" src={carrusel.fotos[carrusel.idx]} alt={`Foto ${carrusel.idx + 1}`} />
            <button className="pm-modal-nav pm-next" onClick={() => mover(1)}>›</button>
            <div className="pm-modal-cont">{carrusel.idx + 1} / {carrusel.fotos.length}</div>
          </div>
        </div>
      )}
    </aside>
  );
}
