import { useState, useEffect } from "react";
import { API, nf, paramsFiltros, nombreCandidato } from "./reporteUtils";
import { opcionesCampana } from "../campanaActiva.js";

/*
 * SeccionDesglose — Desglose de publicaciones (posts, comentarios, vocería, externas).
 * Endpoint: /digital/reporte/cifras (reusa el mismo, toma el bloque 'desglose')
 */
export default function SeccionDesglose({ filtros, candidatos }) {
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
  const dg = cifras?.desglose;

  return (
    <section className="rep-sec">
      <div className="rep-sec-head">
        <div>
          <h3 className="rep-sec-t">Desglose de publicaciones</h3>
          <p className="rep-sec-s">{nombre}</p>
        </div>
      </div>
      {!cifras ? (
        <div className="rep-loader">Cargando desglose…</div>
      ) : (
        <div className="rep-desglose">
          <DesgloseItem lbl="Posts" n={dg?.posts} tot={dg?.total} />
          <DesgloseItem lbl="Comentarios" n={dg?.comentarios} tot={dg?.total} />
          <DesgloseItem lbl="Vocería" n={dg?.voceria} tot={dg?.total} />
          <DesgloseItem lbl="Externas" n={dg?.externas} tot={dg?.total} />
        </div>
      )}
    </section>
  );
}

function DesgloseItem({ lbl, n, tot }) {
  const pct = tot > 0 ? Math.round(100 * (n || 0) / tot) : 0;
  return (
    <div className="rep-desg-item">
      <div className="rep-desg-n">{nf(n || 0)}</div>
      <div className="rep-desg-lbl">{lbl} <span className="rep-desg-pct">{pct}%</span></div>
    </div>
  );
}
