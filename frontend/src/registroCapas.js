// REGISTRO DECLARATIVO DE CAPAS del geoportal.
// El motor del mapa (GeoportalMapa) no conoce ninguna capa concreta: las pinta desde
// estos descriptores. Agregar una capa nueva = agregar un descriptor aquí + su función SQL.
// Cada sección del módulo (base/electoral/promocion/movilizacion) es un GRUPO de capas.

// Grupos y su orden de aparición en el panel.
export const GRUPOS = [
  { id: 'base',         titulo: 'Capas base' },
  { id: 'electoral',    titulo: 'Mapa electoral' },
  { id: 'promocion',    titulo: 'Promoción del voto' },
  { id: 'movilizacion', titulo: 'Movilización y defensa' },
];

// Actividades de promoción (mismas claves/colores que el catálogo core.campana_actividad_cat).
export const ACTIVIDAD_PROMO = {
  perifoneo: { etiqueta: 'Perifoneo',            color: '#8a4fc4' },
  lona:      { etiqueta: 'Lona colocada',        color: '#e0952a' },
  visita:    { etiqueta: 'Visita del candidato', color: '#9d1c2e' },
  asamblea:  { etiqueta: 'Asamblea',             color: '#1baf7a' },
  entrega:   { etiqueta: 'Entrega',              color: '#c46a1b' },
  volanteo:  { etiqueta: 'Volanteo',             color: '#2E86C1' },
};

// Helpers de formato para los tooltips (una sola forma de escribir números/porcentajes).
const num = (v) => (v == null ? '—' : Number(v).toLocaleString('es-MX'));
const pct = (v) => (v == null ? '—' : `${Number(v).toFixed(1)}%`);
const signo = (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${Number(v).toFixed(1)} pts`);

// Etiqueta + color del tipo de votante. MISMA paleta que el mapa de diagnóstico
// (variables --sem-alto/med/bajo de PanelAnalisisElectoral.css, tema día).
export const TIPO_VOTANTE = {
  duro:      { etiqueta: 'Voto duro',   color: '#2e9e5b' }, // --sem-alto (verde)
  blando:    { etiqueta: 'Voto blando', color: '#e0a52a' }, // --sem-med  (ámbar)
  oposicion: { etiqueta: 'Oposición',   color: '#d14040' }, // --sem-bajo (rojo)
  sin_datos: { etiqueta: 'Sin datos',   color: '#9a94ab' }, // --estable (gris)
};

// Audiencia por edad: segmento de población votante SOBRE-REPRESENTADO en la sección
// respecto a la media del ámbito (censo oficial). Paleta generacional fría→cálida, distinta
// del semáforo de tipo de votante para no confundir capas.
export const AUDIENCIA_EDAD = {
  jovenes:   { etiqueta: 'Jóvenes (18-24)', color: '#4FA3E3' }, // azul
  adultos:   { etiqueta: 'Adultos (25-59)', color: '#7C6BB0' }, // morado
  mayores:   { etiqueta: 'Mayores (60+)',   color: '#E8823A' }, // naranja
  sin_datos: { etiqueta: 'Sin datos',       color: '#9a94ab' }, // gris
};

// Rampa de color continua (idéntica al diagnóstico, panel de brecha): rojo→ámbar→verde.
const RG = [[209, 64, 64], [224, 165, 42], [46, 158, 91]]; // #d14040, #e0a52a, #2e9e5b
const rampa = (t, stops) => {
  t = Math.max(0, Math.min(1, t));
  const seg = t * (stops.length - 1), i = Math.floor(seg), f = seg - i;
  const a = stops[i], b = stops[Math.min(i + 1, stops.length - 1)];
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * f)},${Math.round(a[1] + (b[1] - a[1]) * f)},${Math.round(a[2] + (b[2] - a[2]) * f)})`;
};
// Participación diferencial: brecha en pts vs media del ámbito → color. Igual que el
// diagnóstico: normaliza [-15, +15] al [0,1] de la rampa (−15 rojo, 0 ámbar, +15 verde).
const colorBrecha = (b) => (b == null ? '#bbb' : rampa((b + 15) / 30, RG));

