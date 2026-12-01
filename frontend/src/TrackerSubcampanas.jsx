// TrackerSubcampanas.jsx — Digital › Tracker de subcampañas (bloque S1).
// Retoma la visualización del sitio «Escucha Social GAM» (Resultados por corte: día, semana o mes),
// alimentada con la conversación de Onclusive de la campaña (X incluida, sin texto) y sus subcampañas.
// Secciones: Resumen · Universo analizado · Seguimiento de temas · Anexo de registros.
// Los textos que describen cifras se arman con los datos; nada se escribe a mano aquí.
import { useEffect, useMemo, useState } from "react";
import { opcionesCampana } from "./campanaActiva.js";
import "./TrackerSubcampanas.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/digital/tracker";
const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];
const MES_C = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const SENT = [["positivo", "Positivo", "+"], ["negativo", "Negativo", "−"], ["neutral", "Neutro", "="], ["sin", "Sin clasificar", "?"]];
const SECCIONES = [["resumen", "Resumen"], ["universo", "Universo analizado"], ["temas", "Seguimiento de temas"], ["anexo", "Anexo de registros"]];

const n = (v) => Number(v || 0).toLocaleString("es-MX");
const pct = (a, b) => (b ? `${(100 * a / b).toLocaleString("es-MX", { maximumFractionDigits: 1, minimumFractionDigits: 1 })}%` : "—");
// Fechas como texto YYYY-MM-DD, sin zonas horarias (los días ya vienen en hora de México)
const aFecha = (s) => { const [y, m, d] = s.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d)); };
const aTexto = (f) => f.toISOString().slice(0, 10);
const sumar = (s, dias) => { const f = aFecha(s); f.setUTCDate(f.getUTCDate() + dias); return aTexto(f); };
const diaLargo = (s) => { const f = aFecha(s); return `${f.getUTCDate()} de ${MESES[f.getUTCMonth()]}`; };
const diaCorto = (s) => { const f = aFecha(s); return `${f.getUTCDate()} ${MES_C[f.getUTCMonth()]}`; };
function rango(desde, hasta) {
  if (desde === hasta) return diaLargo(desde);
  const a = aFecha(desde), b = aFecha(hasta);
  if (a.getUTCMonth() === b.getUTCMonth()) return `${a.getUTCDate()} al ${b.getUTCDate()} de ${MESES[b.getUTCMonth()]}`;
  return `${diaLargo(desde)} al ${diaLargo(hasta)}`;
}
const hoyMx = () => new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10);

// Cortes disponibles por cadencia, del más reciente al más antiguo, recortados al rango con datos.
function cortes(cadencia, min, max) {
  const out = [];
  if (!min || !max) return out;
  if (cadencia === "dia") {
    for (let d = max; d >= min && out.length < 400; d = sumar(d, -1)) out.push({ desde: d, hasta: d });
  } else if (cadencia === "semana") {
    let fin = max;
    while (fin >= min && out.length < 120) {
      const dow = (aFecha(fin).getUTCDay() + 6) % 7;            // lunes = 0
      const ini = sumar(fin, -dow);
      out.push({ desde: ini < min ? min : ini, hasta: fin });
      fin = sumar(ini, -1);
    }
  } else {
    let fin = max;
    while (fin >= min && out.length < 36) {
      const ini = fin.slice(0, 8) + "01";
      out.push({ desde: ini < min ? min : ini, hasta: fin });
      fin = sumar(ini, -1);
    }
  }
  return out;
}
const etiquetaCorte = (c, max) => {
  const t = rango(c.desde, c.hasta);
  return c.hasta === max && max >= hoyMx() ? `${t} · Preliminar` : t;
};

async function pedir(ruta, params) {
  const q = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== null && v !== undefined && v !== ""));
  const r = await fetch(`${API}${ruta}?${q}`, opcionesCampana());
  let d = {};
  try { d = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok || d.ok === false) throw new Error(d.error || `Error ${r.status}`);
  return d;
}

