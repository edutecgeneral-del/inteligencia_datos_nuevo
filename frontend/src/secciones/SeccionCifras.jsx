import { useState, useEffect } from "react";
import { API, nf, nfM, paramsFiltros, nombreCandidato } from "./reporteUtils";
import { opcionesCampana } from "../campanaActiva.js";

/*
 * SeccionCifras — Cifras principales (6 tarjetas con variación vs periodo anterior).
 * Endpoint: /digital/reporte/cifras
 */
export default function SeccionCifras({ filtros, candidatos }) {
  const [cifras, setCifras] = useState(null);
  useEffect(() => {
    let vivo = true;
    const p = paramsFiltros(filtros);
    fetch(`${API}/reporte/cifras?${p}`, opcionesCampana())
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (vivo) setCifras(d); })
      .catch(() => { if (vivo) setCifras(null); });
    return () => { vivo = false; };
  }, [filtros]);

  const nombre = nombreCandidato(filtros.candidato, candidatos);

  return (
    <section className="rep-sec">
      <div className="rep-sec-head">
        <div>
          <h3 className="rep-sec-t">Cifras principales</h3>
          <p className="rep-sec-s">{nombre}</p>
        </div>
      </div>
      {!cifras ? (
        <div className="rep-loader">Cargando cifras…</div>
      ) : (
        <div className="rep-cifras">
          <TarjetaCifra lbl="Publicaciones totales" v={cifras.cifras?.publicaciones} hayPrev={cifras.hay_periodo_anterior} tipo="num" />
          <TarjetaCifra lbl="Alcance" v={cifras.cifras?.alcance} hayPrev={cifras.hay_periodo_anterior} tipo="compacto" />
          <TarjetaCifra lbl="Impresiones" v={cifras.cifras?.impresiones} hayPrev={cifras.hay_periodo_anterior} tipo="compacto" />
          <TarjetaCifra lbl="Sentimiento positivo" v={cifras.cifras?.sent_pos} hayPrev={cifras.hay_periodo_anterior} tipo="pct" clase="pos" />
          <TarjetaCifra lbl="Sentimiento negativo" v={cifras.cifras?.sent_neg} hayPrev={cifras.hay_periodo_anterior} tipo="pct" clase="neg" />
          <TarjetaCifra lbl="Sentimiento neutro" v={cifras.cifras?.sent_neu} hayPrev={cifras.hay_periodo_anterior} tipo="pct" clase="neu" />
        </div>
      )}
    </section>
  );
}

function TarjetaCifra({ lbl, v, hayPrev, tipo, clase }) {
  if (!v) return null;
  const fmtVal = tipo === "compacto" ? nfM(v.valor) : tipo === "pct" ? v.valor + "%" : nf(v.valor);
  let variacion = null, dir = "";
  if (!hayPrev) variacion = "Primer período de medición";
  else if (tipo === "pct") { if (v.var_pts != null) { dir = v.var_pts > 0 ? "up" : v.var_pts < 0 ? "down" : ""; variacion = (v.var_pts > 0 ? "▲ +" : v.var_pts < 0 ? "▼ " : "— ") + v.var_pts + " pts."; } }
  else { if (v.var_pct != null) { dir = v.var_pct > 0 ? "up" : v.var_pct < 0 ? "down" : ""; variacion = (v.var_pct > 0 ? "▲ +" : v.var_pct < 0 ? "▼ " : "— ") + v.var_pct + "%"; } }
  return (
    <div className="rep-cifra">
      <div className="rep-cifra-lbl">{lbl}</div>
      <div className={"rep-cifra-val" + (clase ? " " + clase : "")}>{fmtVal}</div>
      {variacion && <div className={"rep-cifra-var" + (dir ? " " + dir : "") + (!hayPrev ? " primero" : "")}>{variacion}</div>}
    </div>
  );
}
