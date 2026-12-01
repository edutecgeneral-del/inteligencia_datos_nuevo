import { useState, useEffect } from "react";
import SentimientoDoble from "../SentimientoDoble.jsx";
import { API, nf, nfM, paramsFiltros } from "./reporteUtils";
import { opcionesCampana } from "../campanaActiva.js";

/*
 * SeccionContenidos — Contenidos de mayor impacto.
 * Para cada publicación top: cuenta+plataforma, texto, 6 métricas (N/A donde no aplica),
 * y análisis automático (tema + sentimiento + nivel de engagement).
 * Endpoint: /digital/reporte/contenidos-impacto
 */
const colorSent = (s) => s === "positivo" ? "#2d7a3e" : s === "negativo" ? "#b1252b" : "#7a7a7a";
const etiSent = (s) => s === "positivo" ? "positivo" : s === "negativo" ? "negativo" : "neutral";

// análisis automático por plantilla
function analisis(c, maxEng) {
  const nivel = c.engagement >= maxEng * 0.66 ? "muy alto" : c.engagement >= maxEng * 0.33 ? "alto" : "moderado";
  const tema = c.tema && !/^[a-z]+,/.test(c.tema) ? c.tema : (c.tema ? `"${c.tema.split(",")[0]}"` : "conversación general");
  return `Engagement ${nivel} (${nf(c.engagement)} interacciones), con sentimiento ${etiSent(c.sentimiento)}. Impulsó el tema ${tema}.`;
}

// métrica con N/A cuando el valor es null (no aplica a esa plataforma)
function Metrica({ lbl, v, fmt = nf }) {
  return (
    <div className="rep-ci-met">
      <b>{v == null ? "N/A" : fmt(v)}</b><span>{lbl}</span>
    </div>
  );
}

export default function SeccionContenidos({ filtros }) {
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");

  useEffect(() => {
    let vivo = true;
    setEstado((prev) => (data ? prev : "cargando"));
    const p = paramsFiltros(filtros);
    fetch(`${API}/reporte/contenidos-impacto?${p}`, opcionesCampana())
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (vivo) { setData(d); setEstado("listo"); } })
      .catch(() => { if (vivo) setEstado("error"); });
    return () => { vivo = false; };
  }, [filtros]);

  const contenidos = data?.contenidos || [];
  const maxEng = contenidos.length ? Math.max(...contenidos.map((c) => c.engagement || 0)) : 1;

  return (
    <section className="rep-sec">
      <div className="rep-sec-head">
        <div>
          <h3 className="rep-sec-t">Contenidos de mayor impacto</h3>
          <p className="rep-sec-s">Las publicaciones que más impulsaron la conversación</p>
        </div>
      </div>

      {estado === "cargando" && !data && <div className="rep-loader">Cargando contenidos…</div>}
      {estado === "error" && <div className="rep-error">No se pudo cargar.</div>}
      {estado === "listo" && contenidos.length === 0 && (
        <div className="rep-vacio">Sin contenidos en el periodo.</div>
      )}

      {estado === "listo" && contenidos.length > 0 && (
        <div className="rep-ci-lista">
          {contenidos.map((c, i) => (
            <div className="rep-ci-card" key={i}>
              <div className="rep-ci-head">
                <span className="rep-ci-autor">{c.autor}</span>
                <span className="rep-ci-plat">{c.plataforma}</span>
                <SentimientoDoble recalculado={c.sentimiento} fuente={c.sentimiento_fuente} />
                {c.url && <a href={c.url} target="_blank" rel="noopener noreferrer" className="rep-ci-link">ver ↗</a>}
              </div>
              <div className="rep-ci-texto">{c.texto}</div>
              <div className="rep-ci-metricas">
                <Metrica lbl="Replies" v={c.replies} />
                <Metrica lbl="Reposts" v={c.retweets} />
                <Metrica lbl="Quotes" v={c.quotes} />
                <Metrica lbl="Bookmarks" v={c.bookmarks} />
                <Metrica lbl="Likes" v={c.likes} />
                <Metrica lbl="Views" v={c.views} fmt={nfM} />
              </div>
              <div className="rep-ci-analisis">{analisis(c, maxEng)}</div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
