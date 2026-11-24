// Barra de KPIs del geoportal (bajo las pestañas de sección). Los KPIs se declaran en
// KPIS_ENCABEZADO (registroCapas.js); aquí sólo se leen del backend del ámbito activo.
// No sustituye a los KPIs del panel derecho: es una vista adicional de las mismas fuentes.
import { useEffect, useState } from 'react';
import { KPIS_ENCABEZADO } from './registroCapas.js';
import { opcionesCampana } from './campanaActiva.js';

const BASE = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/geoportal';
const nf = (v) => (v == null ? '—' : Number(v).toLocaleString('es-MX'));
const formatear = (k, v) => (v == null ? '—'
  : k.formato === 'pct' ? `${Number(v).toLocaleString('es-MX', { maximumFractionDigits: 1 })}%`
  : nf(v));

// Varios KPIs leen la misma fuente: una sola petición por URL en cada recarga.
async function leerKpi(k, ambito, fecha, cache) {
  const qf = fecha ? `&fecha=${fecha}` : '';
  let url = `${BASE}/${k.fuente}?ambito=${ambito}${qf}`;
  if (k.fuente === 'brigadeo-por-brigadista') url += '&agrupar=brigadista';
  if (!cache.has(url)) cache.set(url, fetch(url, opcionesCampana()).then((r) => r.json())); // sesión + campaña elegida
  const d = await cache.get(url);

  if (k.campo) return (k.raiz ? d?.[k.campo] : d?.metricas?.[k.campo]) ?? null;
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

export default function KpisEncabezado({ ambito, seccion, fechaBrigadeo, fechaPromocion }) {
  const [valores, setValores] = useState({});
  const kpis = KPIS_ENCABEZADO.filter((k) => k.seccion === seccion);

  useEffect(() => {
    if (ambito == null) { setValores({}); return undefined; }
    let vivo = true;
    setValores({});
    const cache = new Map();
    kpis.forEach(async (k) => {
      const fecha = k.fecha === 'promocion' ? fechaPromocion : fechaBrigadeo;
      let v = null;
      try { v = await leerKpi(k, ambito, fecha, cache); } catch { v = null; }
      if (vivo) setValores((p) => ({ ...p, [k.id]: v }));
    });
    return () => { vivo = false; };
  }, [ambito, seccion, fechaBrigadeo, fechaPromocion]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!kpis.length) return null;

  return (
    <div className="gp-kpis" role="group" aria-label="Indicadores generales">
      {kpis.map((k) => (
        <div className="gp-kpi" key={k.id}>
          <div className="gp-kpi-n">{k.id in valores ? formatear(k, valores[k.id]) : '…'}</div>
          <div className="gp-kpi-l">{k.etiqueta}</div>
        </div>
      ))}
    </div>
  );
}
