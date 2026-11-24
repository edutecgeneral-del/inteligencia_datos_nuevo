// lib/cuestionario.js — Cuestionario de Inteligencia de campo (fase 8 · bloque 8c).
//
// Definición (jsonb):
//   { preguntas: [ {
//       clave, base?, tipo, texto, ayuda?, obligatoria, activa, archivada,
//       opciones?: [ { clave, etiqueta, color, base?, archivada } ],   (si_no, opcion_unica, opcion_multiple)
//       escala?:   { min, max, etiqueta_min, etiqueta_max },           (escala)
//       numero?:   { min, max },                                       (numero)
//       condicion?: { pregunta, opciones: [claves] }                    (mostrar solo si…)
//   } ] }
//
// Reglas:
//   · Preguntas BASE (las de la plantilla): no se quitan ni cambian de tipo; se pueden ocultar
//     (activa:false). Cada respuesta propia lleva su equivalencia `base` (una respuesta base).
//   · Lo que ya salió en una versión publicada no se borra: se ARCHIVA (deja de salir en la app y
//     sigue en los resultados). Así nunca se rompen los datos capturados.
//   · Las condiciones solo apuntan a preguntas ANTERIORES de opciones.
//   · {candidato} en el texto se cambia por el nombre del candidato propio de la campaña.

export const TIPOS = {
  si_no: "Sí / No",
  opcion_unica: "Opción única",
  opcion_multiple: "Opción múltiple",
  escala: "Escala",
  numero: "Número",
  texto: "Texto abierto",
  candidato: "Candidato (de la campaña)",
  tema: "Tema de debate (de la campaña)",
};
export const CON_OPCIONES = new Set(["si_no", "opcion_unica", "opcion_multiple"]);
export const MAX_PREGUNTAS = 40;
export const MAX_OPCIONES = 30;

const CLAVE = /^[a-z][a-z0-9_]{1,40}$/;
const COLOR = /^#[0-9a-fA-F]{6}$/;

export class ErrorCuestionario extends Error { constructor(m) { super(m); this.status = 422; } }
const falla = (m) => { throw new ErrorCuestionario(m); };
const txt = (v, max) => (typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "");
const ent = (v) => (v === "" || v === null || v === undefined ? null : Number.isInteger(Number(v)) ? Number(v) : NaN);

/**
 * Valida y normaliza una definición.
 * @param def        lo que manda el configurador
 * @param base       filas de core.campo_pregunta_base
 * @param publicadas definiciones de las versiones publicadas (para no borrar lo usado)
 */
