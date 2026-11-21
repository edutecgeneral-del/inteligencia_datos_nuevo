// csv.js — lector de CSV sencillo para cargas desde el navegador (fase 5f).
// Acepta coma, punto y coma o tabulador (se detecta por el encabezado), comillas dobles con
// comas o saltos de línea dentro, comillas escapadas ("") y la marca BOM de Excel.

export function leerCSV(texto) {
  const t = String(texto || "").replace(/^﻿/, "");
  const primera = t.split(/\r?\n/, 1)[0] || "";
  const sep = [";", "\t", ","].map((s) => [s, primera.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const filas = [];
  let fila = [], campo = "", comillas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (comillas) {
      if (c === '"') { if (t[i + 1] === '"') { campo += '"'; i++; } else comillas = false; }
      else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo); campo = ""; }
    else if (c === "\n" || c === "\r") {
      if (c === "\r" && t[i + 1] === "\n") i++;
      fila.push(campo); campo = "";
      if (fila.some((x) => x.trim() !== "")) filas.push(fila);
      fila = [];
    } else campo += c;
  }
  fila.push(campo);
  if (fila.some((x) => x.trim() !== "")) filas.push(fila);
  return filas;
}

const quitarAcentos = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().trim();

/**
 * Convierte las filas del CSV en objetos usando el encabezado. alias: { campo: [nombres aceptados] }.
 * Devuelve { filas, faltan, encabezado } — faltan = campos obligatorios sin columna.
 */
export function aObjetos(filasCSV, alias, obligatorios = []) {
  if (!filasCSV.length) return { filas: [], faltan: obligatorios, encabezado: [] };
  const encabezado = filasCSV[0].map((h) => quitarAcentos(h));
  const indice = {};
  for (const [campo, nombres] of Object.entries(alias)) {
    const i = encabezado.findIndex((h) => nombres.includes(h));
    if (i >= 0) indice[campo] = i;
  }
  const faltan = obligatorios.filter((c) => !(c in indice));
  const filas = filasCSV.slice(1).map((f) => Object.fromEntries(Object.entries(indice).map(([c, i]) => [c, (f[i] ?? "").trim()])));
  return { filas, faltan, encabezado: filasCSV[0] };
}

/** Texto CSV (con BOM para que Excel lo abra con acentos). */
export function escribirCSV(filas) {
  const esc = (v) => { const s = String(v ?? ""); return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
  return "﻿" + filas.map((f) => f.map(esc).join(",")).join("\r\n") + "\r\n";
}

export function descargar(nombre, contenido, tipo = "text/csv;charset=utf-8") {
  const url = URL.createObjectURL(new Blob([contenido], { type: tipo }));
  const a = document.createElement("a");
  a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
