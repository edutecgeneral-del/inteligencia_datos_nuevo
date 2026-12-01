// REGISTRO DECLARATIVO DE CAPAS del geoportal.
// El motor del mapa (GeoportalMapa) no conoce ninguna capa concreta: las pinta desde
// estos descriptores. Agregar una capa nueva = agregar un descriptor aquí + su función SQL.
// Cada sección del módulo (base/electoral/promocion/campo/movilizacion) es un GRUPO de capas.

// Grupos y su orden de aparición en el panel.
// El shell (PanelGeoportal) DERIVA las secciones de esta lista, sin nombres escritos a mano:
//   · compartido: true  → el grupo acompaña a TODAS las secciones (p. ej. capas base).
//   · cada grupo sin `compartido` es una SECCIÓN = grupos compartidos + ese grupo.
//   · panelModulo: true → la sección tiene panel derecho de módulo (métricas generales
//                         arriba, aun sin capa encendida).
//   · panoramaGeneral: true → la sección muestra el widget "Métricas generales" (panel inferior).
//   · subgrupos: [...]  → el panel izquierdo divide la sección en estos encabezados
//                         colapsables; cada capa elige el suyo con `subgrupo`.
// Opción de capa para el panel derecho de Promoción (sólo detalle de la capa; las métricas
// generales viven en el panel inferior "Panorama general"):
//   · panelDetalle: 'brigadeo' | 'promocion' → qué detalle propio muestra la capa.
//   · campoFecha: 'fecha' → propiedad de fecha de cada registro; habilita el filtro por rango.
// Agregar una sección nueva = agregar un grupo aquí + sus capas en CAPAS.
export const GRUPOS = [
  { id: 'base',         titulo: 'Capas base', compartido: true },
  { id: 'electoral',    titulo: 'Mapa electoral' },
  { id: 'promocion',    titulo: 'Promoción del voto',     panoramaGeneral: true,
    // Subgrupos: la sección se muestra dividida en estos encabezados (el título del grupo
    // sólo da nombre a la pestaña). Cada capa se asigna con `subgrupo` en CAPAS.
    subgrupos: [
      { id: 'promo_secciones', titulo: 'Avance por sección' },
      { id: 'promo_otras',   titulo: 'Otras actividades' },
    ] },
  // Inteligencia de campo (bloque 8a): todo lo que era brigadeo — sus capas, sus métricas y su
  // panorama — vive aquí y ya NO cuenta en el avance ni la cobertura de Promoción del voto.
  { id: 'campo',        titulo: 'Inteligencia de campo',  panoramaGeneral: true },
  { id: 'movilizacion', titulo: 'Movilización y defensa', panelModulo: true,
    // Aviso fijo bajo el encabezado de la sección en el panel de capas.
    aviso: 'Este apartado solo está operativo el día de la jornada electoral.' },
];

// KPIs del encabezado del geoportal (barra bajo las pestañas de sección). Declarativos: el
// componente KpisEncabezado sólo lee estos descriptores. `seccion` = la sección del geoportal
// donde se muestran (Promoción del voto o Inteligencia de campo); en las demás no hay barra. Todos respetan el ámbito del tenant
// y el calendario de su módulo (`fecha`: 'brigadeo' | 'promocion').
//   · campo   → lee un campo de las métricas del módulo.
//   · suma    → suma esos campos sobre todas las filas del desglose por brigadista.
//   · cuenta  → cuenta los registros de una capa de puntos cuyo `campo` valga `valor`.
//   · raiz    → con `campo`, lo lee en la raíz de la respuesta (no dentro de `metricas`).
//   · formato → 'pct' muestra el valor como porcentaje.
// Brigada = grupo con líder de brigada que solo hace brigadeo; equipo = grupo con líder de
// equipo que hace las demás actividades.
export const KPIS_ENCABEZADO = [
  { id: 'avance_general', seccion: 'promocion', etiqueta: 'Avance general', fecha: 'promocion',
    fuente: 'promocion-metricas', campo: 'avance_general', raiz: true, formato: 'pct' },
  { id: 'cobertura', seccion: 'promocion', etiqueta: 'Cobertura', fecha: 'promocion',
    fuente: 'promocion-metricas', campo: 'cobertura', raiz: true, formato: 'pct' },
  { id: 'brigadas_activas', seccion: 'campo', etiqueta: 'Brigadas activas', fecha: 'brigadeo',
    fuente: 'brigadeo-metricas', campo: 'brigadas_activas' },
  { id: 'equipos_activos', seccion: 'promocion', etiqueta: 'Equipos activos', fecha: 'promocion',
    fuente: 'promocion-metricas', campo: 'equipos_activos', raiz: true },
  { id: 'dialogos_totales', seccion: 'campo', etiqueta: 'Diálogos totales', fecha: 'brigadeo',
    fuente: 'brigadeo-por-brigadista', suma: ['efectivos', 'rechazados', 'cancelados'] },
  { id: 'eventos_promocion', seccion: 'promocion', etiqueta: 'Eventos de promoción del voto', fecha: 'promocion',
    fuente: 'promocion-puntos', cuenta: { campo: 'actividad', valor: 'visita' } },
];