export default function TrackerSubcampanas({ onConfigurar }) {
  const [cadencia, setCadencia] = useState("mes");
  const [corte, setCorte] = useState(null);           // {desde, hasta}
  const [rangoDatos, setRangoDatos] = useState(null); // {min, max}
  const [d, setD] = useState(null);
  const [estado, setEstado] = useState("cargando");
  const [error, setError] = useState(null);
  const [seccion, setSeccion] = useState("resumen");

  // Primera carga: rango con datos (el corte por omisión lo da el servidor: último día)
  useEffect(() => {
    pedir("", {}).then((r) => {
      if (r.estado !== "con_datos") { setEstado("sin_datos"); return; }
      setRangoDatos({ min: r.ventana.min, max: r.ventana.max });
    }).catch((e) => { setError(e.message); setEstado("error"); });
  }, []);

  const lista = useMemo(() => (rangoDatos ? cortes(cadencia, rangoDatos.min, rangoDatos.max) : []), [cadencia, rangoDatos]);
  useEffect(() => { if (lista.length) setCorte(lista[0]); }, [lista]);

  useEffect(() => {
    if (!corte) return;
    let vivo = true;
    setEstado((e) => (e === "listo" ? "refrescando" : "cargando"));
    pedir("", { ...corte, cadencia }).then((r) => { if (vivo) { setD(r); setEstado("listo"); } })
      .catch((e) => { if (vivo) { setError(e.message); setEstado("error"); } });
    return () => { vivo = false; };
  }, [corte]);   // eslint-disable-line react-hooks/exhaustive-deps -- la cadencia cambia junto con el corte

  const [word, setWord] = useState({ bajando: false, error: null });
  async function descargarWord() {
    setWord({ bajando: true, error: null });
    try {
      const q = new URLSearchParams({ ...corte, cadencia });
      const r = await fetch(`${API}/informe?${q}`, opcionesCampana());
      if (!r.ok) { let m = `Error ${r.status}`; try { m = (await r.json()).error || m; } catch { /* sin cuerpo */ } throw new Error(m); }
      const cd = r.headers.get("Content-Disposition") || "";
      const m = cd.match(/filename\*=UTF-8''([^;]+)/);
      const nombre = m ? decodeURIComponent(m[1]) : "Informe.docx";
      const url = URL.createObjectURL(await r.blob());
      const a = document.createElement("a"); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setWord({ bajando: false, error: null });
    } catch (e) { setWord({ bajando: false, error: e.message }); }
  }

  if (estado === "error") return <div className="dg5-error">No se pudo cargar el tracker: {error}</div>;
  if (estado === "sin_datos") return <div className="dg5-loader">Todavía no hay conversación de Onclusive en esta campaña.</div>;
  if (!d || !corte) return <div className="dg5-loader">Cargando tracker…</div>;

  const v = d.ventana, u = d.universo;
  const titulo = cadencia === "mes" ? `Resultados de ${MESES[aFecha(corte.hasta).getUTCMonth()]} de ${aFecha(corte.hasta).getUTCFullYear()}`
    : cadencia === "semana" ? `Resultados de la semana del ${rango(corte.desde, corte.hasta)}` : `Resultados del ${diaLargo(corte.desde)}`;

  return (
    <div className={"dg5-apartado trk" + (estado === "refrescando" ? " dg5-refrescando" : "")}>
      <div className="trk-cab">
        <h2 className="trk-titulo">{titulo}</h2>
        <p className="trk-sub">
          Corte del {rango(v.desde, v.hasta)} de {aFecha(v.hasta).getUTCFullYear()} · comparado con el {rango(d.referencia.desde, d.referencia.hasta)}.
          {v.hasta === v.max && v.max >= hoyMx() ? " El último día es parcial: la conversación se sigue recolectando." : ""}
          {" "}Fuente: Onclusive (todas las redes; X sin texto).
        </p>
        <div className="trk-controles">
          <div className="trk-cadencias" role="group" aria-label="Cadencia">
            {[["dia", "Día"], ["semana", "Semana"], ["mes", "Mes"]].map(([k, t]) => (
              <button key={k} className={"trk-cad" + (cadencia === k ? " on" : "")} onClick={() => setCadencia(k)}>{t}</button>
            ))}
          </div>
          <label className="trk-corte">Corte
            <select value={`${corte.desde}|${corte.hasta}`} onChange={(e) => { const [a, b] = e.target.value.split("|"); setCorte({ desde: a, hasta: b }); }}>
              {lista.map((c) => <option key={c.desde} value={`${c.desde}|${c.hasta}`}>{etiquetaCorte(c, rangoDatos.max)}</option>)}
            </select>
          </label>
          {onConfigurar && <button className="trk-link" onClick={onConfigurar}>Configurar subcampañas</button>}
          <button className="trk-word" onClick={descargarWord} disabled={word.bajando}>{word.bajando ? "Generando…" : "Descargar Word"}</button>
        </div>
        {word.error && <p className="trk-aviso" role="alert">{word.error}</p>}
      </div>

      <nav className="trk-secciones" aria-label="Secciones">
        {SECCIONES.map(([k, t]) => (
          <button key={k} className={"trk-sec" + (seccion === k ? " on" : "")} onClick={() => setSeccion(k)}>{t}</button>
        ))}
      </nav>

      {seccion === "resumen" && <Resumen d={d} />}
      {seccion === "universo" && <Universo d={d} />}
      {seccion === "temas" && <Temas d={d} onConfigurar={onConfigurar} />}
      {seccion === "anexo" && <Anexo corte={corte} subcampanas={d.subcampanas} redes={u.por_red} />}
    </div>
  );
}

