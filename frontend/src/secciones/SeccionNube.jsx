import { useState, useEffect } from "react";
import { API, paramsFiltros } from "./reporteUtils";
import { opcionesCampana } from "../campanaActiva.js";

/*
 * SeccionNube — Nube de palabras y emojis.
 *   - Nube visual: términos dimensionados por frecuencia + emojis más usados
 *   - Nota interpretativa: principales asociaciones positivas y negativas
 * Endpoint: /digital/reporte/nube
 */
export default function SeccionNube({ filtros }) {
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");

  useEffect(() => {
    let vivo = true;
    setEstado((prev) => (data ? prev : "cargando"));
    const p = paramsFiltros(filtros); // incluye candidato + tipo + origen + sentimiento + tema
    fetch(`${API}/reporte/nube?${p}`, opcionesCampana())
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (vivo) { setData(d); setEstado("listo"); } })
      .catch(() => { if (vivo) setEstado("error"); });
    return () => { vivo = false; };
  }, [filtros]);

  const palabras = data?.palabras || [];
  const emojis = data?.emojis || [];
  const asocPos = data?.asoc_positivas || [];
  const asocNeg = data?.asoc_negativas || [];

  // escala de tamaño: mapear frecuencia a un tamaño de fuente (14–44px)
  const maxFrec = palabras.length ? Math.max(...palabras.map((p) => p.frec)) : 1;
  const minFrec = palabras.length ? Math.min(...palabras.map((p) => p.frec)) : 1;
  const tam = (f) => {
    if (maxFrec === minFrec) return 22;
    return Math.round(14 + (f - minFrec) / (maxFrec - minFrec) * 30);
  };
  // color: alternar tonos de la identidad + grises para variedad visual
  const paleta = ["var(--ident-primario, #56132C)", "#9B7427", "#2f6fb0", "#453e3a", "#2d7a3e", "#8a7f76"];
  const color = (i) => paleta[i % paleta.length];

  return (
    <section className="rep-sec">
      <div className="rep-sec-head">
        <div>
          <h3 className="rep-sec-t">Nube de palabras y emojis</h3>
          <p className="rep-sec-s">Términos y emojis más frecuentes de la conversación</p>
        </div>
      </div>

      {estado === "cargando" && !data && <div className="rep-loader">Cargando nube…</div>}
      {estado === "error" && <div className="rep-error">No se pudo cargar.</div>}
      {estado === "listo" && palabras.length === 0 && (
        <div className="rep-vacio">Sin suficiente texto para generar la nube en este periodo.</div>
      )}

      {estado === "listo" && palabras.length > 0 && (
        <>
          {/* Nube de palabras */}
          <div className="rep-nube">
            {palabras.map((p, i) => (
              <span key={i} className="rep-nube-palabra"
                style={{ fontSize: tam(p.frec) + "px", color: color(i) }}
                title={`${p.frec} menciones`}>{p.texto}</span>
            ))}
          </div>

          {/* Emojis */}
          {emojis.length > 0 && (
            <div className="rep-nube-emojis">
              {emojis.map((e, i) => (
                <span key={i} className="rep-nube-emoji" title={`${e.frec} veces`}>
                  {e.emoji}<span className="rep-nube-emoji-frec">{e.frec}</span>
                </span>
              ))}
            </div>
          )}

          {/* Nota interpretativa */}
          <div className="rep-nube-nota">
            <div className="rep-nube-nota-t">Nota interpretativa</div>
            <div className="rep-nube-asoc">
              <div className="rep-nube-asoc-bloque pos">
                <span className="rep-nube-asoc-lbl">Asociaciones positivas:</span>{" "}
                {asocPos.length ? asocPos.join(", ") : "—"}
              </div>
              <div className="rep-nube-asoc-bloque neg">
                <span className="rep-nube-asoc-lbl">Asociaciones negativas:</span>{" "}
                {asocNeg.length ? asocNeg.join(", ") : "—"}
              </div>
            </div>
          </div>
        </>
      )}
    </section>
  );
}
