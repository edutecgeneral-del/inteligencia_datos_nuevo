// lib/informeWord.js — Informe Word del Tracker de subcampañas (bloque S2).
//
// Toma la plantilla .docx de la campaña (core.informe_plantilla) y conserva todo lo que no es contenido:
// estilos, tema, numeración, encabezado con logo, pie con número de página y márgenes. Reemplaza el
// cuerpo con los apartados 01–08 del corte (core.tracker_informe) y la fecha del encabezado.
// Los colores de tablas y fichas se toman de la propia plantilla (con valores por omisión).
//
//   generarInforme(plantilla: Buffer, datos: objeto de tracker_informe, { cadencia }) → Buffer (.docx)
import { unzipSync, zipSync, strFromU8, strToU8 } from "fflate";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MES_C = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const SENT = [["positivo", "+ Pos.", "+ Positivo", "verde"], ["negativo", "− Neg.", "− Negativo", "rojo"],
              ["neutral", "= Neu.", "= Neutro", "gris"], ["sin", "? S. cl.", "? Sin clasificar", "tenue"]];
const CADENCIAS = {
  dia: { nombre: "diario", secciones: ["Resumen", "Universo analizado", "Temas principales", "Principales impulsores", "Alertas",
    "Seguimiento de temas", "Respuesta institucional y prioridades", "Anexo de registros"] },
  semana: { nombre: "semanal", secciones: ["Resumen ejecutivo", "Universo analizado", "Temas principales", "¿Qué tendencia cambió y por qué?",
    "Lectura de narrativas", "Seguimiento de temas", "Respuesta institucional y prioridades", "Anexo registro"] },
  mes: { nombre: "mensual", secciones: ["Resumen ejecutivo", "Universo analizado", "Temas principales", "Detonantes y explicación de cambios",
    "Lectura de narrativas", "Seguimiento de temas", "Respuesta institucional y prioridades", "Anexo registro"] },
};
export const CADENCIAS_INFORME = Object.keys(CADENCIAS);

// ───────────────────────────── fechas (texto YYYY-MM-DD; los días ya vienen en hora de México)
const partes = (s) => String(s).slice(0, 10).split("-").map(Number);
const diaLargo = (s, anio = false) => { const [y, m, d] = partes(s); return `${d} de ${MESES[m - 1]}${anio ? ` de ${y}` : ""}`; };
const diaCorto = (s) => { const [, m, d] = partes(s); return `${d} ${MES_C[m - 1]}`; };
function rango(desde, hasta, anio = false) {
  const [y1, m1, d1] = partes(desde), [y2, m2, d2] = partes(hasta);
  if (desde === hasta) return diaLargo(desde, anio);
  if (y1 === y2 && m1 === m2) return `${d1} al ${d2} de ${MESES[m2 - 1]}${anio ? ` de ${y2}` : ""}`;
  return `${diaLargo(desde)} al ${diaLargo(hasta)}${anio ? ` de ${y2}` : ""}`;
}
function rangoCorto(desde, hasta) {
  const [, m1, d1] = partes(desde), [, m2, d2] = partes(hasta);
  if (desde === hasta) return diaCorto(desde);
  return m1 === m2 ? `${d1}–${d2} ${MES_C[m2 - 1]}` : `${diaCorto(desde)}–${diaCorto(hasta)}`;
}
// fecha/hora UTC → día en Ciudad de México (UTC−6, sin horario de verano)
const diaMx = (iso) => new Date(new Date(iso).getTime() - 6 * 3600e3).toISOString().slice(0, 10);

const n = (v) => Number(v || 0).toLocaleString("es-MX");
const pct = (a, b) => (b ? `${(100 * a / b).toLocaleString("es-MX", { maximumFractionDigits: 1 })} %` : "—");

// ───────────────────────────── XML
const esc = (s) => String(s ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
  // caracteres de control no válidos en XML 1.0
  .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F￾￿]/g, "");

