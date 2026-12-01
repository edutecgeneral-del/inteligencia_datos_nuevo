import { useState, useEffect } from "react";
import SentimientoDoble from "../SentimientoDoble.jsx";
import { API, nf, paramsFiltros } from "./reporteUtils";
import { opcionesCampana } from "../campanaActiva.js";

/*
 * SeccionTemas — Principales temas y co-ocurrencias.
 *   - Tabla de temas principales (#, tema, menciones, % del total, sentimiento predominante)
 *   - Co-ocurrencia negativa: términos/actores asociados a la conversación negativa
 *     (ej. "narco" + "corrupto" + @cuenta) — como el ejemplo del documento.
 * Usa los temas curados (topic modeling). Endpoint: /digital/reporte/temas-coocurrencia
 */
const colorSent = (s) => s === "positivo" ? "#2d7a3e" : s === "negativo" ? "#b1252b" : "#7a7a7a";
const etiSent = (s) => s === "positivo" ? "Positivo" : s === "negativo" ? "Negativo" : s === "neutral" ? "Neutro" : "—";

export default function SeccionTemas({ filtros }) {
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");
  const [verTema, setVerTema] = useState(null); // {id, nombre} del tema a inspeccionar

  useEffect(() => {
    let vivo = true;
    setEstado((prev) => (data ? prev : "cargando"));
    const p = paramsFiltros({ ...filtros, candidato: null });
    p.delete("candidato_id");
    fetch(`${API}/reporte/temas-coocurrencia?${p}`, opcionesCampana())
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (vivo) { setData(d); setEstado("listo"); } })
      .catch(() => { if (vivo) setEstado("error"); });
    return () => { vivo = false; };
  }, [filtros]);

  const temas = data?.temas || [];
  const cooc = data?.coocurrencia_negativa || [];

  return (
    <section className="rep-sec">
      <div className="rep-sec-head">
        <div>
          <h3 className="rep-sec-t">Principales temas y co-ocurrencias</h3>
          <p className="rep-sec-s">Temas que emergen de la conversación y sus asociaciones</p>
        </div>
      </div>

      {estado === "cargando" && !data && <div className="rep-loader">Cargando temas…</div>}
      {estado === "error" && <div className="rep-error">No se pudo cargar.</div>}
      {data?.estado === "sin_temas" && (
        <div className="rep-vacio">Aún no hay temas descubiertos. Corre el clasificador de temas.</div>
      )}

      {estado === "listo" && data?.estado === "ok" && (
        <>
          {/* Tabla de temas principales */}
          <div className="rep-tabla-scroll">
            <table className="rep-tabla-simple">
              <thead>
                <tr><th>#</th><th>Tema</th><th className="num">Menciones</th><th className="num">% del total</th><th>Sentimiento predom.</th></tr>
              </thead>
              <tbody>
                {temas.map((t, i) => (
                  <tr key={i}>
                    <td>{i + 1}</td>
                    <td className="rep-tema-nom rep-tema-click" onClick={() => setVerTema({ id: t.tema_id, nombre: t.tema })}>{t.tema} →</td>
                    <td className="num">{nf(t.menciones)}</td>
                    <td className="num">{t.pct}%</td>
                    <td><span className="rep-badge" style={{ background: colorSent(t.sentimiento) }}>{etiSent(t.sentimiento)}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Co-ocurrencia negativa */}
          <div className="rep-subt">Asociaciones negativas</div>
          <p className="rep-cooc-intro">Términos y actores que aparecen frecuentemente asociados a la conversación negativa:</p>
          {cooc.length === 0 ? (
            <div className="rep-vacio">No se detectaron asociaciones negativas en el periodo.</div>
          ) : (
            <div className="rep-tabla-scroll">
              <table className="rep-tabla-simple rep-cooc-tabla">
                <thead>
                  <tr>
                    <th>Tema</th>
                    <th>Términos asociados</th>
                    <th>Actores asociados</th>
                    <th className="num">Menciones</th>
                  </tr>
                </thead>
                <tbody>
                  {cooc.map((c, i) => (
                    <tr key={i}>
                      <td className="rep-cooc-tema rep-tema-click" onClick={() => setVerTema({ id: c.tema_id, nombre: c.tema })}>{c.tema} →</td>
                      <td>
                        <div className="rep-cooc-chips">
                          {(c.terminos || []).slice(0, 5).map((t, k) => (
                            <span className="rep-chip rep-chip-term" key={k}>{t}</span>
                          ))}
                        </div>
                      </td>
                      <td>
                        <div className="rep-cooc-chips">
                          {(c.actores || []).length === 0
                            ? <span className="rep-cooc-vacio-cell">—</span>
                            : (c.actores || []).map((a, k) => (
                              <span className="rep-chip rep-chip-actor" key={k}>@{a.h || a}{a.n ? ` (${a.n})` : ""}</span>
                            ))}
                        </div>
                      </td>
                      <td className="num">{nf(c.menciones)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {verTema && (
        <ModalMencionesTema ambito={filtros.ambito} tema={verTema} onCerrar={() => setVerTema(null)} />
      )}
    </section>
  );
}

// Modal con todas las menciones de un tema (reutiliza el endpoint tema-menciones)
function ModalMencionesTema({ ambito, tema, onCerrar }) {
  const [data, setData] = useState(null);
  const [offset, setOffset] = useState(0);
  const LIMITE = 30;
  useEffect(() => {
    const p = new URLSearchParams({ ambito, tema_id: tema.id, limite: LIMITE, offset });
    fetch(`${API}/tema-menciones?${p}`, opcionesCampana())
      .then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => setData(null));
  }, [ambito, tema.id, offset]);
  const menciones = data?.menciones || [];
  const total = data?.total || 0;
  const cSent = (s) => s === "positivo" ? "#2d7a3e" : s === "negativo" ? "#b1252b" : "#7a7a7a";
  return (
    <div className="rep-modal-fondo" onClick={onCerrar}>
      <div className="rep-modal" onClick={(e) => e.stopPropagation()}>
        <div className="rep-modal-head">
          <div>
            <div className="rep-modal-titulo">{tema.nombre}</div>
            <div className="rep-modal-sub">{total} menciones</div>
          </div>
          <button className="rep-modal-x" onClick={onCerrar}>✕</button>
        </div>
        <div className="rep-modal-lista">
          {!data && <div className="rep-loader">Cargando menciones…</div>}
          {menciones.map((m, i) => (
            <div className="rep-menc" key={i}>
              <div className="rep-menc-cab">
                <span className="rep-menc-autor">{m.autor || "—"}</span>
                <span className="rep-menc-plat">{m.plataforma}</span>
                {m.tipo === "comentario" && <span className="rep-menc-tipo">comentario</span>}
                <SentimientoDoble modo="punto" recalculado={m.sentimiento} fuente={m.sentimiento_fuente} />
                {m.url && <a href={m.url} target="_blank" rel="noopener noreferrer" className="rep-menc-link">ver ↗</a>}
              </div>
              <div className="rep-menc-texto">{m.texto}</div>
            </div>
          ))}
        </div>
        {total > LIMITE && (
          <div className="rep-modal-pag">
            <button disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - LIMITE))}>← Anterior</button>
            <span>{offset + 1}–{Math.min(offset + LIMITE, total)} de {total}</span>
            <button disabled={offset + LIMITE >= total} onClick={() => setOffset((o) => o + LIMITE)}>Siguiente →</button>
          </div>
        )}
      </div>
    </div>
  );
}
