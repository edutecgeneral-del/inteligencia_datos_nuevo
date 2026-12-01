// MOTOR del geoportal. No conoce ninguna capa concreta: recibe el estado de capas
// (encendidas, estilo, orden, filtro) y pinta desde los descriptores del registro.
//
// Diseño robusto (evita el "no se ve nada al entrar" y el "no se apaga"):
//  - la CARGA de datos es async y guarda en estado (dispara re-render al llegar);
//  - el PINTADO es 100% SÍNCRONO y se re-ejecuta cuando cambian mapa/datos/estado, así
//    que tras cada corrida el mapa refleja EXACTAMENTE estadoCapas (sin carreras async).
import { useEffect, useRef, useState } from 'react';
import { useLeaflet } from './useLeaflet.js';
import { CAPAS, construirBandas, bandaDe, colorContinuo } from './registroCapas.js';
import { opcionesCampana } from './campanaActiva.js';

const CENTRO_MX = [19.35, -99.14];
const API = (import.meta.env.VITE_API_URL || 'http://localhost:3001') + '/api/geoportal';

// Clave de cache de los datos de una capa: incluye el día del calendario de su módulo.
// La usan la carga y el pintado (deben coincidir).
//   · brigadeo_puntos → día del calendario de brigadeo
//   · capas con `fechaPromocion` → puntos del día / secciones acumuladas a ese día
//   · capas con `parametros` → sus parámetros (est.params) y, con `usaRangoFecha`, el rango de
//     fechas de Inteligencia de campo (p. ej. «Resultados del cuestionario»)
const escaparHtml = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function claveDeCapa(c, fechaBrigadeo, fechaPromocion, est, rangoFecha) {
  if (c.id === 'brigadeo_puntos' && fechaBrigadeo) return `${c.endpoint}?fecha=${fechaBrigadeo}`;
  if (c.fechaPromocion && fechaPromocion) return `${c.endpoint}?fecha=${fechaPromocion}`;
  if (c.parametros) {
    const q = { ...(est?.params || {}) };
    if (c.usaRangoFecha && rangoFecha?.desde) q.desde = rangoFecha.desde;
    if (c.usaRangoFecha && rangoFecha?.hasta) q.hasta = rangoFecha.hasta;
    const qs = Object.keys(q).sort().filter((k) => q[k] != null && q[k] !== '')
      .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(q[k])}`).join('&');
    return qs ? `${c.endpoint}?${qs}` : c.endpoint;
  }
  return c.endpoint;
}

export default function GeoportalMapa({
  ambito, estadoCapas, orden, filtros, onTooltip, onMeta, onConteos, onCruces, onResumen, onFilas,
  fechaBrigadeo, fechaPromocion, rangoFecha,
}) {
  const L = useLeaflet();
  const contenedorRef = useRef(null);
  const mapaRef = useRef(null);
  const capasLeaflet = useRef({});          // capaId -> L.GeoJSON en el mapa
  const tipRef = useRef(null);              // tooltip ÚNICO compartido
  const [mapaListo, setMapaListo] = useState(false);
  const [datos, setDatos] = useState({});   // endpoint -> geojson (en estado: re-pinta al llegar)

  const onTooltipRef = useRef(onTooltip);
  useEffect(() => { onTooltipRef.current = onTooltip; }, [onTooltip]);
  const onMetaRef = useRef(onMeta);
  useEffect(() => { onMetaRef.current = onMeta; }, [onMeta]);
  const onConteosRef = useRef(onConteos);
  useEffect(() => { onConteosRef.current = onConteos; }, [onConteos]);
  const onCrucesRef = useRef(onCruces);
  useEffect(() => { onCrucesRef.current = onCruces; }, [onCruces]);
  const onResumenRef = useRef(onResumen);
  useEffect(() => { onResumenRef.current = onResumen; }, [onResumen]);
  const onFilasRef = useRef(onFilas);
  useEffect(() => { onFilasRef.current = onFilas; }, [onFilas]);

  // ── Inicializar el mapa una sola vez ──
  useEffect(() => {
    if (!L || mapaRef.current || !contenedorRef.current) return;
    const mapa = L.map(contenedorRef.current, { zoomControl: true, attributionControl: true })
      .setView(CENTRO_MX, 12);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19, attribution: '© OpenStreetMap',
    }).addTo(mapa);
    tipRef.current = L.tooltip({ direction: 'top', offset: [0, -6], opacity: 1, className: 'gp-tt-wrap' });
    mapaRef.current = mapa;

    // El mapa suele crearse antes de que su contenedor (dentro del panel/tabs del tablero)
    // tenga su tamaño final → Leaflet lo ve con altura 0 y "no se ve nada". invalidateSize
    // en cuanto hay layout, y un ResizeObserver para cualquier cambio de tamaño posterior.
    const invalidar = () => { try { mapa.invalidateSize(false); } catch {} };
    const raf = requestAnimationFrame(invalidar);
    const t = setTimeout(invalidar, 200);
    let ro;
    if (typeof ResizeObserver !== 'undefined' && contenedorRef.current) {
      ro = new ResizeObserver(() => invalidar());
      ro.observe(contenedorRef.current);
    }

    setMapaListo(true);                     // ← dispara el primer pintado
    return () => {
      cancelAnimationFrame(raf); clearTimeout(t); if (ro) ro.disconnect();
      mapa.remove(); mapaRef.current = null; tipRef.current = null; setMapaListo(false);
    };
  }, [L]);

  // ── CARGA (async): baja el geojson de cada endpoint que alguna capa activa necesita ──
  useEffect(() => {
    let vivo = true;
    // El brigadeo y actividades se filtran por fecha; su clave de cache incluye la fecha.
    const activos = CAPAS.filter((c) => (estadoCapas[c.id] || {}).activa);
    const claveCon = (c) => claveDeCapa(c, fechaBrigadeo, fechaPromocion, estadoCapas[c.id], rangoFecha);
    const endpointsActivos = [...new Set(activos.map(claveCon))];
    endpointsActivos.forEach(async (endpointClave) => {
      if (datos[endpointClave]) return;          // ya en cache
      let gj;
      try {
        // Separa el endpoint real de su query (fecha o parámetros de la capa), si la trae.
        const i = endpointClave.indexOf('?');
        const endpoint = i < 0 ? endpointClave : endpointClave.slice(0, i);
        const query = i < 0 ? '' : endpointClave.slice(i + 1);
        const ep = endpoint.replace('/api/geoportal', '');
        const partes = [ambito != null ? `ambito=${ambito}` : '', query].filter(Boolean);
        const url = `${API}${ep}${partes.length ? `?${partes.join('&')}` : ''}`;
        const r = await fetch(url, opcionesCampana());
        gj = await r.json();
      } catch { gj = { type: 'FeatureCollection', features: [] }; }
      if (!vivo) return;
      if (onMetaRef.current) onMetaRef.current(endpointClave, gj.meta || null);
      setDatos((prev) => (prev[endpointClave] ? prev : { ...prev, [endpointClave]: gj }));
    });
    return () => { vivo = false; };
  }, [ambito, estadoCapas, datos, fechaBrigadeo, fechaPromocion, rangoFecha]);

  // Si cambia el ámbito, el cache anterior ya no aplica.
  useEffect(() => { setDatos({}); }, [ambito]);

  // ── PINTADO (síncrono): deja el mapa consistente con estadoCapas en cada corrida ──
  useEffect(() => {
    const mapa = mapaRef.current;
    if (!L || !mapaListo || !mapa) return;
    let ajustar = null;
    const conteos = {};   // capaId -> { categoria: nº } (para las gráficas del panel)
    const cruces = {};    // capaId -> { capturista: { categoria: nº } } (vista por brigadista)
    const resumenes = {}; // capaId -> [ { __id, __nombre, ...campos } ] (top/bottom del panel)
    const filasTabla = {}; // capaId -> [ propsCompletas ] (tabla de atributos, ya filtrado)

    CAPAS.forEach((capa) => {
      const est = estadoCapas[capa.id] || {};
      const yaPintada = capasLeaflet.current[capa.id];
      const claveCache = claveDeCapa(capa, fechaBrigadeo, fechaPromocion, est, rangoFecha);
      const geojson = datos[claveCache];

      // No activa (o sin datos aún): quitar del mapa si estaba y salir.
      if (!est.activa || !geojson) {
        if (yaPintada) { mapa.removeLayer(yaPintada); delete capasLeaflet.current[capa.id]; }
        return;
      }

      // Filtro MULTIESCALA. Regla: para cada escala con selección activa, si el feature POSEE
      // esa clave debe coincidir (unión dentro de la escala); si no la posee, esa escala no lo
      // excluye. Entre escalas distintas: intersección (todas deben pasar).
      const pasaFiltro = (props) => {
        // Rango de fechas (sólo capas que declaran `campoFecha`, p. ej. brigadeos): lo aplica el
        // cliente sobre la propiedad de fecha de cada registro.
        if (capa.campoFecha && rangoFecha && (rangoFecha.desde || rangoFecha.hasta)) {
          const d = String(props[capa.campoFecha] || '').slice(0, 10);
          if (!d) return false;
          if (rangoFecha.desde && d < rangoFecha.desde) return false;
          if (rangoFecha.hasta && d > rangoFecha.hasta) return false;
        }
        const f = filtros || {};
        const inc = (arr, val) => arr.map(String).includes(String(val));
        // Distrito federal
        if (f.distrito_federal?.length && props.distrito_f != null && !inc(f.distrito_federal, props.distrito_f)) return false;
        // Distrito local
        if (f.distrito_local?.length && props.distrito_l != null && !inc(f.distrito_local, props.distrito_l)) return false;
        // Sección
        if (f.seccion?.length && props.seccion != null && !inc(f.seccion, props.seccion)) return false;
        // Casilla (sólo afecta a capas que tienen casilla; las demás la ignoran)
        if (f.casilla?.length && props.casilla != null && !f.casilla.includes(props.casilla)) return false;
        // UT-colonia: el feature trae un array `uts`, o `nombre` (capa de colonias). Pasa si intersecta.
        if (f.ut_colonia?.length) {
          const propias = Array.isArray(props.uts) ? props.uts : (props.nombre ? [props.nombre] : null);
          if (propias && propias.length && !propias.some((u) => f.ut_colonia.includes(u))) return false;
        }
        // Zona territorial: el feature trae un array `zonas`. Pasa si intersecta.
        if (f.zona_territorial?.length) {
          const propias = Array.isArray(props.zonas) ? props.zonas : null;
          if (propias && propias.length && !propias.some((z) => f.zona_territorial.includes(z))) return false;
        }
        return true;
      };
      // Bandas (si la capa las usa): vienen precalculadas en el meta del geojson.
      const bandas = capa.bandas ? construirBandas(capa.bandas, geojson.meta) : null;
      // Rango del meta para capas CONTINUAS (participación): el color se interpola, sin filtro.
      const rango = capa.continua
        ? { min: geojson.meta?.[capa.continua.metaMin], max: geojson.meta?.[capa.continua.metaMax] }
        : null;
      const claveDe = (props) => {
        if (bandas) return bandaDe(bandas, props[capa.bandas.campo]);
        if (capa.categoria)
          return capa.categoria.valorDe ? capa.categoria.valorDe(props) : props[capa.categoria.campo];
        return null;
      };
      const pasaCategoria = (props) => {
        if (capa.continua) return est.cats?.continuo !== false; // toggle único de la capa continua
        if (!est.cats) return true;
        const v = claveDe(props);
        return v == null ? true : est.cats[v] !== false;
      };
      // Filtro por RANGO de valor (slider sobre la barra de gradiente): sólo se muestran los
      // features cuyo valor cae en [lo, hi]. Los sin dato (null) siguen visibles en gris.
      const pasaRango = (props) => {
        if (!capa.continua || !est.rango) return true;
        const v = props[capa.continua.campo];
        if (v == null) return true;
        return Number(v) >= est.rango.lo && Number(v) <= est.rango.hi;
      };

      // Conteo por categoría (para las gráficas del panel): cuenta lo VISIBLE (pasa filtro),
      // sin importar si una categoría está apagada en la leyenda.
      if (capa.categoria) {
        const cc = {};
        geojson.features.forEach((f) => {
          if (!pasaFiltro(f.properties)) return;
          const v = claveDe(f.properties);
          if (v == null) return;
          cc[v] = (cc[v] || 0) + 1;
        });
        conteos[capa.id] = cc;
      }

      // Cruce por agente (capturista) × categoría, para la vista "Por brigadista" (respeta filtro).
      if (capa.desglose && capa.categoria) {
        const cx = {};
        geojson.features.forEach((f) => {
          if (!pasaFiltro(f.properties)) return;
          const agente = f.properties[capa.desglose.agente] || 'Sin capturista';
          const cat = claveDe(f.properties);
          if (cat == null) return;
          if (!cx[agente]) cx[agente] = {};
          cx[agente][cat] = (cx[agente][cat] || 0) + 1;
        });
        cruces[capa.id] = cx;
      }

      // Filas para el panel de extremos (secciones/colonias): nombre + métricas, sólo lo filtrado.
      if (capa.resumen) {
        const filas = [];
        geojson.features.forEach((f) => {
          if (!pasaFiltro(f.properties)) return;
          const p = f.properties;
          const fila = { __id: capa.resumen.id ? capa.resumen.id(p) : (p.seccion_id ?? p.ut_id),
                         __nombre: capa.resumen.nombre(p) };
          capa.resumen.campos.forEach((c) => { fila[c] = p[c]; });
          filas.push(fila);
        });
        resumenes[capa.id] = filas;
      }

      // Filas completas para la tabla de atributos (todas las properties, sólo lo filtrado).
      {
        const fs = [];
        geojson.features.forEach((f) => { if (pasaFiltro(f.properties)) fs.push(f.properties); });
        filasTabla[capa.id] = fs;
      }

      // (Re)crear la capa con el estilo actual (idempotente).
      if (yaPintada) mapa.removeLayer(yaPintada);
      const capaL = L.geoJSON(geojson, {
        filter: (f) => pasaFiltro(f.properties) && pasaCategoria(f.properties) && pasaRango(f.properties),
        // PUNTOS: círculo coloreado (por la categoría/actividad del feature).
        pointToLayer: (f, latlng) => {
          const col = capa.categoria
            ? (capa.categoria.color ? capa.categoria.color(claveDe(f.properties)) : (f.properties.color || '#555'))
            : (f.properties.color || (capa.estilo && capa.estilo.fillColor) || '#2E86C1');
          return L.circleMarker(latlng, {
            radius: capa.radio || 5, color: '#fff', weight: 1, opacity: 1,
            fillColor: col, fillOpacity: 0.9,
          });
        },
        style: (f) => {
          // PUNTOS: el estilo lo pone pointToLayer (circleMarker); style no aplica.
          if (capa.geom === 'punto') return {};
          // LÍNEAS: color/grosor de la capa (rutas).
          if (capa.geom === 'linea') {
            return { color: (capa.estilo && capa.estilo.color) || '#6C3483',
                     weight: capa.estilo?.weight || 3, opacity: (est.opacidad ?? 0.9) };
          }
          if (capa.continua) {
            return { color: '#ffffff', weight: 1, opacity: 1,
                     fillColor: colorContinuo(f.properties[capa.continua.campo], rango.min, rango.max, capa.continua.rampa),
                     fillOpacity: 0.8 };
          }
          if (bandas) {
            const b = bandas.find((x) => x.clave === bandaDe(bandas, f.properties[capa.bandas.campo]));
            return { color: '#ffffff', weight: 1, opacity: 1, fillColor: b ? b.color : '#bbb', fillOpacity: 0.8 };
          }
          if (capa.estiloPorFeature) return capa.estiloPorFeature(f.properties, est);
          return {
            color: capa.estilo.color, weight: capa.estilo.weight, opacity: (est.opacidad ?? 0.9),
            fillColor: capa.estilo.fillColor,
            fillOpacity: est.relleno === false ? 0 : (capa.estilo.fillOpacity * (est.opacidad ?? 1)),
          };
        },
        onEachFeature: (feature, layer) => {
          const tt = capa.tooltip(feature.properties);
          // Escapado: los valores pueden traer texto escrito en campo (nombres, respuestas abiertas).
          const html = `<div class="gp-tt"><div class="gp-tt-h">${escaparHtml(tt.titulo)}</div>` +
            tt.filas.map(([k, v]) => `<div class="gp-tt-r"><span>${escaparHtml(k)}</span><b>${escaparHtml(v)}</b></div>`).join('') +
            `</div>`;
          layer.on('mouseover mousemove', (e) => {
            const t = tipRef.current; if (!t) return;
            t.setContent(html).setLatLng(e.latlng);
            if (!mapa.hasLayer(t)) t.addTo(mapa);
          });
          layer.on('mouseout', () => { const t = tipRef.current; if (t && mapa.hasLayer(t)) mapa.closeTooltip(t); });
          layer.on('click', () => onTooltipRef.current && onTooltipRef.current(capa.id, feature.properties));
        },
      });
      capaL.addTo(mapa);
      capasLeaflet.current[capa.id] = capaL;
      if (!ajustar && geojson.features?.length) ajustar = capaL;
    });

    // Ajuste de vista una sola vez (a la primera capa con features).
    if (ajustar && !mapa._gpAjustado) {
      try { mapa.invalidateSize(false); mapa.fitBounds(ajustar.getBounds(), { padding: [20, 20] }); mapa._gpAjustado = true; } catch {}
    }
    // Aplicar orden z (arriba en `orden` = al frente).
    orden.forEach((capaId) => {
      const cl = capasLeaflet.current[capaId];
      if (cl && mapa.hasLayer(cl)) cl.bringToFront();
    });

    if (onConteosRef.current) onConteosRef.current(conteos);
    if (onCrucesRef.current) onCrucesRef.current(cruces);
    if (onResumenRef.current) onResumenRef.current(resumenes);
    if (onFilasRef.current) onFilasRef.current(filasTabla);
  }, [L, mapaListo, datos, estadoCapas, orden, filtros, fechaBrigadeo, fechaPromocion, rangoFecha]);

  return <div ref={contenedorRef} className="gp-mapa" />;
}
