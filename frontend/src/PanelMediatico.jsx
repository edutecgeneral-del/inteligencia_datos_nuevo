import { useState, useEffect } from "react";
import "./PanelMediatico.css";

import { opcionesCampana, urlConCampana } from "./campanaActiva.js";
/*
 * PanelMediatico — Módulo 4: Monitoreo Mediático (medios de comunicación).
 * Distinto del Digital (redes): notas de prensa/radio/TV/portales del Directorio
 * Curado, con Score Mediático (credibilidad × influencia).
 *
 * Muestra (según la propuesta metodológica):
 *  - Volumen de menciones en medios + sentimiento
 *  - "Termómetro mediático": línea de tendencia diaria del tono
 *  - Temas más cubiertos (misma taxonomía que Digital → cruces)
 *  - Tabla de las 5 notas más relevantes por Score Mediático, con su tono
 *  - Comparativo Medios vs. Redes por tema
 */

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/mediatico";
const nf = (v) => (v == null ? 0 : Number(v).toLocaleString("es-MX"));
const colorSent = (s) => s === "positivo" ? "#2e9e5b" : s === "negativo" ? "#d1434a" : "#9aa0a6";
const etiSent = (s) => s === "positivo" ? "Positivo" : s === "negativo" ? "Negativo" : "Neutral";

