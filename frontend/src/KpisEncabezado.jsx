// Barra de KPIs del geoportal (bajo las pestañas de sección). Los KPIs se declaran en
// KPIS_ENCABEZADO (registroCapas.js); aquí sólo se leen del backend del ámbito activo.
// No sustituye a los KPIs del panel derecho: es una vista adicional de las mismas fuentes.
import { useEffect, useState } from 'react';
import { KPIS_ENCABEZADO } from './registroCapas.js';

const BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/geoportal';
const nf = (v) => (v == null ? '—' : Number(v).toLocaleString('es-MX'));

// Los endpoints de brigadeo se consumen sin credenciales (igual que PanelBrigadeo);
// los de promoción, con ellas (igual que PanelPromocion y el mapa).
const OPCIONES_FETCH = { 'promocion-puntos': { credentials: 'include' } };

async function leerKpi(k, ambito, fecha) {
  const qf = fecha ? `&fecha=${fecha}` : '';
  let url = `${BASE}/${k.fuente}?ambito=${ambito}${qf}`;
  if (k.fuente === 'brigadeo-por-brigadista') url += '&agrupar=brigadista';
  const r = await fetch(url, OPCIONES_FETCH[k.fuente]);
  const d = await r.json();

  if (k.campo) return d?.metricas?.[k.campo] ?? null;
  if (k.suma) {
    const filas = d?.data?.brigadistas;
    if (!Array.isArray(filas)) return null;
    return filas.reduce((a, f) => a + k.suma.reduce((b, c) => b + (Number(f[c]) || 0), 0), 0);
  }
  if (k.cuenta) {
    const feats = d?.features;
    if (!Array.isArray(feats)) return null;
    return feats.filter((f) => f.properties?.[k.cuenta.campo] === k.cuenta.valor).length;
  }
  return null;
}

export default function KpisEncabezado({ ambito, fechaBrigadeo, fechaPromocion }) {
  const [valores, setValores] = useState({});

  useEffect(() => {
    if (ambito == null) { setValores({}); return undefined; }
    let vivo = true;
    setValores({});
    KPIS_ENCABEZADO.forEach(async (k) => {
      const fecha = k.fecha === 'promocion' ? fechaPromocion : fechaBrigadeo;
      let v = null;
      try { v = await leerKpi(k, ambito, fecha); } catch { v = null; }
      if (vivo) setValores((p) => ({ ...p, [k.id]: v }));
    });
    return () => { vivo = false; };
  }, [ambito, fechaBrigadeo, fechaPromocion]);

  return (
    <div className="gp-kpis" role="group" aria-label="Indicadores generales">
      {KPIS_ENCABEZADO.map((k) => (
        <div className="gp-kpi" key={k.id}>
          <div className="gp-kpi-n">{k.id in valores ? nf(valores[k.id]) : '…'}</div>
          <div className="gp-kpi-l">{k.etiqueta}</div>
        </div>
      ))}
    </div>
  );
}