function run(t, { b, color, u, sz } = {}) {
  const pr = [b === true ? "<w:b/>" : b === false ? '<w:b w:val="0"/>' : "", color ? `<w:color w:val="${color}"/>` : "",
    sz ? `<w:sz w:val="${sz}"/>` : "", u ? '<w:u w:val="single"/>' : ""].join("");
  return `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ""}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
}

export function crearDocumento(plantilla) {
  const archivos = unzipSync(new Uint8Array(plantilla));
  const doc = archivos["word/document.xml"] && strFromU8(archivos["word/document.xml"]);
  if (!doc || !archivos["word/_rels/document.xml.rels"]) throw new Error("La plantilla no es un documento de Word válido");
  const estilos = archivos["word/styles.xml"] ? strFromU8(archivos["word/styles.xml"]) : "";
  const hay = (id) => estilos.includes(`w:styleId="${id}"`);
  // Colores de la plantilla (los que usa en sus tablas y fichas) con valores por omisión.
  const color = (re, def) => { const m = doc.match(re); return m ? m[1].toUpperCase() : def; };
  const C = {
    primario: color(/<w:tbl>[\s\S]*?w:fill="([0-9A-Fa-f]{6})"/, "982F48"),
    cabecera: color(/w:fill="([0-9A-Fa-f]{6})"(?:(?!<\/w:tc>)[\s\S])*?w:val="GAMTablacabecera"/, "8C3749"),
    borde: color(/<w:tcBorders>\s*<w:top w:val="single" w:sz="4" w:color="((?!982F48)[0-9A-Fa-f]{6})"/, "E7B5C3"),
    acento: color(/w:val="GAMFichatitulo"[\s\S]*?<w:color w:val="([0-9A-Fa-f]{6})"/, "6A1932"),
    subcabecera: "FAF0F3", ficha: color(/w:fill="([0-9A-Fa-f]{6})"(?:(?!<\/w:tc>)[\s\S])*?w:val="GAMFichatitulo"/, "FFF9FA"),
    total: "F5E4E9", verde: "22604F", rojo: "963749", gris: "495969", tenue: "6C6C6C", barraSin: "AFA8AD",
  };
  const rels = []; // hipervínculos nuevos
  const vinculo = (url) => { rels.push(url); return `rIdTrk${rels.length}`; };
  const estilo = (id) => (id && hay(id) ? `<w:pStyle w:val="${id}"/>` : "");

  function par(contenido, { style, after = 120, keepNext, jc, line, pageBreakBefore } = {}) {
    const pr = [estilo(style), keepNext ? "<w:keepNext/>" : "", "<w:keepLines/>",
      pageBreakBefore ? "<w:pageBreakBefore/>" : "",
      `<w:spacing w:after="${after}"${line ? ` w:line="${line}" w:lineRule="exact"` : ""}/>`, jc ? `<w:jc w:val="${jc}"/>` : ""].join("");
    return `<w:p><w:pPr>${pr}</w:pPr>${contenido}</w:p>`;
  }
  const texto = (t, o) => par(run(t), o);
  const pie = (t, o = {}) => par(run(t), { style: "GAMPie", after: 60, ...o });   // t: texto plano
  const enlace = (url, t, o = {}) => (url && /^https?:\/\//i.test(url)
    ? `<w:hyperlink r:id="${vinculo(url)}" w:history="1">${run(t, { color: C.acento, u: true, ...o })}</w:hyperlink>` : run(t, o));
  const espaciado = () => par("<w:r/>", { style: "GAMEspaciado", after: 0, line: 60, keepNext: true });

  const bordes = (c) => `<w:tcBorders><w:top w:val="single" w:sz="4" w:color="${c}"/><w:bottom w:val="single" w:sz="4" w:color="${c}"/>` +
    `<w:left w:val="single" w:sz="4" w:color="${c}"/><w:right w:val="single" w:sz="4" w:color="${c}"/></w:tcBorders>`;
  function celda(contenido, w, { fill = "FFFFFF", span, borde = C.borde, mar = [27, 75] } = {}) {
    return `<w:tc><w:tcPr><w:tcW w:type="dxa" w:w="${w}"/>${span ? `<w:gridSpan w:val="${span}"/>` : ""}<w:vAlign w:val="center"/>` +
      `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>${bordes(borde)}<w:tcMar><w:top w:w="${mar[0]}" w:type="dxa"/>` +
      `<w:bottom w:w="${mar[0]}" w:type="dxa"/><w:left w:w="${mar[1]}" w:type="dxa"/><w:right w:w="${mar[1]}" w:type="dxa"/></w:tcMar></w:tcPr>` +
      `${contenido}</w:tc>`;
  }
  function tabla(grid, filas) {
    const ancho = grid.reduce((a, b) => a + b, 0);
    return `<w:tbl><w:tblPr><w:tblW w:type="dxa" w:w="${ancho}"/><w:tblLayout w:type="fixed"/>` +
      `<w:tblLook w:firstColumn="1" w:firstRow="1" w:lastColumn="0" w:lastRow="0" w:noHBand="0" w:noVBand="1" w:val="04A0"/></w:tblPr>` +
      `<w:tblGrid>${grid.map((g) => `<w:gridCol w:w="${g}"/>`).join("")}</w:tblGrid>${filas.join("")}</w:tbl>`;
  }
  const fila = (celdas, { encabezado } = {}) => `<w:tr><w:trPr><w:cantSplit/>${encabezado ? '<w:tblHeader w:val="true"/>' : ""}</w:trPr>${celdas.join("")}</w:tr>`;
  // párrafo de celda de tabla
  const pc = (cont, { style = "GAMTablatexto", jc } = {}) =>
    par(cont, { style, after: 0, line: 210, jc });

  return { archivos, doc, C, rels, run, par, texto, pie, enlace, espaciado, celda, tabla, fila, pc, hay };
}

// Encabezado de apartado: «01 | Resumen»
function encabezado(D, num, titulo, { saltoAntes } = {}) {
  const { C } = D;
  const t = D.tabla([605, 9590], [D.fila([
    D.celda(D.par(D.run(num), { style: "GAMNumeración", after: 0, keepNext: true, jc: "center" }), 605, { fill: C.primario, borde: C.primario, mar: [67, 107] }),
    D.celda(D.par(D.run(titulo), { style: "Heading1", after: 0, keepNext: true }), 9590, { mar: [67, 107] }),
  ])]);
  return (saltoAntes ? '<w:p><w:r><w:br w:type="page"/></w:r></w:p>' : "") + t + D.espaciado();
}

// Ficha (tabla de una celda): título, líneas «Etiqueta  texto» y enlace al pie
function ficha(D, titulo, lineas, pieContenido) {
  const { C } = D;
  const cont = [D.par(D.run(titulo, { b: true, color: C.acento }), { style: "GAMFichatitulo", after: 60, line: 300 })];
  for (const l of lineas) {
    if (!l) continue;
    if (typeof l === "string") cont.push(D.par(D.run(l, { b: false }), { style: "GAMTablatexto", after: 80 }));
    else cont.push(D.par(D.run(`${l[0]}  `, { b: true, color: C.acento }) + D.run(l[1], { b: false }), { style: "GAMTablatexto", after: 80 }));
  }
  if (pieContenido) cont.push(D.par(pieContenido, { style: "GAMPie", after: 60 }));
  return D.tabla([10195], [D.fila([D.celda(cont.join(""), 10195, { fill: C.ficha, mar: [67, 107] })])]) + D.espaciado();
}

// Tabla de comparación (referencia vs corte) con n y proporciones de sentimiento
function tablaComparada(D, titulo, etRef, etAct, filas, total) {
  const { C } = D;
  const grid = [2650, 605, 792, 792, 792, 792, 605, 792, 792, 792, 792];
  const cab = (t, w, o = {}) => D.celda(D.pc(D.run(t, { b: false, color: o.color || "FFFFFF" }), { style: "GAMTablacabecera", jc: o.jc }), w, { fill: o.fill || C.cabecera, span: o.span });
  const sub = (t, w, color) => D.celda(D.pc(D.run(t, { b: false, color }), { style: "GAMTablacabecera", jc: "center" }), w, { fill: C.subcabecera });
  const h1 = D.fila([cab(titulo, 2650), cab(etRef, 3773, { span: 5, jc: "center" }), cab(etAct, 3773, { span: 5, jc: "center" })], { encabezado: true });
  const sc = [sub("", 2650)];
  for (let k = 0; k < 2; k++) {
    sc.push(sub("n", 605, C.acento));
    for (const [, corto, , col] of SENT) sc.push(sub(corto, 792, C[col]));
  }
  const h2 = D.fila(sc, { encabezado: true });
  const cuerpo = (f, negrita, fill) => {
    const cs = [D.celda(D.pc(D.run(f.nombre, { b: negrita })), 2650, { fill })];
    for (const lado of [f.ref, f.act]) {
      cs.push(D.celda(D.pc(D.run(n(lado.n), { b: negrita }), { jc: "center" }), 605, { fill }));
      for (const [k] of SENT) cs.push(D.celda(D.pc(D.run(lado.n ? pct(lado.s[k], lado.n) : "—", { b: negrita }), { jc: "center" }), 792, { fill }));
    }
    return D.fila(cs);
  };
  const rows = [h1, h2, ...filas.map((f) => cuerpo(f, false, "FFFFFF"))];
  if (total) rows.push(cuerpo(total, true, C.total));
  return D.tabla(grid, rows);
}

// Barra de sentimiento hecha con celdas (se puede editar en Word; sin imágenes)
function barraSentimiento(D, etiqueta, s, total) {
  const { C } = D;
  const disponible = 10195 - 900 - 1500;
  const segs = SENT.filter(([k]) => s[k] > 0).map(([k, , , col]) => ({ k, v: s[k], fill: k === "sin" ? C.barraSin : C[col] }));
  if (!segs.length) segs.push({ k: "sin", v: 1, fill: "EEEEEE" });
  const suma = segs.reduce((a, b) => a + b.v, 0);
  let anchos = segs.map((x) => Math.max(360, Math.round((disponible * x.v) / suma)));
  const exceso = anchos.reduce((a, b) => a + b, 0) - disponible;
  if (exceso) { const i = anchos.indexOf(Math.max(...anchos)); anchos[i] -= exceso; }
  const signo = { positivo: "+", negativo: "−", neutral: "=", sin: "?" };
  const celdas = [D.celda(D.pc(D.run(etiqueta, { b: false })), 900, { fill: "FFFFFF", borde: "FFFFFF" })];
  segs.forEach((x, i) => celdas.push(D.celda(D.pc(D.run(total ? `${signo[x.k]} ${n(x.v)}` : "", { b: true, color: "FFFFFF" }), { jc: "center" }),
    anchos[i], { fill: x.fill, borde: "FFFFFF" })));
  celdas.push(D.celda(D.pc(D.run(`${n(total)} total`, { b: true, color: C.acento })), 1500, { fill: "FFFFFF", borde: "FFFFFF" }));
  return D.tabla([900, ...anchos, 1500], [D.fila(celdas)]);
}

function lineaConteos(D, etiqueta, s) {
  const { C } = D;
  const runs = [D.run(`${etiqueta}   `)];
  for (const [k, , largo, col] of SENT) runs.push(D.run(`${largo} ${n(s[k])}   `, { b: false, color: C[col] }));
  return D.par(runs.join(""), { style: "GAMPie", after: 60 });
}

// ───────────────────────────── informe
export function generarInforme(plantilla, d, { cadencia = "dia" } = {}) {
  const D = crearDocumento(plantilla);
  const cad = CADENCIAS[cadencia] || CADENCIAS.dia;
  const S = cad.secciones;
  const v = d.ventana, ref = d.referencia, u = d.universo;
  const territorio = d.campana?.territorio || d.campana?.nombre || "";
  const corteLargo = rango(v.desde, v.hasta, true);
  // Mes completo (o en curso desde el día 1) → «nov»; si no, el rango corto («23–29 nov»)
  const mesEntero = (a, b) => a.slice(8) === "01" && a.slice(0, 7) === b.slice(0, 7);
  const etAct = cadencia === "mes" && mesEntero(v.desde, v.hasta) ? MES_C[partes(v.hasta)[1] - 1] : rangoCorto(v.desde, v.hasta);
  const etRef = cadencia === "mes" && mesEntero(ref.desde, ref.hasta) ? MES_C[partes(ref.hasta)[1] - 1] : rangoCorto(ref.desde, ref.hasta);
  const B = []; // cuerpo

  // Portada
  B.push(D.par(D.run(`Informe ${cad.nombre} de escucha social${territorio ? ` en ${territorio}` : ""}`), { style: "Title", after: 120, keepNext: true }));
  B.push(D.pie(`${corteLargo} · Referencia: ${rango(ref.desde, ref.hasta, true)} · Hora de Ciudad de México`, { after: 240, keepNext: true }));

  // 01 Resumen
  B.push(encabezado(D, "01", S[0]));
  const dif = u.total - u.anterior;
  const redes = (d.redes || []).filter((r) => r.act.n);
  const subs = [...(d.subcampanas || [])].filter((s) => s.n > 0).sort((a, b) => b.n - a.n);
  B.push(D.texto(`Del ${corteLargo} se registraron ${n(u.total)} publicaciones en la conversación observada${territorio ? ` sobre ${territorio}` : ""}, ` +
    `frente a ${n(u.anterior)} del ${rango(ref.desde, ref.hasta)}` + (u.anterior && dif ? ` (${dif > 0 ? "+" : "−"}${pct(Math.abs(dif), u.anterior)}).` : ".") +
    (redes.length >= 2 ? ` ${redes[0].plataforma} y ${redes[1].plataforma} concentraron los dos mayores volúmenes por red o medio.` : "")));
  if (u.x_sin_texto) B.push(D.texto(`${n(u.x_sin_texto)} publicaciones (${pct(u.x_sin_texto, u.total)}) fueron de X, que Onclusive entrega sin texto: cuentan en el volumen, en su sentimiento y en los temas por etiqueta.`));
  if (subs.length) B.push(D.texto(`En el seguimiento de temas, ${subs[0].nombre} reunió ${n(subs[0].n)} publicaciones (${pct(subs[0].n, u.total)} del corte)` +
    (subs[1] ? ` y ${subs[1].nombre}, ${n(subs[1].n)}` : "") + "." + ((d.alertas || []).length ? ` El mayor repunte fue «${d.alertas[0].etiqueta}», con ${n(d.alertas[0].n)} publicaciones frente a ${n(d.alertas[0].ref)} en la referencia.` : "")));

  // 02 Universo analizado
  B.push(encabezado(D, "02", S[1]));
  if (territorio) B.push(D.pie(`Conversación pública sobre ${territorio}`));
  const de = cadencia === "mes" ? "de" : "del";
  B.push(D.pie(`La gráfica compara las publicaciones ${de} ${etRef} y ${de} ${etAct} por sentimiento (Onclusive).`, { keepNext: true }));
  B.push(barraSentimiento(D, etRef, u.sent_onclusive_anterior || { positivo: 0, negativo: 0, neutral: 0, sin: 0 }, u.anterior));
  B.push(D.espaciado());
  B.push(barraSentimiento(D, etAct, u.sent_onclusive, u.total));
  B.push(D.pie("Conteos por sentimiento", { keepNext: true }));
  B.push(lineaConteos(D, etRef, u.sent_onclusive_anterior || {}));
  B.push(lineaConteos(D, etAct, u.sent_onclusive));
  B.push(D.pie("La tabla compara el volumen y la proporción de sentimiento por red o medio en cada periodo.", { keepNext: true }));
  const filasRed = (d.redes || []).map((r) => ({ nombre: r.plataforma + (r.sin_texto ? " (sin texto)" : ""), act: r.act, ref: r.ref }));
  const tot = (lado) => {
    const t = { n: 0, s: { positivo: 0, negativo: 0, neutral: 0, sin: 0 } };
    for (const r of d.redes || []) { t.n += r[lado].n; for (const k of Object.keys(t.s)) t.s[k] += r[lado].s[k]; }
    return t;
  };
  B.push(tablaComparada(D, "Red o medio", etRef, etAct, filasRed, { nombre: "Total", act: tot("act"), ref: tot("ref") }));
  B.push(D.pie("n = publicaciones. Los porcentajes usan el total de cada fila y periodo. La raya indica que no hay proporción calculable. Sentimiento asignado por Onclusive."));
  B.push(D.texto(u.anterior ? `El volumen ${dif > 0 ? "subió" : dif < 0 ? "bajó" : "se mantuvo"} de ${n(u.anterior)} publicaciones (${etRef}) a ${n(u.total)} (${etAct})` +
    (dif ? `, una diferencia de ${n(Math.abs(dif))} (${pct(Math.abs(dif), u.anterior)}).` : ".") : `Se registraron ${n(u.total)} publicaciones; no hay referencia comparable.`));
  if (v.dias > 1) {
    const pico = (u.por_dia || []).reduce((a, b) => (b.n > (a?.n ?? -1) ? b : a), null);
    if (pico?.n) B.push(D.pie(`El mayor volumen del periodo fue el ${diaLargo(pico.dia)}, con ${n(pico.n)} publicaciones.`));
  }
  B.push(D.pie(`Información generada el ${diaLargo(new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10), true)} con los datos de Onclusive disponibles.`));

  // 03 Temas principales (etiquetas de Onclusive)
  B.push(encabezado(D, "03", S[2], { saltoAntes: true }));
  const etq = d.etiquetas || [];
  if (etq.length) {
    B.push(D.pie(`La tabla compara el volumen y el sentimiento por asunto (etiqueta de Onclusive) en cada periodo. Una publicación puede tener varias etiquetas. El apartado 06 presenta los temas de seguimiento fijo.` +
      ((d.etiquetas_paraguas || []).length ? ` No se listan las etiquetas presentes en más de la mitad del corte (${d.etiquetas_paraguas.join(", ")}).` : ""), { keepNext: true }));
    B.push(tablaComparada(D, "Tema principal", etRef, etAct, etq.map((e) => ({ nombre: e.etiqueta, act: e.act, ref: e.ref }))));
    B.push(D.pie("n = publicaciones. Los porcentajes usan el total de cada fila y periodo. La raya indica que no hay proporción calculable."));
  } else {
    B.push(D.pie("En este corte no hay publicaciones con etiquetas de Onclusive."));
  }

  // 04 Impulsores (en semanas y meses, además los días de mayor volumen)
  B.push(encabezado(D, "04", S[3]));
  if (v.dias > 1) {
    const top = [...(u.por_dia || [])].sort((a, b) => b.n - a.n).slice(0, 3).filter((x) => x.n);
    if (top.length) B.push(D.texto(`Los días de mayor volumen fueron ${top.map((x) => `el ${diaLargo(x.dia)} (${n(x.n)})`).join(", ")}.`));
  }
  const imp = d.impulsores || [];
  if (!imp.length) B.push(D.pie("No hay publicaciones con texto en este corte."));
  for (const p of imp) {
    B.push(ficha(D, p.autor ? `${p.autor} · ${p.plataforma}` : p.plataforma, [
      p.texto,
      ["Circulación", `${n(p.interacciones)} interacciones estimadas${p.alcance ? ` · alcance ${n(p.alcance)}` : ""}`],
      p.sentimiento_fuente ? ["Sentimiento", `${{ positivo: "Positivo", negativo: "Negativo", neutral: "Neutro" }[p.sentimiento_fuente] || p.sentimiento_fuente} (Onclusive)`] : null,
      (p.subcampanas || []).length ? ["Temas", p.subcampanas.join(", ")] : null,
    ], D.enlace(p.url, `Publicación · ${diaCorto(diaMx(p.fecha))}`)));
  }

  // 05 Alertas / narrativas: repuntes por etiqueta
  B.push(encabezado(D, "05", S[4]));
  const al = d.alertas || [];
  if (!al.length) B.push(D.pie(u.anterior ? "No se detectaron repuntes de etiquetas frente a la referencia." : "No hay datos en el periodo de referencia: no se pueden calcular repuntes."));
  else B.push(D.pie("Repuntes detectados automáticamente: etiquetas de Onclusive que al menos duplicaron su volumen frente a la referencia o aparecieron en el corte. La lectura editorial queda pendiente.", { keepNext: true }));
  for (const a of al) {
    B.push(ficha(D, a.etiqueta, [
      ["Publicaciones", `${etRef} · ${n(a.ref)}  /  ${etAct} · ${n(a.n)}`],
      ["Sentimiento", `${n(a.neg)} negativas (${pct(a.neg, a.n)}) según Onclusive`],
      ["Estado", "Por revisar"],
    ]));
  }

  // 06 Seguimiento de temas (subcampañas)
  B.push(encabezado(D, "06", S[5]));
  B.push(D.pie("Las fichas de seguimiento reúnen los conteos de cada tema (por etiqueta de Onclusive o palabra). Los universos temáticos pueden solaparse.", { keepNext: true }));
  for (const s of d.subcampanas || []) {
    const so = s.sent_onclusive;
    const imp1 = (s.destacadas || []).find((x) => !x.sin_texto) || (s.destacadas || [])[0];
    B.push(ficha(D, s.nombre, [
      s.descripcion ? ["Qué analizar", s.descripcion] : null,
      ["Cobertura", s.sin_criterio ? "Sin criterios configurados: no hay conteo en este corte." : "Conteo de las publicaciones asociadas a esta ficha."],
      s.sin_criterio ? null : ["Publicaciones", `${etRef} · ${n(s.anterior)} publicaciones  /  ${etAct} · ${n(s.n)} publicaciones (${pct(s.n, u.total)} del corte)`],
      s.sin_criterio || !s.n ? null : ["Sentimiento", `+ ${n(so.positivo)} · − ${n(so.negativo)} · = ${n(so.neutral)} · ? ${n(so.sin)} (Onclusive)`],
      imp1 ? ["Principal impulsor", imp1.sin_texto ? "Publicación en X (Onclusive no comparte el texto)" : (imp1.texto || "")] : null,
    ], imp1 ? D.enlace(imp1.url, `Publicación de referencia · ${diaCorto(diaMx(imp1.fecha))}`) : null));
  }

  // 07 Respuesta institucional y prioridades (editorial)
  B.push(encabezado(D, "07", S[6]));
  B.push(D.pie("Sin registros editoriales en este corte. La respuesta institucional y las prioridades se capturan en el Tracker de subcampañas."));

  // 08 Anexo
  B.push(encabezado(D, "08", S[7], { saltoAntes: true }));
  const anexo = d.anexo || [];
  const parcial = anexo.length < (d.anexo_total || 0);
  B.push(D.pie(`El anexo reúne ${parcial ? `${n(anexo.length)} de las ${n(d.anexo_total)}` : n(anexo.length)} publicaciones del ${corteLargo}` +
    (parcial ? (cadencia === "dia" ? " (las primeras del día)" : " (las de mayor interacción)") : "") +
    ". El número de fila enlaza con la publicación cuando hay un vínculo disponible.", { keepNext: true }));
  const { C } = D;
  const ga = [648, 806, 2376, 1282, 763, 1530, 2790];
  const ca = (t, w) => D.celda(D.pc(D.run(t, { b: false, color: "FFFFFF" }), { style: "GAMTablacabecera" }), w, { fill: C.cabecera });
  const filasA = [D.fila(["Núm.", "Fecha", "ID", "Red o medio", "Sent.", "Autor", "Temas"].map((t, i) => ca(t, ga[i])), { encabezado: true })];
  const sentCorto = { positivo: ["+ Pos.", C.verde], negativo: ["− Neg.", C.rojo], neutral: ["= Neu.", C.gris] };
  anexo.forEach((p, i) => {
    const sc = sentCorto[p.sentimiento_fuente] || ["? S. cl.", C.tenue];
    filasA.push(D.fila([
      D.celda(D.pc(D.enlace(p.url, String(i + 1)), { jc: "center" }), ga[0]),
      D.celda(D.pc(D.run(diaCorto(diaMx(p.fecha)), { b: false }), { jc: "center" }), ga[1]),
      D.celda(D.pc(D.run(p.id_externo || String(p.id), { b: false, sz: 14 })), ga[2]),
      D.celda(D.pc(D.run(p.plataforma + (p.sin_texto ? " · sin texto" : ""), { b: false })), ga[3]),
      D.celda(D.pc(D.run(sc[0], { b: false, color: sc[1] }), { jc: "center" }), ga[4]),
      D.celda(D.pc(D.run(p.autor || "—", { b: false })), ga[5]),
      D.celda(D.pc(D.run((p.subcampanas || []).join(", ") || "—", { b: false })), ga[6]),
    ]));
  });
  B.push(D.tabla(ga, filasA));

  return empaquetar(D, B.join(""), corteLargo);
}

function empaquetar(D, cuerpo, fechaEncabezado) {
  const { archivos } = D;
  // Cuerpo nuevo con la sección (márgenes, encabezado y pie) de la plantilla
  const sect = (D.doc.match(/<w:sectPr[\s\S]*<\/w:sectPr>\s*<\/w:body>/) || [""])[0].replace(/<\/w:body>$/, "");
  const inicio = D.doc.slice(0, D.doc.indexOf("<w:body>") + "<w:body>".length);
  const fin = D.doc.slice(D.doc.indexOf("</w:body>"));
  archivos["word/document.xml"] = strToU8(inicio + cuerpo + sect + fin);

  // Relaciones: fuera los vínculos de la plantilla, entran los del informe
  let rels = strFromU8(archivos["word/_rels/document.xml.rels"]);
  rels = rels.replace(/<Relationship [^>]*Type="[^"]*\/hyperlink"[^>]*\/>/g, "");
  rels = rels.replace("</Relationships>", D.rels.map((u, i) =>
    `<Relationship Id="rIdTrk${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${esc(u)}" TargetMode="External"/>`).join("") + "</Relationships>");
  archivos["word/_rels/document.xml.rels"] = strToU8(rels);

  // Fecha del encabezado (el primer texto con forma de fecha en español)
  const fechaRe = /(<w:t(?: [^>]*)?>)\d{1,2}(?: al \d{1,2})? de [a-záéíóúñ]+(?: al \d{1,2} de [a-záéíóúñ]+)? de \d{4}(<\/w:t>)/i;
  for (const k of Object.keys(archivos)) {
    if (/^word\/header\d*\.xml$/.test(k)) {
      const x = strFromU8(archivos[k]);
      if (fechaRe.test(x)) archivos[k] = strToU8(x.replace(fechaRe, `$1${esc(fechaEncabezado)}$2`));
    }
  }
  // La miniatura de la plantilla mostraría otro contenido
  if (archivos["docProps/thumbnail.jpeg"]) {
    delete archivos["docProps/thumbnail.jpeg"];
    const r = strFromU8(archivos["_rels/.rels"]).replace(/<Relationship [^>]*Target="docProps\/thumbnail\.jpeg"[^>]*\/>/, "");
    archivos["_rels/.rels"] = strToU8(r);
    if (archivos["[Content_Types].xml"]) {
      archivos["[Content_Types].xml"] = strToU8(strFromU8(archivos["[Content_Types].xml"]).replace(/<Override [^>]*PartName="\/docProps\/thumbnail\.jpeg"[^>]*\/>/, ""));
    }
  }
  return Buffer.from(zipSync(archivos, { level: 6 }));
}
