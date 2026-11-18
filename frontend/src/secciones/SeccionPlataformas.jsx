import { useState, useEffect } from "react";
import { API, nf, paramsFiltros, nombreCandidato } from "./reporteUtils";
import { DonaPlataformas, colorPlataforma } from "../graficosDigital";
import { opcionesCampana } from "../campanaActiva.js";

/*
 * SeccionPlataformas — Distribución de menciones por plataforma.
 *   - Tarjeta por plataforma (X, Facebook, Instagram, TikTok, YouTube) con cambio vs periodo anterior
 *   - Gráfico de dona con % por plataforma (colores de marca)
 * Endpoint: /digital/reporte/plataformas
 */

// Orden fijo de plataformas a mostrar (siempre estas 5, aunque alguna venga en 0)
const PLATAFORMAS = ["X", "Facebook", "Instagram", "TikTok", "YouTube"];

export default function SeccionPlataformas({ filtros, candidatos }) {
  const [data, setData] = useState(null);

  useEffect(() => {
    let vivo = true;
    const p = paramsFiltros(filtros);
    fetch(`${API}/reporte/plataformas?${p}`, opcionesCampana())
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (vivo) setData(d); })
      .catch(() => { if (vivo) setData(null); });
    return () => { vivo = false; };
  }, [filtros]);

  const nombre = nombreCandidato(filtros.candidato, candidatos);
  const porPlat = {};
  (data?.plataformas || []).forEach((p) => { porPlat[p.plataforma] = p; });
  // distribución para la dona (solo las que tienen menciones)
  const distribucion = (data?.plataformas || []).map((p) => ({
    name: p.plataforma, plataforma: p.plataforma, menciones: p.menciones, pct: p.pct,
  }));

  return (
    <section className="rep-sec">
      <div className="rep-sec-head">
        <div>
          <h3 className="rep-sec-t">Distribución de menciones por plataforma</h3>
          <p className="rep-sec-s">{nombre}</p>
        </div>
      </div>

      {!data ? (
        <div className="rep-loader">Cargando plataformas…</div>
      ) : (
        <>
          {/* Tarjetas por plataforma — misma tipografía que las chips de Panorama */}
          <div className="rep-plat-cards">
            {PLATAFORMAS.map((plat) => {
              const d = porPlat[plat] || { menciones: 0, pct: 0, var_pct: null };
              const dir = d.var_pct == null ? "" : d.var_pct > 0 ? "up" : d.var_pct < 0 ? "down" : "";
              return (
                <div className="rep-plat-card" key={plat}>
                  <div className="rep-plat-top">
                    <span className="rep-plat-pt" style={{ background: colorPlataforma(plat) }} />
                    <span className="rep-plat-nom">{plat}</span>
                  </div>
                  <div className="rep-plat-datos">
                    {nf(d.menciones)} · {d.pct}%
                    {d.var_pct != null && (
                      <span className={"rep-plat-var " + dir}>
                        {" "}{d.var_pct > 0 ? "▲ +" : d.var_pct < 0 ? "▼ " : "— "}{d.var_pct}%
                      </span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Dona de distribución */}
          <div className="rep-dona-wrap">
            <DonaPlataformas distribucion={distribucion} />
          </div>
        </>
      )}
    </section>
  );
}
