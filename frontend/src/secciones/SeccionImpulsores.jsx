import { useState, useEffect } from "react";
import { API, nf, nfM, paramsFiltros } from "./reporteUtils";
import { opcionesCampana } from "../campanaActiva.js";

/*
 * SeccionImpulsores — Principales cuentas y medios impulsores del alcance.
 *   - Tabla de cuentas ordenadas por ALCANCE estimado (no por volumen)
 *   - Tabla de medios impulsores (tono + alcance)
 * Responde al objetivo: identificar quién impulsa el alcance orgánico.
 * Endpoint: /digital/reporte/impulsores
 */
const colorTipo = (t) => ({ Medio: "#2f6fb0", Aliado: "#2d7a3e", Adversario: "#b1252b", Influencer: "#c9922e" }[t] || "#7a7a7a");
const colorTono = (s) => s === "positivo" ? "#2d7a3e" : s === "negativo" ? "#b1252b" : "#7a7a7a";
const etiTono = (s) => s === "positivo" ? "Positivo" : s === "negativo" ? "Negativo" : s === "neutral" ? "Neutro" : "—";

export default function SeccionImpulsores({ filtros }) {
  const [data, setData] = useState(null);
  const [estado, setEstado] = useState("cargando");
  const [verCuenta, setVerCuenta] = useState(null); // cuenta/medio a inspeccionar

  useEffect(() => {
    let vivo = true;
    setEstado((prev) => (data ? prev : "cargando"));
    const p = paramsFiltros(filtros);
    fetch(`${API}/reporte/impulsores?${p}`, opcionesCampana())
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => { if (vivo) { setData(d); setEstado("listo"); } })
      .catch(() => { if (vivo) setEstado("error"); });
    return () => { vivo = false; };
  }, [filtros]);

  const cuentas = data?.cuentas || [];
  const medios = data?.medios || [];

  return (
    <section className="rep-sec">
      <div className="rep-sec-head">
        <div>
          <h3 className="rep-sec-t">Principales cuentas y medios impulsores</h3>
          <p className="rep-sec-s">Ordenados por alcance estimado — quién impulsa el alcance orgánico</p>
        </div>
      </div>

      {estado === "cargando" && !data && <div className="rep-loader">Cargando impulsores…</div>}
      {estado === "error" && <div className="rep-error">No se pudo cargar.</div>}

      {estado === "listo" && (
        <>
          {/* Cuentas impulsoras */}
          <div className="rep-subt">Principales cuentas</div>
          {cuentas.length === 0 ? (
            <div className="rep-vacio">Sin cuentas en el periodo.</div>
          ) : (
            <div className="rep-tabla-scroll">
              <table className="rep-tabla-simple">
                <thead>
                  <tr><th>#</th><th>Cuenta</th><th>Plataforma</th><th className="num">Seguidores</th><th className="num">Menciones</th><th className="num">Alcance est.</th><th>Tipo</th></tr>
                </thead>
                <tbody>
                  {cuentas.map((c, i) => (
                    <tr key={i}>
                      <td>{i + 1}</td>
                      <td className="rep-imp-cuenta rep-tema-click" onClick={() => setVerCuenta(c.cuenta)}>{c.cuenta} →</td>
                      <td>{c.plataforma}</td>
                      <td className="num">{nfM(c.seguidores)}</td>
                      <td className="num">{nf(c.menciones)}</td>
                      <td className="num rep-imp-alcance">{nfM(c.alcance)}</td>
                      <td><span className="rep-badge" style={{ background: colorTipo(c.tipo) }}>{c.tipo}</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {/* Medios impulsores */}
          <div className="rep-subt">Principales medios</div>
          {medios.length === 0 ? (
            <div className="rep-vacio">No se detectaron medios en el periodo.</div>
          ) : (
            <div className="rep-tabla-scroll">
              <table className="rep-tabla-simple">
                <thead>
                  <tr><th>Medio</th><th className="num">Menciones</th><th>Tono predom.</th><th className="num">Alcance est.</th></tr>
                </thead>
                <tbody>
                  {medios.map((m, i) => (
                    <tr key={i}>
                      <td className="rep-imp-cuenta rep-tema-click" onClick={() => setVerCuenta(m.medio)}>{m.medio} →</td>
                      <td className="num">{nf(m.menciones)}</td>
                      <td><span className="rep-badge" style={{ background: colorTono(m.tono) }}>{etiTono(m.tono)}</span></td>
                      <td className="num rep-imp-alcance">{nfM(m.alcance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}

      {verCuenta && (
        <ModalCuentaMenciones ambito={filtros.ambito} autor={verCuenta}
          desde={filtros.desde} hasta={filtros.hasta} onCerrar={() => setVerCuenta(null)} />
      )}
    </section>
  );
}

// Modal con las menciones de una cuenta/medio
function ModalCuentaMenciones({ ambito, autor, desde, hasta, onCerrar }) {
  const [data, setData] = useState(null);
  const [offset, setOffset] = useState(0);
  const LIMITE = 30;
  useEffect(() => {
    const p = new URLSearchParams({ ambito, autor, limite: LIMITE, offset });
    if (desde) p.set("desde", desde);
    if (hasta) p.set("hasta", hasta);
    fetch(`${API}/cuenta-menciones?${p}`, opcionesCampana())
      .then((r) => (r.ok ? r.json() : null)).then(setData).catch(() => setData(null));
  }, [ambito, autor, desde, hasta, offset]);
  const menciones = data?.menciones || [];
  const total = data?.total || 0;
  const cSent = (s) => s === "positivo" ? "#2d7a3e" : s === "negativo" ? "#b1252b" : "#7a7a7a";
  return (
    <div className="rep-modal-fondo" onClick={onCerrar}>
      <div className="rep-modal" onClick={(e) => e.stopPropagation()}>
        <div className="rep-modal-head">
          <div>
            <div className="rep-modal-titulo">{autor}</div>
            <div className="rep-modal-sub">{total} menciones en el periodo</div>
          </div>
          <button className="rep-modal-x" onClick={onCerrar}>✕</button>
        </div>
        <div className="rep-modal-lista">
          {!data && <div className="rep-loader">Cargando…</div>}
          {menciones.map((m, i) => (
            <div className="rep-menc" key={i}>
              <div className="rep-menc-cab">
                <span className="rep-menc-plat">{m.plataforma}</span>
                {m.tipo === "comentario" && <span className="rep-menc-tipo">comentario</span>}
                <span style={{ color: cSent(m.sentimiento), fontSize: 10 }}>●</span>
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
