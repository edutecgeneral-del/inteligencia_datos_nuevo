// lib/casillas.js
// Casillas que representa una persona, escritas como las escribe un coordinador:
//   "398-B", "398 C1", "0398-C1", "09-0398-B" → una casilla
//   "398"                                   → todas las casillas de la sección 398
//   "398-402"                               → todas las casillas de las secciones 398 a 402
// Separadas por coma, punto y coma, «|» o salto de línea. También se aceptan los nombres
// largos del tipo: «básica», «contigua 2», «especial 1», «extraordinaria 1».
// Se valida contra las casillas del ÁMBITO DE LA CAMPAÑA (core.casillas_de_ambito), así que
// funciona igual para un distrito, un municipio o una entidad.
import { SCHEMA } from "../db.js";

const MAX_SECCIONES_RANGO = 300;

const sinAcentos = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "");

// Normaliza el tipo de casilla a su sufijo de clave: B, C1, S1, E1, E1C2…
export function normalizaTipo(t) {
  let x = sinAcentos(t).toUpperCase().replace(/\s+/g, "");
  x = x.replace(/^BASICA$/, "B")
    .replace(/EXTRAORDINARIA(\d+)/g, "E$1")
    .replace(/CONTIGUA(\d+)/g, "C$1")
    .replace(/ESPECIAL(\d+)/g, "S$1");
  return x.replace(/([A-Z])0+(\d)/g, "$1$2");   // C01 → C1
}

// Convierte el texto en piezas {seccion, tipo} | {desde, hasta} | {error}.
export function parseCasillas(texto) {
  const piezas = [];
  for (const crudo of String(texto || "").split(/[,;|\n]+/)) {
    const t = sinAcentos(crudo).toUpperCase().trim().replace(/\s+/g, " ");
    if (!t) continue;
    let m;
    if ((m = t.match(/^(\d{1,4})\s*-\s*(\d{1,4})$/))) {
      // "09-0398" parece entidad-sección sin tipo, no un rango: mejor avisar que adivinar.
      if (/^0\d$/.test(m[1])) {
        piezas.push({ texto: crudo.trim(), error: "falta el tipo de casilla (ej. 09-0398-B); para un rango de secciones escribe 398-402" });
        continue;
      }
      let a = +m[1], b = +m[2]; if (a > b) [a, b] = [b, a];
      piezas.push({ texto: crudo.trim(), desde: a, hasta: b });
    } else if ((m = t.match(/^(\d{1,4})$/))) {
      piezas.push({ texto: crudo.trim(), seccion: +m[1], tipo: null });
    } else if ((m = t.match(/^(\d{1,2})\s*-\s*(\d{1,4})\s*-?\s*([A-Z][A-Z0-9 ]*)$/))) {
      piezas.push({ texto: crudo.trim(), entidad: +m[1], seccion: +m[2], tipo: normalizaTipo(m[3]) });
    } else if ((m = t.match(/^(\d{1,4})\s*-?\s*([A-Z][A-Z0-9 ]*)$/))) {
      piezas.push({ texto: crudo.trim(), seccion: +m[1], tipo: normalizaTipo(m[2]) });
    } else {
      piezas.push({ texto: crudo.trim(), error: "no se reconoce como casilla (ej. 398-B, 398 C1 o 398)" });
    }
  }
  return piezas;
}

// Etiqueta corta para mostrar una clave: "09-0398-C1" → "398 C1".
export function etiquetaCasilla(clave) {
  const m = String(clave || "").match(/^\d+-0*(\d+)-(.+)$/);
  return m ? `${m[1]} ${m[2]}` : String(clave || "");
}

// Índice de casillas del ámbito por sección (se carga una vez por petición).
export async function cargarIndiceCasillas(db, ambitoId) {
  const filas = (await db.query(
    `SELECT casilla_clave, seccion FROM ${SCHEMA}.casillas_de_ambito($1)`, [ambitoId])).rows;
  const porSeccion = new Map();
  for (const f of filas) {
    const s = Number(f.seccion);
    if (!porSeccion.has(s)) porSeccion.set(s, []);
    porSeccion.get(s).push(f.casilla_clave);
  }
  return porSeccion;
}

// Resuelve el texto contra un índice ya cargado. Devuelve { claves, errores }.
export function resolverConIndice(porSeccion, texto) {
  const piezas = parseCasillas(texto);
  const sufijo = (clave) => String(clave).split("-").slice(2).join("-");
  const entidadDe = (clave) => Number(String(clave).split("-")[0]);
  const claves = new Set();
  const errores = [];
  for (const p of piezas) {
    if (p.error) { errores.push(`«${p.texto}»: ${p.error}`); continue; }
    if (p.desde != null) {
      if (p.hasta - p.desde + 1 > MAX_SECCIONES_RANGO) {
        errores.push(`«${p.texto}»: el rango es demasiado grande (máximo ${MAX_SECCIONES_RANGO} secciones)`); continue;
      }
      let alguna = false;
      for (let s = p.desde; s <= p.hasta; s++) for (const c of porSeccion.get(s) || []) { claves.add(c); alguna = true; }
      if (!alguna) errores.push(`«${p.texto}»: ninguna de esas secciones es del ámbito de la campaña`);
      continue;
    }
    const lista = porSeccion.get(p.seccion);
    if (!lista) { errores.push(`«${p.texto}»: la sección ${p.seccion} no es del ámbito de la campaña`); continue; }
    if (p.entidad != null && entidadDe(lista[0]) !== p.entidad) {
      errores.push(`«${p.texto}»: la entidad ${p.entidad} no es la del ámbito de la campaña`); continue;
    }
    if (!p.tipo) { lista.forEach((c) => claves.add(c)); continue; }
    const hallada = lista.find((c) => sufijo(c) === p.tipo);
    if (hallada) claves.add(hallada);
    else errores.push(`«${p.texto}»: la sección ${p.seccion} no tiene casilla ${p.tipo} (tiene ${lista.map(sufijo).join(", ")})`);
  }
  return { claves: [...claves].sort(), errores };
}

// Atajo: carga el índice y resuelve. `db` es el pool o un cliente de transacción.
export async function resolverCasillas(db, ambitoId, texto) {
  if (!parseCasillas(texto).length) return { claves: [], errores: [] };
  return resolverConIndice(await cargarIndiceCasillas(db, ambitoId), texto);
}

// Texto de alcance para la persona: "Casilla 398 B" o "Representante general · 12 casillas".
export function alcanceRepresentante(claves) {
  if (!claves?.length) return null;
  return claves.length === 1 ? `Representante de casilla · ${etiquetaCasilla(claves[0])}`
    : `Representante general · ${claves.length} casillas`;
}