export function validarDefinicion(def, base, publicadas = []) {
  const lista = Array.isArray(def?.preguntas) ? def.preguntas : falla("Falta la lista de preguntas");
  if (lista.length > MAX_PREGUNTAS) falla(`Máximo ${MAX_PREGUNTAS} preguntas`);
  const baseDe = Object.fromEntries(base.map((b) => [b.clave, b]));
  const vistas = new Map(); // clave → pregunta normalizada
  const salida = [];

  lista.forEach((p, i) => {
    const n = i + 1;
    const clave = typeof p?.clave === "string" ? p.clave : "";
    if (!CLAVE.test(clave)) falla(`La pregunta ${n} tiene una clave inválida`);
    if (vistas.has(clave)) falla(`La clave «${clave}» está repetida`);
    const b = baseDe[clave] || null;
    if (p.base && !b) falla(`La pregunta ${n} dice ser base pero no está en la plantilla`);
    const tipo = b ? b.tipo : p.tipo;
    if (!TIPOS[tipo]) falla(`La pregunta ${n} tiene un tipo inválido`);
    const texto = txt(p.texto, 200);
    if (texto.length < 3) falla(`La pregunta ${n} necesita texto`);
    const q = {
      clave, tipo, texto, ayuda: txt(p.ayuda, 200) || null,
      obligatoria: p.obligatoria !== false,
      activa: b ? p.activa !== false : true,
      archivada: b ? false : p.archivada === true,
      condicion: null,
    };
    if (b) q.base = b.clave;

    if (CON_OPCIONES.has(tipo)) {
      const ops = Array.isArray(p.opciones) ? p.opciones : [];
      if (ops.length > MAX_OPCIONES) falla(`La pregunta ${n} tiene más de ${MAX_OPCIONES} respuestas`);
      const basesValidas = new Set((b?.opciones || []).map((o) => o.clave));
      const claves = new Set();
      q.opciones = ops.map((o, j) => {
        const oc = typeof o?.clave === "string" ? o.clave : "";
        if (!CLAVE.test(oc)) falla(`La respuesta ${j + 1} de la pregunta ${n} tiene una clave inválida`);
        if (claves.has(oc)) falla(`La pregunta ${n} repite la respuesta «${oc}»`);
        claves.add(oc);
        const etiqueta = txt(o.etiqueta, 80);
        if (!etiqueta) falla(`La respuesta ${j + 1} de la pregunta ${n} necesita texto`);
        const color = COLOR.test(o.color || "") ? o.color.toLowerCase() : "#8a94a0";
        const r = { clave: oc, etiqueta, color, archivada: o.archivada === true };
        if (b) {
          if (!basesValidas.has(o.base)) falla(`En «${texto}», la respuesta «${etiqueta}» necesita su equivalencia con una respuesta base`);
          r.base = o.base;
        }
        return r;
      });
      if (q.opciones.filter((o) => !o.archivada).length < 2) falla(`«${texto}» necesita al menos dos respuestas`);
    }
    if (tipo === "escala") {
      const min = ent(p.escala?.min ?? 1), max = ent(p.escala?.max ?? 5);
      if (!Number.isInteger(min) || !Number.isInteger(max) || min < 0 || max > 10 || max - min < 2) {
        falla(`«${texto}»: la escala va de un número a otro (entre 0 y 10, al menos 3 puntos)`);
      }
      q.escala = { min, max, etiqueta_min: txt(p.escala?.etiqueta_min, 40) || null, etiqueta_max: txt(p.escala?.etiqueta_max, 40) || null };
    }
    if (tipo === "numero") {
      const min = ent(p.numero?.min), max = ent(p.numero?.max);
      if (Number.isNaN(min) || Number.isNaN(max) || (min != null && max != null && min > max)) falla(`«${texto}»: el rango no es válido`);
      q.numero = { min, max };
    }
    if (p.condicion?.pregunta) {
      const madre = vistas.get(p.condicion.pregunta);
      if (!madre) falla(`«${texto}»: la condición debe apuntar a una pregunta anterior`);
      if (!CON_OPCIONES.has(madre.tipo)) falla(`«${texto}»: la condición solo puede usar una pregunta con respuestas`);
      const validas = new Set(madre.opciones.map((o) => o.clave));
      const elegidas = (Array.isArray(p.condicion.opciones) ? p.condicion.opciones : []).filter((c) => validas.has(c));
      if (!elegidas.length) falla(`«${texto}»: elige al menos una respuesta para la condición`);
      q.condicion = { pregunta: madre.clave, opciones: [...new Set(elegidas)] };
    }
    vistas.set(clave, q);
    salida.push(q);
  });

  // Las preguntas base no se quitan.
  for (const b of base) if (!vistas.has(b.clave)) falla(`La pregunta base «${b.texto}» no se puede quitar (puedes ocultarla)`);

  // Lo que ya se publicó no se borra: se archiva.
  for (const pub of publicadas) {
    for (const pp of pub?.preguntas || []) {
      const q = vistas.get(pp.clave);
      if (!q) falla(`«${pp.texto}» ya se publicó: no se puede borrar, archívala`);
      if (q.tipo !== pp.tipo) falla(`«${pp.texto}» ya se publicó: no se puede cambiar su tipo`);
      for (const po of pp.opciones || []) {
        if (!q.opciones?.some((o) => o.clave === po.clave)) falla(`La respuesta «${po.etiqueta}» de «${q.texto}» ya se publicó: archívala en lugar de borrarla`);
      }
    }
  }
  // Una pregunta archivada no puede ser condición de una activa.
  for (const q of salida) {
    if (q.condicion && vistas.get(q.condicion.pregunta)?.archivada && !q.archivada) {
      falla(`«${q.texto}» depende de una pregunta archivada`);
    }
  }
  return { preguntas: salida };
}