// ───────────────────────────────────────── Resumen
function Resumen({ d }) {
  const u = d.universo, v = d.ventana, ref = d.referencia;
  const dif = u.total - u.anterior;
  const pico = (u.por_dia || []).reduce((a, b) => (b.n > (a?.n ?? -1) ? b : a), null);
  const subs = [...d.subcampanas].filter((s) => s.n > 0).sort((a, b) => b.n - a.n);
  const conSent = u.total - (u.sent_onclusive?.sin || 0);
  const frases = [];
  frases.push(`En el corte se registraron ${n(u.total)} publicaciones` +
    (u.anterior ? `, ${dif === 0 ? "las mismas que" : `${n(Math.abs(dif))} ${dif > 0 ? "más" : "menos"} que`} en el ${rango(ref.desde, ref.hasta)} (${n(u.anterior)}${dif ? `, ${dif > 0 ? "+" : "−"}${pct(Math.abs(dif), u.anterior)}` : ""}).` : "."));
  if (v.dias > 1 && pico && pico.n) frases.push(`El mayor volumen se observó el ${diaLargo(pico.dia)}, con ${n(pico.n)} publicaciones.`);
  if (u.x_sin_texto) frases.push(`${n(u.x_sin_texto)} (${pct(u.x_sin_texto, u.total)}) fueron de X, que Onclusive entrega sin texto: cuentan en el volumen, en su sentimiento y en las subcampañas por etiqueta o palabra.`);
  if (subs.length) frases.push(`La subcampaña con más publicaciones fue ${subs[0].nombre}, con ${n(subs[0].n)} (${pct(subs[0].n, u.total)} del corte)` +
    (subs[1] ? `, seguida de ${subs[1].nombre} (${n(subs[1].n)})` : "") + ".");
  if (d.sin_subcampana) frases.push(`${n(d.sin_subcampana)} publicaciones no entraron en ninguna subcampaña.`);
  return (
    <section className="trk-bloque">
      <h3 className="trk-h">Resumen</h3>
      <div className="trk-kpis">
        <div><span>Publicaciones</span><b>{n(u.total)}</b><small>{u.anterior ? `${dif >= 0 ? "+" : "−"}${n(Math.abs(dif))} vs. referencia` : "sin referencia"}</small></div>
        <div><span>Con sentimiento de Onclusive</span><b>{n(conSent)} · {pct(conSent, u.total)}</b><small>Sin clasificar: {n(u.sent_onclusive?.sin)}</small></div>
        <div><span>X sin texto</span><b>{n(u.x_sin_texto)}</b><small>{pct(u.x_sin_texto, u.total)} del corte</small></div>
        <div><span>Interacciones estimadas</span><b>{n(u.interacciones)}</b><small>Alcance {n(u.alcance)}</small></div>
      </div>
      <div className="trk-texto">{frases.map((f, i) => <p key={i}>{f}</p>)}</div>
      <h4 className="trk-h4">Subcampañas en el corte</h4>
      <table className="trk-tabla">
        <thead><tr><th>Subcampaña</th><th>Publicaciones</th><th>% del corte</th><th>Referencia</th><th>Negativo (Onclusive)</th></tr></thead>
        <tbody>
          {d.subcampanas.map((s) => (
            <tr key={s.id}>
              <td><span className="trk-dot" style={{ background: s.color || "#999" }} />{s.nombre}</td>
              <td>{n(s.n)}</td><td>{pct(s.n, u.total)}</td><td>{n(s.anterior)}</td>
              <td>{n(s.sent_onclusive.negativo)} ({pct(s.sent_onclusive.negativo, s.n)})</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="trk-nota">Una misma publicación puede contar en varias subcampañas: los porcentajes no suman 100%.</p>
    </section>
  );
}

// ───────────────────────────────────────── Universo
function Barras({ serie, color, alto = 90 }) {
  const max = Math.max(1, ...serie.map((x) => x.n));
  return (
    <div className="trk-barras" style={{ height: alto + 22 }} role="img" aria-label="Publicaciones por día">
      {serie.map((x) => (
        <div key={x.dia} className="trk-barra" title={`${diaLargo(x.dia)}: ${n(x.n)}${x.x ? ` (X ${n(x.x)})` : ""}`}>
          <div className="trk-barra-col" style={{ height: alto }}>
            <div style={{ height: `${(100 * x.n) / max}%`, background: color }}>
              {x.x ? <div className="trk-barra-x" style={{ height: `${(100 * x.x) / Math.max(1, x.n)}%` }} /> : null}
            </div>
          </div>
          <span>{serie.length <= 31 ? aFecha(x.dia).getUTCDate() : ""}</span>
        </div>
      ))}
    </div>
  );
}

function FilaSent({ s, total }) {
  return SENT.map(([k]) => <td key={k}>{n(s?.[k])} <small>({pct(s?.[k] || 0, total)})</small></td>);
}

function Universo({ d }) {
  const u = d.universo;
  return (
    <section className="trk-bloque">
      <h3 className="trk-h">Universo analizado</h3>
      {d.ventana.dias > 1 && <>
        <h4 className="trk-h4">Publicaciones por día</h4>
        <Barras serie={u.por_dia} color="var(--ident-primario, #56132C)" />
        {u.x_sin_texto > 0 && <p className="trk-nota"><span className="trk-leyenda-x" /> Parte de X (sin texto)</p>}
      </>}
      <h4 className="trk-h4">Sentimiento</h4>
      <table className="trk-tabla">
        <thead><tr><th>Lectura</th>{SENT.map(([k, t, sg]) => <th key={k}>{sg} {t}</th>)}</tr></thead>
        <tbody>
          <tr><td>Onclusive</td><FilaSent s={u.sent_onclusive} total={u.total} /></tr>
          <tr><td>Recalculado <small>(solo con texto)</small></td><FilaSent s={u.sent_recalculado} total={u.total} /></tr>
        </tbody>
      </table>
      <p className="trk-nota">«Recalculado» es nuestro clasificador sobre el texto; X no trae texto y queda «Sin clasificar» en esa lectura.</p>
      <h4 className="trk-h4">Por red o medio</h4>
      <table className="trk-tabla">
        <thead><tr><th>Red o medio</th><th>Publicaciones</th><th>Referencia</th>{SENT.map(([k, t, sg]) => <th key={k}>{sg} {t}</th>)}</tr></thead>
        <tbody>
          {u.por_red.filter((r) => r.n || r.anterior).map((r) => (
            <tr key={r.plataforma}>
              <td>{r.plataforma}{r.sin_texto ? <small> · sin texto</small> : null}</td>
              <td>{n(r.n)} <small>({pct(r.n, u.total)})</small></td><td>{n(r.anterior)}</td>
              <FilaSent s={r.sent_onclusive} total={r.n} />
            </tr>
          ))}
        </tbody>
      </table>
      <p className="trk-nota">El sentimiento por red es el de Onclusive.</p>
    </section>
  );
}

// ───────────────────────────────────────── Seguimiento de temas
function BarraSent({ s, total, etiqueta }) {
  if (!total) return null;
  const c = { positivo: "#22604F", negativo: "#963749", neutral: "#495969", sin: "#AFA8AD" };
  return (
    <div className="trk-sentbar" title={SENT.map(([k, t]) => `${t}: ${n(s[k])}`).join(" · ")}>
      <span className="trk-sentbar-et">{etiqueta}</span>
      <div className="trk-sentbar-b">
        {SENT.map(([k]) => s[k] ? <div key={k} style={{ width: `${(100 * s[k]) / total}%`, background: c[k] }} /> : null)}
      </div>
      <span className="trk-sentbar-n">{pct(s.negativo, total)} neg.</span>
    </div>
  );
}

function Temas({ d, onConfigurar }) {
  const u = d.universo;
  if (!d.subcampanas.length) return (
    <section className="trk-bloque"><p>Esta campaña no tiene subcampañas.{onConfigurar && <> <button className="trk-link" onClick={onConfigurar}>Configurarlas</button></>}</p></section>
  );
  return (
    <section className="trk-bloque">
      <h3 className="trk-h">Seguimiento de temas</h3>
      <p className="trk-texto">Las proporciones usan el total de publicaciones del corte ({n(u.total)}) y pueden solaparse.</p>
      {d.subcampanas.map((s) => {
        const dif = s.n - s.anterior;
        return (
          <article key={s.id} className="trk-ficha" style={{ borderLeftColor: s.color || "#999" }} data-subcampana={s.nombre}>
            <h4>{s.nombre}</h4>
            {s.descripcion && <p className="trk-ficha-que"><b>Qué analizar.</b> {s.descripcion}</p>}
            {s.sin_criterio ? (
              <p className="trk-aviso">Sin criterios: no tiene etiquetas ni palabras.{onConfigurar && <> <button className="trk-link" onClick={onConfigurar}>Configurar</button></>}</p>
            ) : (
              <>
                <p>
                  <b>{n(s.n)} publicaciones</b> ({pct(s.n, u.total)} del corte)
                  {s.anterior || s.n ? <>, frente a {n(s.anterior)} en la referencia{dif ? ` (${dif > 0 ? "+" : "−"}${n(Math.abs(dif))})` : ""}</> : null}.
                  {s.x_sin_texto ? ` ${n(s.x_sin_texto)} de X sin texto.` : ""}
                  <small className="trk-vias"> Entraron por etiqueta {n(s.por_via.etiqueta)} · por palabra {n(s.por_via.palabra)} · X por palabra {n(s.por_via.onclusive)}</small>
                </p>
                {s.x_pendiente && <p className="trk-aviso">X con las palabras nuevas se revisa en la siguiente corrida de Onclusive.</p>}
                <BarraSent s={s.sent_onclusive} total={s.n} etiqueta="Onclusive" />
                <BarraSent s={s.sent_recalculado} total={s.n} etiqueta="Recalculado" />
                {d.ventana.dias > 1 && s.n > 0 && <Barras serie={s.por_dia} color={s.color || "#999"} alto={44} />}
                {s.destacadas.length > 0 && (
                  <ul className="trk-destacadas">
                    {s.destacadas.map((p) => (
                      <li key={p.id}>
                        <span className="trk-meta">{p.plataforma} · {diaCorto(new Date(new Date(p.fecha).getTime() - 6 * 3600e3).toISOString().slice(0, 10))}{p.autor ? ` · ${p.autor}` : ""}{p.interacciones ? ` · ${n(p.interacciones)} interacciones` : ""}</span>
                        {p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer">{p.sin_texto ? "Publicación en X (sin texto)" : (p.texto || "Ver publicación")}</a>
                          : <span>{p.texto || "Sin texto"}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </>
            )}
          </article>
        );
      })}
      <p className="trk-nota">{n(d.sin_subcampana)} publicaciones del corte no entraron en ninguna subcampaña.</p>
    </section>
  );
}

// ───────────────────────────────────────── Anexo
function Anexo({ corte, subcampanas, redes }) {
  const [sub, setSub] = useState("");
  const [red, setRed] = useState("");
  const [pag, setPag] = useState(0);
  const [r, setR] = useState(null);
  const [error, setError] = useState(null);
  const POR = 50;
  useEffect(() => { setPag(0); }, [corte, sub, red]);
  useEffect(() => {
    let vivo = true;
    pedir("/publicaciones", { ...corte, subcampana: sub, plataforma: red, limite: POR, offset: pag * POR })
      .then((x) => { if (vivo) { setR(x); setError(null); } }).catch((e) => { if (vivo) setError(e.message); });
    return () => { vivo = false; };
  }, [corte, sub, red, pag]);
  const paginas = r ? Math.max(1, Math.ceil(r.total / POR)) : 1;
  return (
    <section className="trk-bloque">
      <h3 className="trk-h">Anexo de registros</h3>
      <div className="trk-filtros">
        <select value={sub} onChange={(e) => setSub(e.target.value)} aria-label="Subcampaña">
          <option value="">Todas las publicaciones</option>
          {subcampanas.map((s) => <option key={s.id} value={s.id}>{s.nombre}</option>)}
        </select>
        <select value={red} onChange={(e) => setRed(e.target.value)} aria-label="Red">
          <option value="">Todas las redes</option>
          {redes.filter((x) => x.n).map((x) => <option key={x.plataforma} value={x.plataforma}>{x.plataforma}</option>)}
        </select>
        {r && <span className="trk-nota">{n(r.total)} publicaciones</span>}
      </div>
      {error && <div className="dg5-error">{error}</div>}
      {!r ? <div className="dg5-loader">Cargando…</div> : (
        <>
          <table className="trk-tabla trk-anexo">
            <thead><tr><th>#</th><th>Fecha</th><th>Red</th><th>Publicación</th><th>Sentimiento</th><th>Subcampañas</th></tr></thead>
            <tbody>
              {r.items.map((p, i) => (
                <tr key={p.id}>
                  <td>{p.url ? <a href={p.url} target="_blank" rel="noopener noreferrer">{pag * POR + i + 1}</a> : pag * POR + i + 1}</td>
                  <td>{diaCorto(new Date(new Date(p.fecha).getTime() - 6 * 3600e3).toISOString().slice(0, 10))}</td>
                  <td>{p.plataforma}</td>
                  <td className="trk-anexo-txt">{p.sin_texto ? <i>Sin texto (X)</i> : <>{p.autor && <b>{p.autor}: </b>}{p.texto}</>}</td>
                  <td>{p.sentimiento_fuente ? `Onclusive ${p.sentimiento_fuente}` : "Onclusive —"}{p.sentimiento ? ` · Recalc. ${p.sentimiento}` : ""}</td>
                  <td>{(p.subcampanas || []).join(", ") || "—"}</td>
                </tr>
              ))}
              {!r.items.length && <tr><td colSpan={6} className="trk-nota">Sin publicaciones.</td></tr>}
            </tbody>
          </table>
          {paginas > 1 && (
            <div className="trk-pag">
              <button disabled={pag === 0} onClick={() => setPag(pag - 1)}>Anterior</button>
              <span>Página {pag + 1} de {paginas}</span>
              <button disabled={pag + 1 >= paginas} onClick={() => setPag(pag + 1)}>Siguiente</button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