// Actividades de promoción (mismas claves/colores que el catálogo core.campana_actividad_cat).
export const ACTIVIDAD_PROMO = {
  perifoneo: { etiqueta: 'Perifoneo',            color: '#8a4fc4' },
  lona:      { etiqueta: 'Lona colocada',        color: '#e0952a' },
  visita:    { etiqueta: 'Promoción del voto',   color: '#9d1c2e' },
  asamblea:  { etiqueta: 'Asamblea',             color: '#1baf7a' },
  entrega:   { etiqueta: 'Entrega de apoyos',    color: '#c46a1b' },
  volanteo:  { etiqueta: 'Volanteo',             color: '#2E86C1' },
};

// Helpers de formato para los tooltips (una sola forma de escribir números/porcentajes).
const num = (v) => (v == null ? '—' : Number(v).toLocaleString('es-MX'));
const pct = (v) => (v == null ? '—' : `${Number(v).toFixed(1)}%`);
const signo = (v) => (v == null ? '—' : `${v > 0 ? '+' : ''}${Number(v).toFixed(1)} pts`);

// Tooltip de una sección de Promoción del voto: cobertura, avance y, por actividad, si ya se
// realizó (✓) o no (✗) con lo realizado contra su meta y su unidad. Meta 0 = no aplica.
// `act` viene de la capa: [{ k, nom, u, m, r, n }] (meta, realizado, registros).
function tooltipSeccionPromo(p) {
  const filas = [
    ['Cobertura', p.cobertura != null ? `${pct(p.cobertura)} (${p.hechas} de ${p.con_meta} actividades)` : 'Sin metas'],
    ['Avance de metas', p.avance != null ? pct(p.avance) : '—'],
  ];
  if (p.prioritaria) filas.push(['Prioritaria', 'Sí']);
  (p.act || []).forEach((a) => {
    let v;
    if (a.m === 0) v = 'No aplica';
    else if (a.n > 0) v = `✓ ${num(a.r)}${a.m ? ` / ${num(a.m)}` : ''} ${a.u}`;
    else v = a.m ? `✗ 0 / ${num(a.m)} ${a.u}` : '✗ Sin registro';
    filas.push([a.nom, v]);
  });
  return { titulo: `Sección ${p.seccion}`, filas };
}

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

// Paleta de la capa de puntos de movilización, por estatus de la persona (fase 6c: una persona =
// un registro que avanza; la clave interna 'confirmado' se muestra como «Votó»).
// 'invalido' = punto marcado no válido por el coordinador (se pinta atenuado).
export const ESTATUS_MOV = {
  confirmado:   { etiqueta: 'Votó',                     color: '#2e9e5b' },
  transportado: { etiqueta: 'Transportado (en camino)', color: '#e0a52a' },
  contactado:   { etiqueta: 'Contactado',               color: '#5b8def' },
  invalido:     { etiqueta: 'Inválido',               color: '#bdbbb3' },
};

// Brigadeo puerta a puerta: efectivo vs no efectivo (para color y filtro de la capa).
export const BRIGADEO_EFECTIVO = {
  efectivo:    { etiqueta: 'Efectivo',    color: '#2e9e5b' }, // verde
  no_efectivo: { etiqueta: 'No efectivo', color: '#d1434a' }, // rojo
};