/** ¿Dos definiciones son iguales? (para saber si hay cambios sin publicar) */
export const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ─────────────────────────────────────────── respuestas (fase 8 · 8d)
// Mismas reglas que la app (frontend/src/cuestionarioCampo.jsx): una pregunta se pregunta si está
// activa, no archivada y cumple su condición.
const elegidas = (v) => (Array.isArray(v) ? v : v === undefined || v === null || v === "" ? [] : [v]).map(String);
export function preguntaVisible(q, resp) {
  if (q.archivada || q.activa === false) return false;
  if (!q.condicion) return true;
  return elegidas(resp[q.condicion.pregunta]).some((x) => q.condicion.opciones.includes(x));
}

/**
 * Valida las respuestas de una visita contra su versión del cuestionario.
 * Devuelve { respuestas: {clave: valor} (solo las que aplican), base: {columna: valor} }.
 * `catalogos` = { candidatos: Set(ids), temas: Set(ids) } de la campaña.
 */
export function validarRespuestas(def, base, entrada, catalogos = { candidatos: new Set(), temas: new Set() }) {
  const resp = entrada && typeof entrada === "object" ? entrada : {};
  const limpias = {};
  const columnas = {};
  const baseDe = Object.fromEntries(base.map((b) => [b.clave, b]));
  for (const q of def?.preguntas || []) {
    // Las columnas base de una pregunta que no se preguntó quedan vacías.
    if (q.base && baseDe[q.base]?.columna_visita) columnas[baseDe[q.base].columna_visita] = null;
    if (!preguntaVisible(q, limpias)) continue;
    const v = resp[q.clave];
    const vacia = v === undefined || v === null || v === "" || (Array.isArray(v) && !v.length);
    if (vacia) { if (q.obligatoria !== false) falla(`Falta responder «${q.texto}»`); continue; }
    const activas = new Set((q.opciones || []).filter((o) => !o.archivada).map((o) => o.clave));
    let valor;
    switch (q.tipo) {
      case "si_no": case "opcion_unica":
        if (!activas.has(String(v))) falla(`«${q.texto}»: respuesta no válida`);
        valor = String(v); break;
      case "opcion_multiple": {
        const xs = [...new Set(elegidas(v))];
        if (!xs.every((x) => activas.has(x))) falla(`«${q.texto}»: respuesta no válida`);
        valor = xs; break;
      }
      case "escala": {
        const n = Number(v);
        if (!Number.isInteger(n) || n < q.escala.min || n > q.escala.max) falla(`«${q.texto}»: debe ser de ${q.escala.min} a ${q.escala.max}`);
        valor = n; break;
      }
      case "numero": {
        const n = Number(v);
        if (!Number.isFinite(n)) falla(`«${q.texto}»: debe ser un número`);
        if ((q.numero?.min != null && n < q.numero.min) || (q.numero?.max != null && n > q.numero.max)) falla(`«${q.texto}»: fuera del rango permitido`);
        valor = n; break;
      }
      case "texto": valor = String(v).trim().slice(0, 1000); if (!valor && q.obligatoria !== false) falla(`Falta responder «${q.texto}»`); break;
      case "candidato": case "tema": {
        const set = q.tipo === "candidato" ? catalogos.candidatos : catalogos.temas;
        if (!set.has(String(v))) falla(`«${q.texto}»: respuesta no válida`);
        valor = String(v); break;
      }
      default: falla(`«${q.texto}»: tipo desconocido`);
    }
    limpias[q.clave] = valor;
    // Equivalencia con la respuesta base → columna de campana_visita.
    if (q.base && baseDe[q.base]?.columna_visita) {
      const op = (q.opciones || []).find((o) => o.clave === valor);
      const b = op?.base ?? null;
      columnas[baseDe[q.base].columna_visita] = q.tipo === "si_no" ? (b === "si" ? true : b === "no" ? false : null) : b;
    }
  }
  return { respuestas: limpias, base: columnas };
}