// Color CONTINUO: interpola el valor dentro del rango real [min,max] del ámbito (que la
// base manda PRECALCULADO en meta) sobre la rampa rojo→ámbar→verde. Sin dato → gris.
// El front no calcula el rango: sólo pinta. Se usa en las capas de participación, que son
// una variable continua (no categorías): su único control es el toggle de encendido.
export function colorContinuo(valor, min, max, stops) {
  if (valor == null) return '#ddd';
  const mn = Number(min), mx = Number(max);
  const R = stops || RG;
  if (!isFinite(mn) || !isFinite(mx) || mx <= mn) return rampa(0.5, R);
  return rampa((Number(valor) - mn) / (mx - mn), R);
}

// Rampa secuencial blanco → rojo (para "más = rojo", p. ej. votantes movilizados).
export const BR = [[255, 255, 255], [209, 64, 64]];

// Bandas de una capa: vienen PRECALCULADAS de la base en meta.bandas (una sola función
// multiámbito las genera con sus cortes, color y etiqueta). El front sólo las lee y pinta.
// Fallback local sólo si un endpoint viejo no las trae (no debería pasar).
export function construirBandas(desc, meta) {
  if (!desc || !meta) return [];
  if (Array.isArray(meta.bandas)) return meta.bandas;
  const min = Number(meta[desc.metaMin]);
  const max = Number(meta[desc.metaMax]);
  if (!isFinite(min) || !isFinite(max) || max <= min) return [];
  const n = desc.n || 5;
  const paso = (max - min) / n;
  const fmt = (x) => `${x > 0 ? '+' : ''}${x.toFixed(1)}`;
  const bandas = [];
  for (let i = 0; i < n; i++) {
    const lo = min + paso * i;
    const hi = i === n - 1 ? max : min + paso * (i + 1);
    bandas.push({
      clave: `b${i}`, lo, hi,
      color: rampa((i + 0.5) / n, desc.colores),
      etiqueta: `${fmt(lo)} a ${fmt(hi)} pts`,
    });
  }
  return bandas;
}
// Devuelve la clave de banda a la que pertenece un valor (o null si no hay dato).
export function bandaDe(bandas, v) {
  if (v == null || !bandas.length) return null;
  for (let i = 0; i < bandas.length; i++) {
    const b = bandas[i];
    if (v >= b.lo && (v < b.hi || i === bandas.length - 1)) return b.clave;
  }
  return null;
}

// Estilo base de una capa de polígonos "de referencia" (lienzo, sin colorear por dato).
const estiloReferencia = (stroke, fill) => ({
  color: stroke, weight: 1, opacity: 0.9,
  fillColor: fill, fillOpacity: 0.12,
});