// Semáforo de movilización por casilla (personas que votaron vs meta de la casilla).
// Incidencias de la jornada (Defensa del voto, 7b): gravedad en semáforo que elige quien
// reporta; la casilla toma el color de su incidencia abierta más grave.
export const GRAVEDAD_INCIDENCIA = {
  rojo:     { etiqueta: 'Grave (se detuvo o hay riesgo)', color: '#d14040' },
  amarillo: { etiqueta: 'Media (afecta, la casilla sigue)', color: '#e0a52a' },
  verde:    { etiqueta: 'Leve (no afecta la votación)',   color: '#2e9e5b' },
  atendida: { etiqueta: 'Atendidas',                       color: '#9a94ab' },
};

// Actas de casilla (Defensa del voto, 7c): estado del acta de cada casilla del ámbito.
export const ESTADO_ACTA_CAPA = {
  verificada:     { etiqueta: 'Acta verificada',        color: '#2e9e5b' },
  capturada:      { etiqueta: 'Acta por verificar',     color: '#5b8def' },
  inconsistencia: { etiqueta: 'Acta con inconsistencia', color: '#e0a52a' },
  sin_acta:       { etiqueta: 'Sin acta',               color: '#bdbbb3' },
};

export const SEMAFORO_MOV = {
  verde:    { etiqueta: 'Verde (>80% de meta)',   color: '#2e9e5b' },
  amarillo: { etiqueta: 'Amarillo (50–80%)',      color: '#e0a52a' },
  rojo:     { etiqueta: 'Rojo (<50%)',            color: '#d1434a' },
  sin_meta: { etiqueta: 'Sin meta',               color: '#bdbbb3' },
};