export default function PanelMediatico({ municipioId = 1, ambitoId, usuario }) {
  const ambito = ambitoId ?? municipioId;
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [tipoMedio, setTipoMedio] = useState("");
  const [sentimiento, setSentimiento] = useState("");
  const [data, setData] = useState(null);
  const [vsRedes, setVsRedes] = useState(null);
  const [estado, setEstado] = useState("cargando");
  const [errMsg, setErrMsg] = useState("");

  function hoyISO(off = 0) { const d = new Date(); d.setDate(d.getDate() - off); return d.toISOString().slice(0, 10); }
  function atajo(t) {
    if (t === "hoy") { setDesde(hoyISO(0)); setHasta(hoyISO(0)); }
    else if (t === "7d") { setDesde(hoyISO(6)); setHasta(hoyISO(0)); }
    else if (t === "30d") { setDesde(hoyISO(29)); setHasta(hoyISO(0)); }
    else if (t === "todo") { setDesde(""); setHasta(""); }
  }
  function params(extra = {}) {
    const p = new URLSearchParams();
    if (ambito != null) p.set("ambito", ambito);
    if (desde) p.set("desde", desde);
    if (hasta) p.set("hasta", hasta);
    if (tipoMedio) p.set("tipo_medio", tipoMedio);
    if (sentimiento) p.set("sentimiento", sentimiento);
    Object.entries(extra).forEach(([k, v]) => p.set(k, v));
    return p;
  }

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    Promise.all([
      fetch(`${API}/monitor?${params()}`, opcionesCampana()).then((r) => r.json()),
      fetch(`${API}/vs-redes?${params()}`, opcionesCampana()).then((r) => r.json()),
    ]).then(([mon, vs]) => {
      if (!vivo) return;
      setData(mon); setVsRedes(vs);
      setEstado(mon.estado === "con_datos" ? "listo" : "sin_datos");
    }).catch((e) => { if (vivo) { setErrMsg(e.message); setEstado("error"); } });
    return () => { vivo = false; };
  }, [ambito, desde, hasta, tipoMedio, sentimiento]);

  function exportarCSV() { window.open(urlConCampana(`${API}/monitor?${params({ export: "csv" })}`), "_blank"); }

  if (estado === "cargando") return <div className="med-loader">Cargando monitoreo mediático…</div>;
  if (estado === "error") return <div className="med-error">No se pudo cargar: {errMsg}</div>;
  if (estado === "sin_datos") {
    return (
      <div className="med-vacio">
        <div className="med-vacio-t">Sin notas de medios para este ámbito todavía</div>
        <p className="med-vacio-x">{data?.contrato || "Se activa al conectar la ingesta mediática (NewsAPI / scraping supervisado)."}</p>
      </div>
    );
  }

  const c = data.conteos || {};
  const termometro = data.termometro || [];
  const temas = data.temas || [];
  const porTipo = data.por_tipo || {};
  const topNotas = data.top_notas || [];
  const ventana = data.ventana || {};
  const tonoNeto = c.total > 0 ? Math.round(100 * (c.positivo - c.negativo) / c.total) : 0;

  return (
    <div className="med">
      <div className="med-head">
        <div>
          <h2 className="med-titulo">Monitoreo mediático</h2>
          <p className="med-sub">Cobertura en medios de comunicación · prensa, radio, TV y portales</p>
        </div>
        <button className="med-export" onClick={exportarCSV}>⬇ Exportar notas (CSV)</button>
      </div>

      {/* Filtros */}
      <div className="med-filtros">
        <label>Desde <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label>Hasta <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        <div className="med-atajos">
          <button onClick={() => atajo("hoy")}>Hoy</button>
          <button onClick={() => atajo("7d")}>7 días</button>
          <button onClick={() => atajo("30d")}>30 días</button>
          <button onClick={() => atajo("todo")}>Todo</button>
        </div>
        <select value={tipoMedio} onChange={(e) => setTipoMedio(e.target.value)}>
          <option value="">Todos los medios</option>
          {Object.keys(porTipo).map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
        <select value={sentimiento} onChange={(e) => setSentimiento(e.target.value)}>
          <option value="">Todo tono</option>
          <option value="positivo">Positivo</option>
          <option value="neutral">Neutral</option>
          <option value="negativo">Negativo</option>
        </select>
      </div>

      {/* Conteos */}
      <div className="med-conteos">
        <div className="med-c-total"><div className="med-c-num">{nf(c.total)}</div><div className="med-c-lbl">notas en medios</div></div>
        <div className="med-c-grupo"><span><b>{nf(c.medios_distintos)}</b> medios</span></div>
        <div className="med-c-sent">
          <span className="pos"><b>{nf(c.positivo)}</b> positivas</span>
          <span className="neu"><b>{nf(c.neutral)}</b> neutrales</span>
          <span className="neg"><b>{nf(c.negativo)}</b> negativas</span>
        </div>
        <div className={"med-c-neto " + (tonoNeto > 0 ? "pos" : tonoNeto < 0 ? "neg" : "neu")}>
          <div className="med-c-num">{tonoNeto > 0 ? "+" : ""}{tonoNeto}</div><div className="med-c-lbl">tono neto</div>
        </div>
      </div>

      {/* Termómetro mediático */}
      <section className="med-seccion">
        <div className="med-seccion-head"><h4>Termómetro mediático</h4><span className="med-nota">tono diario · {ventana.desde} – {ventana.hasta}</span></div>
        <Termometro serie={termometro} />
      </section>

      <div className="med-fila2">
        {/* Temas más cubiertos */}
        <section className="med-seccion med-half">
          <div className="med-seccion-head"><h4>Temas más cubiertos</h4></div>
          <div className="med-temas">
            {temas.length === 0 && <div className="med-vacio-x">Sin temas.</div>}
            {temas.map((t, i) => {
              const max = Math.max(...temas.map((x) => x.total), 1);
              return (
                <div className="med-tema" key={i}>
                  <span className="med-tema-nom">{t.tema}</span>
                  <div className="med-tema-barra"><div style={{ width: (100 * t.total / max) + "%" }} /></div>
                  <span className="med-tema-n">{nf(t.total)}</span>
                </div>
              );
            })}
          </div>
        </section>

        {/* Comparativo Medios vs Redes */}
        <section className="med-seccion med-half">
          <div className="med-seccion-head"><h4>Medios vs. Redes</h4><span className="med-nota">agenda comparada</span></div>
          <ComparativoMR vs={vsRedes} />
        </section>
      </div>

      {/* Top 5 notas por Score Mediático */}
      <section className="med-seccion">
        <div className="med-seccion-head"><h4>Notas más relevantes</h4><span className="med-nota">ordenadas por Score Mediático</span></div>
        <table className="med-tabla">
          <thead><tr><th>Medio</th><th>Titular</th><th>Tema</th><th>Tono</th><th>Score</th></tr></thead>
          <tbody>
            {topNotas.length === 0 && <tr><td colSpan={5} className="med-vacio-x">Sin notas.</td></tr>}
            {topNotas.map((n, i) => (
              <tr key={i}>
                <td className="med-td-medio">{n.medio}</td>
                <td>{n.url ? <a href={n.url} target="_blank" rel="noopener noreferrer">{n.titulo}</a> : n.titulo}</td>
                <td>{n.tema || "—"}</td>
                <td><span className="med-tono" style={{ background: colorSent(n.sentimiento) }}>{etiSent(n.sentimiento)}</span></td>
                <td className="med-td-score">{n.score != null ? Number(n.score).toFixed(2) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    </div>
  );
}

// Termómetro: línea de tono neto diario (SVG simple, sin librerías)
function Termometro({ serie }) {
  if (!serie.length) return <div className="med-vacio-x">Sin datos para el termómetro.</div>;
  const w = 800, h = 180, pad = 30;
  const fechas = serie.map((s) => s.fecha);
  const vals = serie.map((s) => s.tono_neto);
  const min = Math.min(-10, ...vals), max = Math.max(10, ...vals);
  const x = (i) => pad + (i / Math.max(1, serie.length - 1)) * (w - pad * 2);
  const y = (v) => h - pad - ((v - min) / (max - min || 1)) * (h - pad * 2);
  const yCero = y(0);
  const pts = serie.map((s, i) => `${x(i)},${y(s.tono_neto)}`).join(" ");
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="med-svg" preserveAspectRatio="xMidYMid meet">
      <line x1={pad} y1={yCero} x2={w - pad} y2={yCero} stroke="#ccc" strokeWidth="1" strokeDasharray="4 4" />
      <text x={pad} y={yCero - 4} className="med-svg-lbl">0 (neutral)</text>
      <polyline points={pts} fill="none" stroke="var(--ident-primario, #56132C)" strokeWidth="2.5" />
      {serie.map((s, i) => (
        <circle key={i} cx={x(i)} cy={y(s.tono_neto)} r="3"
          fill={s.tono_neto > 0 ? "#2e9e5b" : s.tono_neto < 0 ? "#d1434a" : "#9aa0a6"} />
      ))}
    </svg>
  );
}

// Comparativo Medios vs Redes por tema (barras enfrentadas)
function ComparativoMR({ vs }) {
  if (!vs || !vs.por_tema) return <div className="med-vacio-x">Sin datos comparativos.</div>;
  const filas = vs.por_tema.filter((t) => (t.medios + t.redes) > 0);
  if (!filas.length) return <div className="med-vacio-x">Sin temas en común aún.</div>;
  const max = Math.max(...filas.map((t) => Math.max(t.medios, t.redes)), 1);
  return (
    <div className="med-mr">
      <div className="med-mr-ley"><span><i className="mr-med" />Medios</span><span><i className="mr-red" />Redes</span></div>
      {filas.map((t, i) => (
        <div className="med-mr-fila" key={i}>
          <span className="med-mr-tema">{t.tema}</span>
          <div className="med-mr-barras">
            <div className="med-mr-b med"><div style={{ width: (100 * t.medios / max) + "%" }} /><span>{t.medios}</span></div>
            <div className="med-mr-b red"><div style={{ width: (100 * t.redes / max) + "%" }} /><span>{t.redes}</span></div>
          </div>
        </div>
      ))}
    </div>
  );
}
