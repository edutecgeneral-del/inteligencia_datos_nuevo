import { useState, useEffect, useRef } from "react";
import SentimientoDoble from "./SentimientoDoble.jsx";
import { LineasMenciones, DonaPlataformas, colorPlataforma } from "./graficosDigital";
import ReporteDigital from "./ReporteDigital";

import { opcionesCampana, urlConCampana } from "./campanaActiva.js";
/*
 * MonitorDigital — motor fusionado. CONSERVA el diseño del panel de Menciones
 * (clases dg5-* originales, misma tipografía) y le añade la lógica de Publicaciones.
 * Filtros compartidos → Panorama (métricas) y Detalle (publicaciones) que SIEMPRE coinciden
 * porque leen del mismo universo (core.digital_monitor).
 */

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/digital";
const POR_PAGINA = 50;
const nf = (v) => (v == null ? 0 : Number(v).toLocaleString("es-MX"));

export default function MonitorDigital({ ambito }) {
  const [vista, setVista] = useState("panorama");
  const [candidato, setCandidato] = useState("");
  const [desde, setDesde] = useState("");
  const [hasta, setHasta] = useState("");
  const [plataforma, setPlataforma] = useState("");
  const [origen, setOrigen] = useState("");
  const [tipo, setTipo] = useState("");
  const [sentimiento, setSentimiento] = useState("");
  const [temaId, setTemaId] = useState("");
  const [orden, setOrden] = useState("reciente");
  const [pagina, setPagina] = useState(0);

  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");
  const [refrescando, setRefrescando] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  // Fecha LOCAL (no UTC: de noche en México toISOString ya daría el día siguiente)
  function hoyISO(off = 0) {
    const d = new Date(); d.setDate(d.getDate() - off);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  // Sin fechas = todo el histórico (Panorama, Detalle y Reporte usan la misma ventana)
  const atajoActivo =
    !desde && !hasta ? "todo"
    : desde === hoyISO(0) && hasta === hoyISO(0) ? "hoy"
    : desde === hoyISO(1) && hasta === hoyISO(1) ? "ayer"
    : desde === hoyISO(6) && hasta === hoyISO(0) ? "7d"
    : desde === hoyISO(29) && hasta === hoyISO(0) ? "30d" : "";
  function atajo(t) {
    if (t === "hoy") { setDesde(hoyISO(0)); setHasta(hoyISO(0)); }
    else if (t === "ayer") { setDesde(hoyISO(1)); setHasta(hoyISO(1)); }
    else if (t === "7d") { setDesde(hoyISO(6)); setHasta(hoyISO(0)); }
    else if (t === "30d") { setDesde(hoyISO(29)); setHasta(hoyISO(0)); }
    else if (t === "todo") { setDesde(""); setHasta(""); }
    setPagina(0);
  }
  function params(extra = {}) {
    const p = new URLSearchParams();
    if (ambito != null) p.set("ambito", ambito);
    if (candidato) p.set("candidato_id", candidato);
    if (desde) p.set("desde", desde);
    if (hasta) p.set("hasta", hasta);
    if (plataforma) p.set("plataforma", plataforma);
    if (origen) p.set("origen", origen);
    if (tipo) p.set("tipo", tipo);
    if (sentimiento) p.set("sentimiento", sentimiento);
    if (temaId) p.set("tema_id", temaId);
    p.set("orden", orden);
    Object.entries(extra).forEach(([k, v]) => p.set(k, v));
    return p;
  }

  useEffect(() => {
    let vivo = true;
    if (data) setRefrescando(true); else setEstado("cargando");
    fetch(`${API}/monitor?${params({ vista: "ambos", limite: POR_PAGINA, offset: pagina * POR_PAGINA })}`, opcionesCampana())
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { if (!vivo) return; setData(d); setEstado(d.estado === "con_datos" ? "listo" : "sin_datos"); setRefrescando(false); })
      .catch((e) => { if (vivo) { setErrMsg(e.message); setEstado("error"); setRefrescando(false); } });
    return () => { vivo = false; };
  }, [ambito, candidato, desde, hasta, plataforma, origen, tipo, sentimiento, temaId, orden, pagina]);

  useEffect(() => { setPagina(0); }, [ambito, candidato, desde, hasta, plataforma, origen, tipo, sentimiento, orden]);

  function exportarCSV() { window.open(urlConCampana(`${API}/monitor?${params({ export: "csv" })}`), "_blank"); }

  const reporteRef = useRef(null);
  const [generando, setGenerando] = useState(false);

  async function generarReporte() {
    if (!reporteRef.current) return;
    setGenerando(true);

    // Clonar el área del reporte y capturarla FUERA DE PANTALLA,
    // así el usuario nunca ve los filtros esconderse ni ningún parpadeo.
    const original = reporteRef.current;
    const clon = original.cloneNode(true);
    clon.classList.add("dg5-capturando");
    // Contenedor oculto fuera de la vista (pero renderizable)
    const jaula = document.createElement("div");
    jaula.style.position = "fixed";
    jaula.style.left = "-10000px";
    jaula.style.top = "0";
    jaula.style.width = original.scrollWidth + "px";
    jaula.style.background = "#fff";
    jaula.appendChild(clon);
    document.body.appendChild(jaula);

    async function svgAImagen(svg, refRect) {
      const clone = svg.cloneNode(true);
      const w = refRect.width || 400, h = refRect.height || 300;
      clone.setAttribute("width", w); clone.setAttribute("height", h);
      const xml = new XMLSerializer().serializeToString(clone);
      const svg64 = "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(xml)));
      const imgEl = new Image();
      await new Promise((res, rej) => { imgEl.onload = res; imgEl.onerror = rej; imgEl.src = svg64; });
      const cv = document.createElement("canvas");
      cv.width = w * 2; cv.height = h * 2;
      const ctx = cv.getContext("2d"); ctx.scale(2, 2); ctx.drawImage(imgEl, 0, 0, w, h);
      const reemplazo = document.createElement("img");
      reemplazo.src = cv.toDataURL("image/png");
      reemplazo.style.width = w + "px"; reemplazo.style.height = h + "px";
      svg.parentNode.replaceChild(reemplazo, svg);
    }

    try {
      const [{ default: html2canvas }, { default: jsPDF }] = await Promise.all([
        import("html2canvas"), import("jspdf"),
      ]);
      // Convertir los SVG del CLON a imágenes (usando tamaños de los SVG originales visibles)
      const svgsOrig = Array.from(original.querySelectorAll("svg"));
      const svgsClon = Array.from(clon.querySelectorAll("svg"));
      for (let i = 0; i < svgsClon.length; i++) {
        const rect = (svgsOrig[i] || svgsClon[i]).getBoundingClientRect();
        try { await svgAImagen(svgsClon[i], rect); } catch (e) { /* seguir */ }
      }

      const canvas = await html2canvas(clon, {
        scale: 2, backgroundColor: "#ffffff", useCORS: true, logging: false,
        windowWidth: clon.scrollWidth,
      });
      const pdf = new jsPDF({ orientation: "portrait", unit: "mm", format: "a4" });
      const pw = pdf.internal.pageSize.getWidth();
      const ph = pdf.internal.pageSize.getHeight();
      const margen = 8;
      const anchoUtil = pw - margen * 2;
      const altoImg = (canvas.height * anchoUtil) / canvas.width;
      const altoPag = ph - margen * 2;

      if (altoImg <= altoPag) {
        pdf.addImage(canvas.toDataURL("image/png"), "PNG", margen, margen, anchoUtil, altoImg);
      } else {
        let y = 0;
        while (y < canvas.height) {
          const frac = Math.min((altoPag / anchoUtil) * canvas.width, canvas.height - y);
          const cvPag = document.createElement("canvas");
          cvPag.width = canvas.width; cvPag.height = frac;
          cvPag.getContext("2d").drawImage(canvas, 0, y, canvas.width, frac, 0, 0, canvas.width, frac);
          const altoPagImg = (frac * anchoUtil) / canvas.width;
          if (y > 0) pdf.addPage();
          pdf.addImage(cvPag.toDataURL("image/png"), "PNG", margen, margen, anchoUtil, altoPagImg);
          y += frac;
        }
      }
      pdf.save(`reporte_monitoreo_${ventana.desde || "inicio"}_${ventana.hasta || "hoy"}.pdf`);
    } catch (e) {
      alert("No se pudo generar el PDF: " + (e?.message || e));
    } finally {
      document.body.removeChild(jaula);  // quitar el clon oculto
      setGenerando(false);
    }
  }

  if (estado === "cargando" && !data) return <div className="dg5-loader">Cargando monitoreo…</div>;
  if (estado === "error") return <div className="dg5-error">No se pudo cargar: {errMsg}</div>;
  if (estado === "sin_datos") return (
    <div className="dg5-vacio"><div className="dg5-vacio-t">Sin monitoreo digital para este ámbito todavía</div>
    <p className="dg5-vacio-x">Se activa al conectar la ingesta de redes.</p></div>
  );

  const candidatos = data.candidatos || [];
  const plataformas = data.plataformas || [];
  const temas = data.temas || [];
  const ventana = data.ventana || {};
  const pan = data.panorama || {};
  const det = data.detalle || {};
  const conteos = pan.conteos || {};
  const porPlat = pan.por_plataforma || {};
  const porCandidato = pan.por_candidato || [];
  const totalCand = porCandidato.reduce((s, c) => s + (c.total || 0), 0);
  const total = det.total || 0;
  const totalPaginas = Math.max(1, Math.ceil(total / POR_PAGINA));

  const fmtFecha = (iso) => { try { return new Date(iso).toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); } catch { return ""; } };
  const colorSent = (s) => s === "positivo" ? "#2e9e5b" : s === "negativo" ? "#d1434a" : "#9aa0a6";
  const etiSent = (s) => s === "positivo" ? "Positivo" : s === "negativo" ? "Negativo" : "Neutral";

  return (
    <div className={"dg5-apartado" + (refrescando ? " dg5-refrescando" : "")}>
      {/* Encabezado del REPORTE — solo visible al imprimir (PDF) */}
      <div ref={reporteRef} className="dg5-reporte-area">
      <div className="dg5-reporte-head">
        <div className="dg5-reporte-marca">Tablero Electoral · Monitoreo Digital</div>
        <h1 className="dg5-reporte-titulo">
          Reporte de monitoreo{candidato ? ` — ${(candidatos.find((c) => String(c.id) === String(candidato)) || {}).nombre || ""}` : " — Todos los candidatos"}
        </h1>
        <div className="dg5-reporte-sub">
          Periodo: {ventana.desde} al {ventana.hasta}
          {plataforma && ` · Plataforma: ${plataforma}`}
          {origen && ` · Origen: ${origen === "voceria" ? "Vocería" : "Externas"}`}
          {tipo && ` · Tipo: ${tipo === "post" ? "Posts" : "Comentarios"}`}
          {" · Generado: "}{new Date().toLocaleDateString("es-MX", { day: "2-digit", month: "long", year: "numeric" })}
        </div>
      </div>
      {/* Encabezado + conmutador de vista */}
      <div className="dg5-ap-head">
        <div>
          <h3 className="dg5-ap-t">Monitoreo</h3>
          <p className="dg5-ap-s">Panorama y publicaciones · {atajoActivo === "todo" ? "todo el histórico · " : ""}{ventana.desde} → {ventana.hasta}</p>
        </div>
        <div className="dg5-periodos" role="group">
          <button className={"dg5-periodo" + (vista === "panorama" ? " activo" : "")} onClick={() => setVista("panorama")}>Panorama</button>
          <button className={"dg5-periodo" + (vista === "detalle" ? " activo" : "")} onClick={() => setVista("detalle")}>Detalle</button>
          <button className={"dg5-periodo" + (vista === "reporte" ? " activo" : "")} onClick={() => setVista("reporte")}>Reporte</button>
          {vista === "panorama" && (
            <button className="dg5-reporte-btn" onClick={generarReporte} disabled={generando} title="Descargar reporte PDF del panorama">
              {generando ? "Generando…" : "📄 Generar reporte"}
            </button>
          )}
        </div>
      </div>

      {/* FILTROS COMPARTIDOS (reusa dg5-feed-filtros del diseño original) */}
      <div className="dg5-feed-fechas">
        <select className="dg5-filtro-cand" value={candidato} onChange={(e) => setCandidato(e.target.value)}>
          <option value="">Todos los candidatos</option>
          {candidatos.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.es_postulante ? " ●" : ""}</option>)}
        </select>
        <label>Desde <input type="date" value={desde} onChange={(e) => setDesde(e.target.value)} /></label>
        <label>Hasta <input type="date" value={hasta} onChange={(e) => setHasta(e.target.value)} /></label>
        <div className="dg5-atajos">
          <button className={atajoActivo === "hoy" ? "activo" : ""} onClick={() => atajo("hoy")}>Hoy</button>
          <button className={atajoActivo === "ayer" ? "activo" : ""} onClick={() => atajo("ayer")}>Ayer</button>
          <button className={atajoActivo === "7d" ? "activo" : ""} onClick={() => atajo("7d")}>7 días</button>
          <button className={atajoActivo === "30d" ? "activo" : ""} onClick={() => atajo("30d")}>30 días</button>
          <button className={atajoActivo === "todo" ? "activo" : ""} onClick={() => atajo("todo")}>Todo</button>
        </div>
      </div>
      <div className="dg5-feed-filtros">
        <select value={plataforma} onChange={(e) => setPlataforma(e.target.value)}>
          <option value="">Todas las plataformas</option>
          {plataformas.map((p) => <option key={p} value={p}>{p}</option>)}
        </select>
        <select value={origen} onChange={(e) => setOrigen(e.target.value)}>
          <option value="">Vocería + externas</option>
          <option value="voceria">Solo vocería</option>
          <option value="externa">Solo externas</option>
        </select>
        <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
          <option value="">Posts + comentarios</option>
          <option value="post">Solo posts</option>
          <option value="comentario">Solo comentarios</option>
        </select>
        <select value={sentimiento} onChange={(e) => setSentimiento(e.target.value)}>
          <option value="">Todo sentimiento</option>
          <option value="positivo">Positivo</option>
          <option value="neutral">Neutral</option>
          <option value="negativo">Negativo</option>
        </select>
        <select value={temaId} onChange={(e) => setTemaId(e.target.value)}>
          <option value="">Todos los temas</option>
          {temas.map((t) => <option key={t.id} value={t.id}>{t.nombre}</option>)}
        </select>
        {vista === "detalle" && (
          <div className="dg5-feed-orden">
            <button className={"dg5-orden-b" + (orden === "reciente" ? " on" : "")} onClick={() => setOrden("reciente")}>Recientes</button>
            <button className={"dg5-orden-b" + (orden === "engagement" ? " on" : "")} onClick={() => setOrden("engagement")}>Más virales</button>
          </div>
        )}
      </div>

      {/* ===== VISTA REPORTE ===== usa los MISMOS filtros de arriba; su propia estructura abajo */}
      {vista === "reporte" && (
        <ReporteDigital
          ambito={ambito}
          candidato={candidato}
          candidatos={candidatos}
          desde={desde}
          hasta={hasta}
          plataforma={plataforma}
          origen={origen}
          tipo={tipo}
          sentimiento={sentimiento}
          temaId={temaId}
        />
      )}

      {/* Conteos + vistas Panorama/Detalle: solo cuando NO es reporte */}
      {vista !== "reporte" && (<>
      {/* Panel de conteos (reusa dg5-conteos original) — común a ambas vistas */}
      <div className="dg5-conteos">
        <div className="dg5-conteo dg5-conteo-total">
          <div className="dg5-conteo-num">{nf(conteos.total)}</div>
          <div className="dg5-conteo-lbl">Publicaciones</div>
        </div>
        <div className="dg5-conteo-grupo">
          <div className="dg5-conteo-mini"><b>{nf(conteos.posts)}</b> posts</div>
          <div className="dg5-conteo-mini"><b>{nf(conteos.comentarios)}</b> comentarios</div>
        </div>
        <div className="dg5-conteo-grupo">
          <div className="dg5-conteo-mini"><span className="pt-voceria" />{nf(conteos.voceria)} vocería</div>
          <div className="dg5-conteo-mini"><span className="pt-externa" />{nf(conteos.externa)} externas</div>
        </div>
        <div className="dg5-conteo-grupo dg5-conteo-sent">
          <div className="dg5-conteo-mini pos"><b>{nf(conteos.positivo)}</b> positivas</div>
          <div className="dg5-conteo-mini neu"><b>{nf(conteos.neutral)}</b> neutrales</div>
          <div className="dg5-conteo-mini neg"><b>{nf(conteos.negativo)}</b> negativas</div>
        </div>
        {vista === "detalle" && (
          <button className="dg5-export" onClick={exportarCSV} title="Descargar el listado filtrado">⬇ Exportar CSV</button>
        )}
      </div>
      {Object.keys(porPlat).length > 0 && (
        <div className="dg5-conteo-plats">
          {Object.entries(porPlat).map(([plat, n]) => (
            <button key={plat} className={"dg5-plat-chip" + (plataforma === plat ? " on" : "")}
              onClick={() => setPlataforma(plataforma === plat ? "" : plat)}>
              <span className="dg5-plat-pt" style={{ background: colorPlataforma(plat) }} />{plat}: <b>{nf(n)}</b>
            </button>
          ))}
        </div>
      )}

      {/* Barra comparativa por candidato — solo con 2+ candidatos (evita barra trivial con uno) */}
      {porCandidato.length > 1 && (
        <div className="dg5-cand-barra">
          <div className="dg5-cand-barra-track">
            {porCandidato.map((c) => {
              const pct = totalCand > 0 ? (c.total / totalCand) * 100 : 0;
              return (
                <button key={c.candidato_id}
                  className={"dg5-cand-seg" + (String(candidato) === String(c.candidato_id) ? " on" : "")}
                  style={{ width: pct + "%", background: c.color || "#8a8178" }}
                  title={`${c.nombre}: ${nf(c.total)} (${pct.toFixed(0)}%)`}
                  onClick={() => setCandidato(String(candidato) === String(c.candidato_id) ? "" : String(c.candidato_id))} />
              );
            })}
          </div>
          <div className="dg5-cand-ley">
            {porCandidato.map((c) => (
              <span key={c.candidato_id} className="dg5-cand-ley-it">
                <span className="dg5-cand-ley-pt" style={{ background: c.color || "#8a8178" }} />
                {c.nombre}{c.es_postulante ? " ●" : ""}: <b>{nf(c.total)}</b>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* ===== VISTA ACTIVA ===== */}
      {vista === "panorama" ? (
        <>
          {/* Tarjetas por plataforma — con indicador de delta vs periodo anterior (diseño original) */}
          <div className="dg5-tarjetas">
            {(pan.tarjetas || []).map((t, k) => (
              <div className="dg5-tarjeta" key={k}>
                <div className="dg5-tarjeta-plat">
                  <span className="dg5-tarjeta-pt" style={{ background: colorPlataforma(t.plataforma) }} />
                  {t.plataforma}
                </div>
                <div className="dg5-tarjeta-num">{nf(t.menciones)}</div>
                {t.delta_pct != null ? (
                  <div className={"dg5-tarjeta-delta " + (t.delta_pct > 0 ? "sube" : t.delta_pct < 0 ? "baja" : "igual")}>
                    {t.delta_pct > 0 ? "▲" : t.delta_pct < 0 ? "▼" : "="} {Math.abs(t.delta_pct).toFixed(1)}%
                    <span className="dg5-tarjeta-vs"> vs. periodo anterior</span>
                  </div>
                ) : (
                  <div className="dg5-tarjeta-delta igual">sin periodo previo</div>
                )}
              </div>
            ))}
          </div>
          {/* Gráfica de líneas por candidato */}
          <section className="dg5-seccion">
            <div className="dg5-seccion-head">
              <h4 className="dg5-seccion-t">Volumen diario{candidato ? "" : " por candidato"}</h4>
              <div className="dg5-ley">
                {candidatos.filter((c) => !candidato || String(c.id) === String(candidato)).map((c) => (
                  <span className="dg5-ley-it" key={c.id}>
                    <span className="dg5-ley-pt" style={{ background: c.color || "#8a8178" }} />
                    {c.nombre}{c.es_postulante ? " ●" : ""}
                  </span>
                ))}
              </div>
            </div>
            <LineasMenciones serie={pan.serie || []} candidatos={candidatos} picos={[]} eventos={data.eventos || []} />
          </section>
          {/* Dona: distribución por plataforma */}
          <section className="dg5-seccion">
            <div className="dg5-seccion-head">
              <h4 className="dg5-seccion-t">Distribución por plataforma</h4>
              <span className="dg5-seccion-nota">posts · {ventana.desde} – {ventana.hasta}</span>
            </div>
            <DonaPlataformas distribucion={pan.distribucion || []} />
          </section>

          {/* Tabla comparativa por candidato — modo "Todos" con 2+ candidatos (clave en el reporte) */}
          {!candidato && porCandidato.length > 1 && (
            <section className="dg5-seccion dg5-tabla-comp">
              <div className="dg5-seccion-head">
                <h4 className="dg5-seccion-t">Comparativo entre candidatos</h4>
              </div>
              <table className="dg5-comp-tabla">
                <thead>
                  <tr><th>Candidato</th><th>Menciones</th><th>Positivas</th><th>Neutrales</th><th>Negativas</th><th>Sentimiento neto</th></tr>
                </thead>
                <tbody>
                  {porCandidato.map((c) => {
                    const neto = c.total > 0 ? Math.round(100 * (c.positivo - c.negativo) / c.total) : 0;
                    return (
                      <tr key={c.candidato_id}>
                        <td><span className="dg5-comp-pt" style={{ background: c.color || "#8a8178" }} />{c.nombre}{c.es_postulante ? " ●" : ""}</td>
                        <td className="num"><b>{nf(c.total)}</b></td>
                        <td className="num pos">{nf(c.positivo)}</td>
                        <td className="num neu">{nf(c.neutral)}</td>
                        <td className="num neg">{nf(c.negativo)}</td>
                        <td className={"num " + (neto > 0 ? "pos" : neto < 0 ? "neg" : "neu")}>{neto > 0 ? "+" : ""}{neto}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          )}
        </>
      ) : (
        <>
          {/* DETALLE: publicaciones — DISEÑO ORIGINAL (dg5-post) */}
          <div className="dg5-feed">
            {(det.menciones || []).length === 0 && <div className="dg5-vacio-x">No hay publicaciones con estos filtros.</div>}
            {(det.menciones || []).map((m) => (
              <div className={"dg5-post" + (m.origen === "voceria" ? " dg5-post-voceria" : "")} key={m.id}>
                <div className="dg5-post-top">
                  <span className="dg5-post-plat">{m.plataforma}</span>
                  <span className="dg5-post-autor">@{m.autor}</span>
                  <span className={"dg5-post-origen " + (m.origen === "voceria" ? "es-voceria" : "es-externa")}>
                    {m.origen === "voceria" ? "Vocería" : "Externa"}
                  </span>
                  {m.tipo === "comentario" && <span className="dg5-post-tipo">Comentario</span>}
                  <span className="dg5-post-fecha">{fmtFecha(m.fecha)}</span>
                  <SentimientoDoble recalculado={m.sentimiento} fuente={m.sentimiento_fuente} />
                </div>
                <div className="dg5-post-texto">{m.texto}</div>
                <div className="dg5-post-pie">
                  {m.tema && <span className="dg5-post-tema">{m.tema}</span>}
                  <span className="dg5-post-eng">❤ {nf(m.likes)} · ↻ {nf(m.retweets)} · 💬 {nf(m.replies)}</span>
                  {m.url && <a className="dg5-post-link" href={m.url} target="_blank" rel="noopener noreferrer">Ver original ↗</a>}
                </div>
              </div>
            ))}
          </div>
          {total > POR_PAGINA && (
            <div className="dg5-paginacion">
              <button disabled={pagina === 0} onClick={() => setPagina((p) => Math.max(0, p - 1))}>← Anterior</button>
              <span className="dg5-pag-info">Página {pagina + 1} de {totalPaginas} · {nf(total)} publicaciones</span>
              <button disabled={pagina + 1 >= totalPaginas} onClick={() => setPagina((p) => p + 1)}>Siguiente →</button>
            </div>
          )}
        </>
      )}
      </>)}
      </div>
    </div>
  );
}