// ─── LAS CAPAS ────────────────────────────────────────────────────────────────
// F1 entrega las dos capas base. Las de electoral/promoción/movilización se
// registrarán en sus fases; su estructura es idéntica (endpoint + estilo + tooltip).
export const CAPAS = [
  {
    id: 'secciones',
    nombre: 'Secciones electorales',
    grupo: 'base',
    escala: 'seccion',        // participa del filtro por sección
    geom: 'poligono',
    endpoint: '/api/geoportal/seccion-base',
    // Controles que el panel expone para esta capa.
    controles: { relleno: true, transparencia: true },
    // Estilo inicial (el usuario lo ajusta con los controles).
    estilo: estiloReferencia('#7a1f2b', '#7a1f2b'),
    activaPorDefecto: true,
    // clave para el filtro typeahead de sección
    claveFiltro: (p) => String(p.seccion),
    // Contenido del tooltip, derivado de las properties del feature.
    tooltip: (p) => ({
      titulo: `Sección ${p.seccion}`,
      filas: [
        ['Colonia(s)', p.ut_nombres || '—'],
        ['Lista nominal', num(p.lista_nominal)],
        ['Participación', pct(p.participacion)],
        ['Margen últ. elección', signo(p.margen)],
        ['Tipo de votante', (TIPO_VOTANTE[p.clasificacion] || TIPO_VOTANTE.sin_datos).etiqueta],
        ['Relato territorial', p.tiene_relato ? 'Asignado' : 'Sin asignar'],
      ],
    }),
  },
  {
    id: 'ut',
    nombre: 'Unidades territoriales (colonias)',
    grupo: 'base',
    escala: 'ut',             // participa del filtro por UT
    geom: 'poligono',
    endpoint: '/api/geoportal/ut-base',
    controles: { relleno: true, transparencia: true },
    estilo: estiloReferencia('#2f5d8a', '#2f5d8a'),
    activaPorDefecto: false,
    claveFiltro: (p) => p.nombre,
    tooltip: (p) => ({
      titulo: p.nombre,
      filas: [
        ['Lista nominal', num(p.lista_nominal) + (p.lista_nominal_estimada ? ' (est.)' : '')],
        // Participación / margen / audiencia por UT llegan en F2–F3; se omiten si son null.
        ...(p.participacion != null ? [['Participación', pct(p.participacion)]] : []),
        ...(p.margen != null ? [['Margen', signo(p.margen)]] : []),
        ...(p.audiencia ? [['Audiencia', p.audiencia]] : []),
      ],
    }),
  },

  // ─── MAPA ELECTORAL (F2) ───────────────────────────────────────────────────
  // Reusa la capa base seccion-base (que ya trae `clasificacion` calculada por el
  // diagnóstico) y sólo la pinta coroplética por tipo de votante. Ninguna función
  // SQL nueva: el dato ya está en la base; el front únicamente lo colorea.
  {
    id: 'tipo_votante',
    nombre: 'Tipo de votante',
    grupo: 'electoral',
    escala: 'seccion',
    geom: 'poligono',
    endpoint: '/api/geoportal/seccion-base',   // comparte fetch con la capa 'secciones'
    // Sin controles de relleno/opacidad: el coroplético se ve siempre parejo.
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    // Coroplético discreto: define el campo y sus categorías (para leyenda + filtro).
    categoria: {
      campo: 'clasificacion',
      valores: ['duro', 'blando', 'oposicion'], // sin_datos sólo como color de respaldo

      etiqueta: (v) => (TIPO_VOTANTE[v] || TIPO_VOTANTE.sin_datos).etiqueta,
      color:    (v) => (TIPO_VOTANTE[v] || TIPO_VOTANTE.sin_datos).color,
    },
    // Estilo por feature: color sólido según la clasificación (como el mapa de diagnóstico).
    estiloPorFeature: (p) => ({
      color: '#ffffff', weight: 1, opacity: 1,
      fillColor: (TIPO_VOTANTE[p.clasificacion] || TIPO_VOTANTE.sin_datos).color,
      fillOpacity: 0.8,
    }),
    estilo: estiloReferencia('#7a1f2b', '#7a1f2b'), // fallback si no hay estiloPorFeature
    tooltip: (p) => ({
      titulo: `Sección ${p.seccion}`,
      filas: [
        ['Tipo de votante', (TIPO_VOTANTE[p.clasificacion] || TIPO_VOTANTE.sin_datos).etiqueta],
        ['Margen últ. elección', signo(p.margen)],
        ['Participación', pct(p.participacion)],
        ['Colonia(s)', p.ut_nombres || '—'],
      ],
    }),
  },

  // Participación DIFERENCIAL de cada sección vs la media del ámbito.
  // Es una VARIABLE CONTINUA: coroplético con gradiente del mínimo al máximo (rango
  // PRECALCULADO en meta.brecha_min/max). No hay categorías → su control es un solo toggle
  // (el de encendido de la capa); la leyenda es la barra de gradiente.
  {
    id: 'participacion_seccion',
    nombre: 'Participación (sección)',
    grupo: 'electoral',
    escala: 'seccion',
    geom: 'poligono',
    endpoint: '/api/geoportal/seccion-base',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    continua: { campo: 'brecha_participacion', metaMin: 'brecha_min', metaMax: 'brecha_max' },
    leyendaGradiente: {
      colores: ['#d14040', '#e0a52a', '#2e9e5b'],
      etiquetaMin: 'Menos que la media', etiquetaMax: 'Más que la media',
      metaMin: 'brecha_min', metaMax: 'brecha_max',
    },
    tooltip: (p) => ({
      titulo: `Sección ${p.seccion}`,
      filas: [
        ['Participación', pct(p.participacion)],
        ['Brecha vs media', signo(p.brecha_participacion)],
        ['Colonia(s)', p.ut_nombres || '—'],
      ],
    }),
  },

  // Participación DIFERENCIAL por UT-colonia vs la media del ámbito.
  // El dato es OFICIAL agregado por reparto areal en la base (no se inventa donde falta):
  // colonias sin secciones con datos llegan con participacion=null → gris. Variable continua.
  {
    id: 'participacion_ut',
    nombre: 'Participación (UT-colonia)',
    grupo: 'electoral',
    escala: 'ut',
    geom: 'poligono',
    endpoint: '/api/geoportal/ut-base',
    activaPorDefecto: false,
    claveFiltro: (p) => p.nombre,
    continua: { campo: 'brecha_participacion', metaMin: 'brecha_min', metaMax: 'brecha_max' },
    leyendaGradiente: {
      colores: ['#d14040', '#e0a52a', '#2e9e5b'],
      etiquetaMin: 'Menos que la media', etiquetaMax: 'Más que la media',
      metaMin: 'brecha_min', metaMax: 'brecha_max',
    },
    tooltip: (p) => ({
      titulo: p.nombre,
      filas: [
        ['Participación', p.participacion != null
          ? pct(p.participacion) + (p.participacion_estimada ? ' (est.)' : '')
          : 'Sin dato'],
        ['Brecha vs media', p.brecha_participacion != null ? signo(p.brecha_participacion) : 'Sin dato'],
      ],
    }),
  },

  // Relato territorial asignado: verde con relato / gris sin relato. Filtro con/sin.
  {
    id: 'relato',
    nombre: 'Relato asignado',
    grupo: 'electoral',
    escala: 'seccion',
    geom: 'poligono',
    endpoint: '/api/geoportal/seccion-base',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    // Categoría derivada de un booleano (tiene_relato) → clave 'con'/'sin'.
    categoria: {
      valorDe: (p) => (p.tiene_relato ? 'con' : 'sin'),
      valores: ['con', 'sin'],
      etiqueta: (v) => (v === 'con' ? 'Con relato' : 'Sin relato'),
      color: (v) => (v === 'con' ? '#2e9e5b' : '#c7c7cc'),
    },
    estiloPorFeature: (p) => ({
      color: '#ffffff', weight: 1, opacity: 1,
      fillColor: p.tiene_relato ? '#2e9e5b' : '#c7c7cc',
      fillOpacity: p.tiene_relato ? 0.8 : 0.45,
    }),
    estilo: estiloReferencia('#7a1f2b', '#7a1f2b'),
    tooltip: (p) => ({
      titulo: `Sección ${p.seccion}`,
      filas: [
        ['Relato', p.tiene_relato ? 'Asignado' : 'Sin asignar'],
        ...(p.relato ? [['Texto', p.relato]] : []),
        ['Colonia(s)', p.ut_nombres || '—'],
      ],
    }),
  },

  // Audiencias por edad (sección): segmento de población votante 18+ SOBRE-REPRESENTADO
  // respecto a la media del ámbito (censo oficial, precalculado en seccion-base). Categórico
  // con filtro por segmento. Sección sin censo → sin clasificar (gris), no se inventa.
  {
    id: 'audiencia_edad',
    nombre: 'Audiencias por edad',
    grupo: 'electoral',
    escala: 'seccion',
    geom: 'poligono',
    endpoint: '/api/geoportal/seccion-base',   // comparte fetch con las otras capas de sección
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    categoria: {
      campo: 'audiencia_edad',
      valores: ['jovenes', 'adultos', 'mayores'], // sin_datos sólo como color de respaldo
      etiqueta: (v) => (AUDIENCIA_EDAD[v] || AUDIENCIA_EDAD.sin_datos).etiqueta,
      color:    (v) => (AUDIENCIA_EDAD[v] || AUDIENCIA_EDAD.sin_datos).color,
    },
    estiloPorFeature: (p) => ({
      color: '#ffffff', weight: 1, opacity: 1,
      fillColor: (AUDIENCIA_EDAD[p.audiencia_edad] || AUDIENCIA_EDAD.sin_datos).color,
      fillOpacity: 0.8,
    }),
    estilo: estiloReferencia('#7C6BB0', '#7C6BB0'),
    tooltip: (p) => ({
      titulo: `Sección ${p.seccion}`,
      filas: [
        ['Audiencia predominante', (AUDIENCIA_EDAD[p.audiencia_edad] || AUDIENCIA_EDAD.sin_datos).etiqueta],
        ['Jóvenes 18-24', p.edad_pct_jov != null ? `${p.edad_pct_jov}%` : 'Sin dato'],
        ['Adultos 25-59', p.edad_pct_adu != null ? `${p.edad_pct_adu}%` : 'Sin dato'],
        ['Mayores 60+', p.edad_pct_may != null ? `${p.edad_pct_may}%` : 'Sin dato'],
        ['Colonia(s)', p.ut_nombres || '—'],
      ],
    }),
  },

  // ───────── PROMOCIÓN DEL VOTO ─────────
  // Cobertura por sección: coroplético continuo por nº de actividades (0 → rojo, más → verde).
  {
    id: 'promocion_cobertura',
    nombre: 'Actividades por sección',
    grupo: 'promocion',
    escala: 'seccion',
    geom: 'poligono',
    endpoint: '/api/geoportal/promocion-cobertura',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    continua: { campo: 'total_act', metaMin: 'min_act', metaMax: 'max_act' },
    leyendaGradiente: {
      colores: ['#d14040', '#e0a52a', '#2e9e5b'],
      etiquetaMin: 'Sin actividad', etiquetaMax: 'Más actividad',
      metaMin: 'min_act', metaMax: 'max_act',
    },
    tooltip: (p) => ({
      titulo: `Sección ${p.seccion}`,
      filas: [
        ['Actividades', num(p.total_act)],
        ['Meta sección', p.meta_act != null ? num(p.meta_act) : '—'],
        ['Avance', p.cobertura_pct != null ? `${p.cobertura_pct}%` : '—'],
      ],
    }),
  },

  // Puntos de actividad: círculo coloreado por tipo de actividad, con filtro por actividad.
  {
    id: 'promocion_puntos',
    nombre: 'Actividades (puntos)',
    grupo: 'promocion',
    escala: 'seccion',
    geom: 'punto',
    radio: 5,
    endpoint: '/api/geoportal/promocion-puntos',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    categoria: {
      campo: 'actividad',
      valores: ['perifoneo', 'lona', 'visita', 'asamblea', 'entrega', 'volanteo'],
      etiqueta: (v) => (ACTIVIDAD_PROMO[v] || { etiqueta: v }).etiqueta,
      color:    (v) => (ACTIVIDAD_PROMO[v] || { color: '#555' }).color,
    },
    tooltip: (p) => ({
      titulo: p.actividad_nombre || 'Actividad',
      filas: [
        ['Tipo', p.tipo || '—'],
        ['Sección', p.seccion != null ? String(p.seccion) : '—'],
        ['Colonia', p.colonia || '—'],
        ['Fecha', p.fecha || '—'],
        ['Brigada', p.lider_brigada || '—'],
        ...(p.n_fotos ? [['Fotos', String(p.n_fotos)]] : []),
      ],
    }),
  },

  // Rutas de brigada: capa de líneas.
  {
    id: 'promocion_rutas',
    nombre: 'Rutas de brigada',
    grupo: 'promocion',
    escala: 'seccion',
    geom: 'linea',
    endpoint: '/api/geoportal/promocion-rutas',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    estilo: { color: '#6C3483', weight: 3 },
    tooltip: (p) => ({
      titulo: p.brigada || 'Ruta',
      filas: [
        ['Responsable', p.responsable || '—'],
        ['Fecha', p.fecha_ruta || '—'],
        ['Sección', p.seccion != null ? String(p.seccion) : '—'],
        ['Colonia', p.colonia || '—'],
      ],
    }),
  },

  // ───────── MOVILIZACIÓN Y DEFENSA DEL VOTO ─────────
  // Votantes movilizados por sección: coroplético continuo por confirmados (más = rojo, menos = blanco).
  {
    id: 'movilizacion_votantes',
    nombre: 'Votantes movilizados',
    grupo: 'movilizacion',
    escala: 'seccion',
    geom: 'poligono',
    endpoint: '/api/geoportal/movilizacion-votantes',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    continua: { campo: 'confirmados', metaMin: 'min_conf', metaMax: 'max_conf', rampa: BR },
    leyendaGradiente: {
      colores: ['#ffffff', '#d14040'],
      etiquetaMin: 'Menos', etiquetaMax: 'Más',
      metaMin: 'min_conf', metaMax: 'max_conf',
    },
    tooltip: (p) => ({
      titulo: `Sección ${p.seccion}`,
      filas: [
        ['Contactados', p.contactados != null ? num(p.contactados) : '—'],
        ['Confirmados', p.confirmados != null ? num(p.confirmados) : '—'],
      ],
    }),
  },
];

// Utilidad para el motor: capas de un grupo, en orden.
export const capasDeGrupo = (grupo) => CAPAS.filter((c) => c.grupo === grupo);