// Familias de casilla (capa base): normalizadas en la columna casilla_familia.
export const FAMILIA_CASILLA = {
  basica:         { etiqueta: 'Básica',         color: '#2b6cb0' },
  contigua:       { etiqueta: 'Contigua',       color: '#38a169' },
  extraordinaria: { etiqueta: 'Extraordinaria', color: '#dd6b20' },
  especial:       { etiqueta: 'Especial',       color: '#805ad5' },
};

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
    // Panel derecho (top/bottom + cifras del ámbito).
    resumen: {
      id: (p) => p.seccion_id,
      nombre: (p) => `Sección ${p.seccion}`,
      campos: ['lista_nominal', 'participacion', 'brecha_participacion'],
      unidad: 'sección', unidadPlural: 'secciones',
      vista: 'base', // cifras: nº + lista nominal + participación general; gráfica: participación
    },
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
    id: 'casillas_base',
    nombre: 'Casillas',
    grupo: 'base',
    escala: 'seccion',
    geom: 'punto',
    radio: 5,
    endpoint: '/api/geoportal/casillas-base',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    categoria: {
      campo: 'familia',
      valores: ['basica', 'contigua', 'extraordinaria', 'especial'],
      etiqueta: (v) => (FAMILIA_CASILLA[v] || { etiqueta: v }).etiqueta,
      color:    (v) => (FAMILIA_CASILLA[v] || { color: '#555' }).color,
    },
    tooltip: (p) => ({
      titulo: `Casilla ${p.casilla}`,
      filas: [
        ['Tipo', p.tipo || '—'],
        ['Sección', p.seccion != null ? String(p.seccion) : '—'],
        ['Ubicación', p.ubicacion || '—'],
        ['Lista nominal', p.lista_nominal != null ? num(p.lista_nominal) : '—'],
        ['Urna electrónica', p.urna ? 'Sí' : 'No'],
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
    resumen: {
      id: (p) => p.ut_id,
      nombre: (p) => p.nombre,
      campos: ['lista_nominal', 'participacion', 'brecha_participacion'],
      unidad: 'colonia', unidadPlural: 'colonias',
      vista: 'base',
    },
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
    resumen: {
      id: (p) => p.seccion_id,
      nombre: (p) => `Sección ${p.seccion}`,
      campos: ['participacion', 'brecha_participacion'],
      unidad: 'sección', unidadPlural: 'secciones',
      vista: 'brecha', // cifra: media del ámbito; gráfica: brecha (divergente)
    },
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
    oculta: true,   // ocultada del panel (punto 2), sigue existiendo
    grupo: 'electoral',
    escala: 'ut',
    geom: 'poligono',
    endpoint: '/api/geoportal/ut-base',
    activaPorDefecto: false,
    claveFiltro: (p) => p.nombre,
    resumen: {
      id: (p) => p.ut_id,
      nombre: (p) => p.nombre,
      campos: ['participacion', 'brecha_participacion'],
      unidad: 'colonia', unidadPlural: 'colonias',
      vista: 'brecha',
    },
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
    oculta: true,   // ocultada del panel (punto 2), sigue existiendo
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

  // ───────── INTELIGENCIA DE CAMPO ─────────
  // Resultados del cuestionario: UNA capa para todas las preguntas; la pregunta y «qué mostrar»
  // se eligen en sus controles (PanelGeoportal → ControlesCuestionario). El color de cada sección
  // ya viene calculado del servidor (props.color); gris = sin datos o pocos datos.
  {
    id: 'campo_resultados',
    nombre: 'Resultados del cuestionario',
    grupo: 'campo',
    escala: 'seccion',
    geom: 'poligono',
    endpoint: '/api/geoportal/campo-resultados',
    parametros: true,      // est.params → query (pregunta, modo, brigada, version)
    usaRangoFecha: true,   // respeta el rango de fechas de Inteligencia de campo
    cuestionario: true,
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    controles: { transparencia: true },
    estiloPorFeature: (p, est) => ({
      color: '#ffffff', weight: 1, opacity: 1,
      fillColor: p.color || '#d5d9de',
      fillOpacity: (p.sin_datos ? 0.3 : 0.85) * (est.opacidad ?? 1),
    }),
    tooltip: (p) => ({ titulo: `Sección ${p.seccion}`, filas: p.filas || [['Respuestas', String(p.n ?? 0)]] }),
  },

  // ───────── PROMOCIÓN DEL VOTO ─────────
  // Conocimiento del candidato por SECCIÓN (coropleta: % que conoce sobre diálogos efectivos).
  {
    id: 'conocimiento_seccion',
    nombre: 'Conocimiento del candidato (sección)',
    grupo: 'campo',
    escala: 'seccion',
    geom: 'poligono',
    endpoint: '/api/geoportal/conocimiento-seccion',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    continua: { campo: 'pct', metaMin: 'pct_min', metaMax: 'pct_max',
                rampa: RG },
    leyendaGradiente: {
      colores: ['#d1434a', '#e0a52a', '#2e9e5b'],
      etiquetaMin: '0%', etiquetaMax: '100%', metaMin: 'pct_min', metaMax: 'pct_max',
    },
    conocimiento: { unidad: 'seccion' },
    tooltip: (p) => ({
      titulo: `Sección ${p.seccion}`,
      filas: [
        ['Conoce al candidato', p.pct != null ? `${p.pct}%` : 'Sin datos'],
        ['Conocen', p.conocen != null ? String(p.conocen) : '—'],
        ['Diálogos efectivos', p.efectivos != null ? String(p.efectivos) : '—'],
      ],
    }),
  },

  // Conocimiento del candidato por UT-COLONIA (colonia real por GPS de cada visita).
  {
    id: 'conocimiento_ut',
    nombre: 'Conocimiento del candidato (UT-colonia)',
    grupo: 'campo',
    escala: 'ut',
    geom: 'poligono',
    endpoint: '/api/geoportal/conocimiento-ut',
    activaPorDefecto: false,
    claveFiltro: (p) => p.nombre,
    continua: { campo: 'pct', metaMin: 'pct_min', metaMax: 'pct_max',
                rampa: RG },
    leyendaGradiente: {
      colores: ['#d1434a', '#e0a52a', '#2e9e5b'],
      etiquetaMin: '0%', etiquetaMax: '100%', metaMin: 'pct_min', metaMax: 'pct_max',
    },
    conocimiento: { unidad: 'ut' },
    tooltip: (p) => ({
      titulo: p.nombre || 'Colonia',
      filas: [
        ['Conoce al candidato', p.pct != null ? `${p.pct}%` : 'Sin datos'],
        ['Conocen', p.conocen != null ? String(p.conocen) : '—'],
        ['Diálogos efectivos', p.efectivos != null ? String(p.efectivos) : '—'],
      ],
    }),
  },

  // Indicadores por sección (fase 6b), acumulados a la fecha del calendario:
  //   · cobertura = actividades ya realizadas / actividades con meta en la sección
  //     (100% si ya se hicieron todas aunque no se cumpla la meta; 0% si ninguna).
  //   · avance    = promedio del avance de cada actividad contra su meta (tope 100%).
  // Las dos capas comparten el endpoint (una sola descarga) y el mismo tooltip, que dice
  // qué actividades se realizaron en la sección. Sin meta = gris.
  {
    id: 'promocion_cobertura',
    nombre: 'Cobertura por sección',
    grupo: 'promocion',
    subgrupo: 'promo_secciones',
    panelDetalle: 'promocion',
    fechaPromocion: true,
    escala: 'seccion',
    geom: 'poligono',
    endpoint: '/api/geoportal/promocion-cobertura',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    continua: { campo: 'cobertura', metaMin: 'min_pct', metaMax: 'max_pct' },
    leyendaGradiente: {
      colores: ['#d14040', '#e0a52a', '#2e9e5b'],
      etiquetaMin: 'Ninguna actividad', etiquetaMax: 'Todas',
      metaMin: 'min_pct', metaMax: 'max_pct', formato: (x) => ` (${Number(x)}%)`,
    },
    tooltip: (p) => tooltipSeccionPromo(p),
  },
  {
    id: 'promocion_avance',
    nombre: 'Avance de metas por sección',
    grupo: 'promocion',
    subgrupo: 'promo_secciones',
    panelDetalle: 'promocion',
    fechaPromocion: true,
    escala: 'seccion',
    geom: 'poligono',
    endpoint: '/api/geoportal/promocion-cobertura',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    continua: { campo: 'avance', metaMin: 'min_pct', metaMax: 'max_pct' },
    leyendaGradiente: {
      colores: ['#d14040', '#e0a52a', '#2e9e5b'],
      etiquetaMin: 'Sin avance', etiquetaMax: 'Metas cumplidas',
      metaMin: 'min_pct', metaMax: 'max_pct', formato: (x) => ` (${Number(x)}%)`,
    },
    tooltip: (p) => tooltipSeccionPromo(p),
  },

  // Puntos de actividad: círculo coloreado por tipo de actividad, con filtro por actividad.
  {
    id: 'promocion_puntos',
    nombre: 'Otras actividades',
    grupo: 'promocion',
    subgrupo: 'promo_otras',
    panelDetalle: 'promocion',
    escala: 'seccion',
    geom: 'punto',
    radio: 5,
    endpoint: '/api/geoportal/promocion-puntos',
    fechaPromocion: true,
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    categoria: {
      campo: 'actividad',
      valores: ['perifoneo', 'lona', 'visita', 'asamblea', 'entrega', 'volanteo'],
      etiqueta: (v) => (ACTIVIDAD_PROMO[v] || { etiqueta: v }).etiqueta,
      color:    (v) => (ACTIVIDAD_PROMO[v] || { color: '#555' }).color,
    },
    // Vista por capturista: barras apiladas por capturista, segmentadas por tipo de actividad.
    // El agente debe coincidir con la propiedad que expone la capa ('capturista').
    desglose: { agente: 'capturista', unidad: 'actividades' },
    tooltip: (p) => {
      // La cantidad sólo aplica a las actividades que la piden; se rotula con su unidad.
      const unidad = p.unidad ? p.unidad.charAt(0).toUpperCase() + p.unidad.slice(1) : 'Cantidad';
      return {
      titulo: p.actividad_nombre || 'Actividad',
      filas: [
        ['Tipo', p.tipo || '—'],
        ['Sección', p.seccion != null ? String(p.seccion) : '—'],
        ['Colonia', p.colonia || '—'],
        ['Fecha', p.fecha || '—'],
        ['Líder de equipo', p.lider_equipo || p.lider_brigada || '—'],
        ...(p.pide_cantidad && p.cantidad != null ? [[unidad, num(p.cantidad)]] : []),
        ...(p.duracion_min != null ? [['Duración', `${num(p.duracion_min)} min`]] : []),
        ...(p.asistentes != null ? [['Asistentes', num(p.asistentes)]] : []),
        ...(p.n_fotos ? [['Fotos', String(p.n_fotos)]] : []),
      ],
      };
    },
  },

  // Rutas de brigada: capa de líneas.
  {
    id: 'promocion_rutas',
    nombre: 'Rutas de brigada',
    grupo: 'campo',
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

  // Brigadeo puerta a puerta: cada punto es una vivienda visitada / persona entrevistada.
  {
    id: 'brigadeo_puntos',
    nombre: 'Brigadeos',
    grupo: 'campo',
    panelDetalle: 'brigadeo',
    campoFecha: 'fecha',   // propiedad con la fecha del registro (filtro por rango de fechas)
    escala: 'seccion',
    geom: 'punto',
    radio: 5,
    endpoint: '/api/geoportal/brigadeo-puntos',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    // Color y filtro por efectivo / no efectivo (derivado de 'efectivo' bool en las props).
    categoria: {
      campo: 'efectivo_cat',
      valores: ['efectivo', 'no_efectivo'],
      etiqueta: (v) => (BRIGADEO_EFECTIVO[v] || { etiqueta: v }).etiqueta,
      color:    (v) => (BRIGADEO_EFECTIVO[v] || { color: '#555' }).color,
    },
    tooltip: (p) => ({
      titulo: p.efectivo ? 'Diálogo efectivo' : 'No efectivo',
      filas: [
        ['Brigadista', p.brigadista || '—'],
        ['Coordinador', p.coordinador || '—'],
        ['N.º de brigada', p.num_brigada || '—'],
        ['Diálogo', p.efectivo ? 'Efectivo' : 'No efectivo'],
        ['Fecha', p.fecha || '—'],
        // Respuestas abiertas del cuestionario (recortadas; completas en el detalle del punto).
        ...(Array.isArray(p.abiertas) ? p.abiertas.map((x) => [
          x.pregunta.length > 40 ? `${x.pregunta.slice(0, 39)}…` : x.pregunta,
          x.texto.length > 80 ? `${x.texto.slice(0, 79)}…` : x.texto]) : []),
      ],
    }),
  },


  // ───────── MOVILIZACIÓN Y DEFENSA DEL VOTO ─────────
  // Votantes movilizados por sección: coroplético continuo por personas que votaron.
  {
    id: 'movilizacion_votantes',
    nombre: 'Votantes movilizados',
    grupo: 'movilizacion',
    escala: 'seccion',
    geom: 'poligono',
    endpoint: '/api/geoportal/movilizacion-votantes',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    continua: { campo: 'confirmados', metaMin: 'min_conf', metaMax: 'max_conf', rampa: RG },
    leyendaGradiente: {
      colores: ['#d14040', '#e0a52a', '#2e9e5b'],
      etiquetaMin: 'Menos', etiquetaMax: 'Más',
      metaMin: 'min_conf', metaMax: 'max_conf',
    },
    tooltip: (p) => ({
      titulo: `Sección ${p.seccion}`,
      filas: [
        ['Votaron', p.confirmados != null ? num(p.confirmados) : '—'],
        ['Meta', p.meta != null ? num(p.meta) : '—'],
        ['Avance', p.pct != null ? `${p.pct}%` : '—'],
      ],
    }),
  },

  // Votantes movilizados (PUNTOS): cada persona, coloreada por estatus; inválidos atenuados.
  {
    id: 'movilizacion_puntos',
    nombre: 'Votantes (puntos)',
    grupo: 'movilizacion',
    escala: 'seccion',
    geom: 'punto',
    radio: 5,
    endpoint: '/api/geoportal/movilizacion-puntos',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    categoria: {
      campo: 'clase',
      valores: ['confirmado', 'transportado', 'contactado', 'invalido'],
      etiqueta: (v) => (ESTATUS_MOV[v] || { etiqueta: v }).etiqueta,
      color:    (v) => (ESTATUS_MOV[v] || { color: '#555' }).color,
    },
    // Vista "Por brigadista": barras apiladas por capturista, segmentadas por la categoría de arriba.
    desglose: { agente: 'capturista', unidad: 'votantes' },
    tooltip: (p) => ({
      titulo: p.valido === false ? 'Punto inválido' : (ESTATUS_MOV[p.estatus]?.etiqueta || 'Votante'),
      filas: [
        ['Estatus', ESTATUS_MOV[p.estatus]?.etiqueta || p.estatus || '—'],
        ...(p.transportado ? [['Transporte', 'Sí']] : []),
        ['Brigadista', p.capturista || '—'],
        ['Sección', p.seccion != null ? String(p.seccion) : '—'],
        ['Casilla', p.casilla || '—'],
        ...(p.valido === false ? [['Validez', 'Marcado inválido']] : []),
      ],
    }),
  },

  // Casillas (PUNTOS reales del catálogo INE): coloreadas por su semáforo de movilización.
  {
    id: 'movilizacion_casillas',
    nombre: 'Casillas (semáforo)',
    grupo: 'movilizacion',
    escala: 'seccion',
    geom: 'punto',
    radio: 6,
    endpoint: '/api/geoportal/movilizacion-casillas',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    categoria: {
      campo: 'semaforo',
      valores: ['verde', 'amarillo', 'rojo', 'sin_meta'],
      etiqueta: (v) => (SEMAFORO_MOV[v] || { etiqueta: v }).etiqueta,
      color:    (v) => (SEMAFORO_MOV[v] || { color: '#555' }).color,
    },
    // Vista "Por responsable de casilla" (selector en el panel, como brigadistas en actividades).
    desglose: { agente: 'responsable', unidad: 'responsable' },
    tooltip: (p) => ({
      titulo: `Casilla ${p.casilla}`,
      filas: [
        ['Tipo', p.tipo || '—'],
        ['Sección', p.seccion != null ? String(p.seccion) : '—'],
        ['Responsable', p.responsable || '—'],
        ['Votaron', p.confirmados != null ? String(p.confirmados) : '—'],
        ['Meta', p.meta != null ? String(p.meta) : '—'],
        ['Avance', p.pct != null ? `${p.pct}%` : '—'],
        ['Ubicación', p.ubicacion || '—'],
      ],
    }),
  },

  // Incidencias de la jornada (Defensa del voto): un punto por casilla con incidencias,
  // del color de su incidencia abierta más grave.
  {
    id: 'defensa_incidencias',
    nombre: 'Incidencias de la jornada',
    grupo: 'movilizacion',
    escala: 'seccion',
    geom: 'punto',
    radio: 7,
    endpoint: '/api/geoportal/defensa-incidencias',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    categoria: {
      campo: 'gravedad',
      valores: ['rojo', 'amarillo', 'verde', 'atendida'],
      etiqueta: (v) => (GRAVEDAD_INCIDENCIA[v] || { etiqueta: v }).etiqueta,
      color:    (v) => (GRAVEDAD_INCIDENCIA[v] || { color: '#555' }).color,
    },
    tooltip: (p) => ({
      titulo: `Casilla ${p.seccion ?? ''} ${p.tipo_casilla || ''}`.trim(),
      filas: [
        ['Incidencias', `${p.incidencias ?? 0} (${p.abiertas ?? 0} abiertas)`],
        ['Más grave abierta', p.gravedad === 'atendida' ? 'Todas atendidas' : (GRAVEDAD_INCIDENCIA[p.gravedad]?.etiqueta || '—')],
        ['Última', p.ultimo_tipo || '—'],
        ['Hora', p.ultima ? new Date(p.ultima).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }) : '—'],
        ['Ubicación', p.ubicacion || '—'],
      ],
    }),
  },

  // Actas de casilla: todas las casillas del ámbito por estado de su acta (conteo rápido).
  {
    id: 'defensa_actas',
    nombre: 'Actas de casilla',
    grupo: 'movilizacion',
    escala: 'seccion',
    geom: 'punto',
    radio: 5,
    endpoint: '/api/geoportal/defensa-actas',
    activaPorDefecto: false,
    claveFiltro: (p) => String(p.seccion),
    categoria: {
      campo: 'estado',
      valores: ['verificada', 'capturada', 'inconsistencia', 'sin_acta'],
      etiqueta: (v) => (ESTADO_ACTA_CAPA[v] || { etiqueta: v }).etiqueta,
      color:    (v) => (ESTADO_ACTA_CAPA[v] || { color: '#555' }).color,
    },
    tooltip: (p) => ({
      titulo: `Casilla ${p.seccion ?? ''} ${p.tipo_casilla || ''}`.trim(),
      filas: [
        ['Acta', ESTADO_ACTA_CAPA[p.estado]?.etiqueta || '—'],
        ...(p.total != null ? [['Total de votos', num(p.total)], ['Primer lugar', p.primero || '—']] : []),
        ['Ubicación', p.ubicacion || '—'],
      ],
    }),
  },
];

// Utilidad para el motor: capas de un grupo, en orden.
export const capasDeGrupo = (grupo) => CAPAS.filter((c) => c.grupo === grupo && !c.oculta);
