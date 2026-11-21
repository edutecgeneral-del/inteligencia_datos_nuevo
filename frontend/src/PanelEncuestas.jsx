import { useState, useEffect, useMemo } from "react";
import "./PanelEncuestas.css";
import { GraficoTracking, BarrasHorizontales, FichasCandidato, EstatusPostulante } from "./graficosEncuestas";

import { opcionesCampana } from "./campanaActiva.js";
import CapturaEncuestas from "./CapturaEncuestas.jsx";
/*
 * PanelEncuestas — componente 2.2 del Diagnóstico (sistema de campañas).
 * Consume /api/encuestas?ambito=N (core.encuestas_config).
 *
 * Jerarquía pensada para un tomador de decisiones:
 *   1. Intención de voto: número hero + tendencia (móvil 7d) con banda + cortes.
 *   2. Cómo va cada candidato hoy (barras del último corte).
 *   3. Aprobación (móvil 30d): número hero + tendencia.
 *   4. Problemas percibidos (barras).
 * Nada hardcodeado: candidatos, colores, problemas y series vienen del JSON.
 */

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/encuestas";

const MESES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
function fechaLarga(iso) {
  if (!iso) return "";
  const [a, m, d] = iso.split("-").map(Number);
  return `${d} ${MESES[m - 1]} ${a}`;
}

export default function PanelEncuestas({ ambitoId = null }) {
  const [estado, setEstado] = useState("cargando"); // cargando | listo | error | sin_datos
  const [data, setData] = useState(null);
  const [errMsg, setErrMsg] = useState("");
  const [capturar, setCapturar] = useState(false);   // fase 5f: pantalla de captura
  const [version, setVersion] = useState(0);         // se recarga al volver de capturar

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    const q = ambitoId != null ? `?ambito=${encodeURIComponent(ambitoId)}` : "";
    fetch(`${API}${q}`, opcionesCampana())
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => {
        if (!vivo) return;
        if (d.estado === "sin_datos") { setData(d); setEstado("sin_datos"); }
        else { setData(d); setEstado("listo"); }
      })
      .catch((e) => { if (vivo) { setErrMsg(e.message); setEstado("error"); } });
    return () => { vivo = false; };
  }, [ambitoId, version]);

  if (capturar) return <CapturaEncuestas onVolver={() => { setCapturar(false); setVersion((v) => v + 1); }} />;
  const botonCaptura = data?.puede_editar && (
    <div className="enc-barra-captura"><button className="cc-btn" onClick={() => setCapturar(true)}>Capturar encuestas</button></div>
  );

  if (estado === "cargando") return <div className="enc-loader">Cargando encuestas…</div>;
  if (estado === "error") return <div className="enc-error">No se pudieron cargar las encuestas: {errMsg}</div>;
  if (estado === "sin_datos") {
    return (
      <div className="enc-vacio">
        {botonCaptura}
        <div className="enc-vacio-icono" aria-hidden="true">◔</div>
        <div className="enc-vacio-titulo">Sin encuestas para este ámbito todavía</div>
        <p className="enc-vacio-texto">{data?.contrato || "Este componente está listo para recibir microdatos de la casa encuestadora."}</p>
      </div>
    );
  }

  return <>{botonCaptura}<Contenido data={data} /></>;
}

function Contenido({ data }) {
  const postulante = useMemo(
    () => (data.intencion?.candidatos || []).find((c) => c.es_postulante) || null,
    [data]
  );

  // último punto del tracking de voto = "cómo vamos" del postulante.
  // Fase 5f: si no hay seguimiento diario, la tendencia se arma con los cortes de encuesta.
  const cortesV = (data.cortes || []).filter((c) => c.voto != null).map((c) => ({ fecha: c.fecha, valor: Number(c.voto), banda: 0 }));
  const cortesA = (data.cortes || []).filter((c) => c.aprobacion != null).map((c) => ({ fecha: c.fecha, valor: Number(c.aprobacion), banda: 0 }));
  const porCortesV = !(data.tracking_voto || []).length && cortesV.length > 0;
  const porCortesA = !(data.tracking_aprobacion || []).length && cortesA.length > 0;
  const trackVoto = porCortesV ? cortesV : (data.tracking_voto || []);
  const trackAprob = porCortesA ? cortesA : (data.tracking_aprobacion || []);
  const ultimoVoto = trackVoto[trackVoto.length - 1];
  const primerVoto = trackVoto[0];
  const ultimoAprob = trackAprob[trackAprob.length - 1];
  const primerAprob = trackAprob[0];

  const deltaVoto = ultimoVoto && primerVoto ? (ultimoVoto.valor - primerVoto.valor) : null;
  const deltaAprob = ultimoAprob && primerAprob ? (ultimoAprob.valor - primerAprob.valor) : null;

  // dominios de eje ajustados a los datos (con margen), no fijos 0-100
  const domVoto = dominioSerie(trackVoto, 8);
  const domAprob = dominioSerie(trackAprob, 8);

  // cortes de intención (la encuesta puntual) a superponer sobre el tracking:
  // el % del postulante en el último corte, en su fecha de cierre.
  const cortesVoto = useMemo(() => {
    if (porCortesV) return cortesV;
    if (cortesV.length) return cortesV;
    if (!postulante || !data.intencion?.encuesta?.fecha_fin) return [];
    return [{ fecha: data.intencion.encuesta.fecha_fin, valor: postulante.pct }];
  }, [postulante, data, porCortesV, cortesV]);

  return (
    <div className="enc-panel">
      {/* ====== 1. INTENCIÓN DE VOTO POR CANDIDATO (fichas) — lo primero ====== */}
      {data.intencion?.candidatos?.length > 0 && (
        <section className="enc-seccion enc-destacada">
          {/* estatus del candidato cliente: nombre + punto semáforo + leyenda */}
          <EstatusPostulante
            postulante={data.intencion.postulante}
            rangos={data.estatus_rangos || []}
          />
          <div className="enc-seccion-head">
            <h3 className="enc-seccion-t">Intención de voto</h3>
            <span className="enc-seccion-fuente">
              {data.intencion.encuesta?.casa} · {fechaLarga(data.intencion.encuesta?.fecha_fin)}
              {data.intencion.encuesta?.muestra_n ? ` · n=${data.intencion.encuesta.muestra_n}` : ""}
              {data.intencion.encuesta?.margen_error ? ` · ±${data.intencion.encuesta.margen_error}%` : ""}
              {data.intencion.encuesta?.tiene_previa ? " · ▲▼ vs. corte anterior" : ""}
            </span>
          </div>
          <FichasCandidato candidatos={data.intencion.candidatos} />
          {data.intencion.opciones?.length > 0 && (
            <div className="enc-opciones">{data.intencion.opciones.map((o) => `${o.nombre}: ${Number(o.pct).toFixed(1)}%`).join(" · ")}</div>
          )}
        </section>
      )}

      {/* ====== 2. TRACKING DE INTENCIÓN DE VOTO (móvil 7d) — lo segundo ====== */}
      <section className="enc-seccion">
        <div className="enc-hero">
          <div className="enc-hero-num">
            <span className="enc-hero-cifra">
              {ultimoVoto ? ultimoVoto.valor.toFixed(1) : "—"}<span className="enc-hero-pct">%</span>
            </span>
            {deltaVoto != null && (
              <span className={"enc-delta " + (deltaVoto >= 0 ? "sube" : "baja")}>
                {deltaVoto >= 0 ? "▲" : "▼"} {Math.abs(deltaVoto).toFixed(1)} pts
              </span>
            )}
          </div>
          <div className="enc-hero-meta">
            <div className="enc-hero-t">{porCortesV ? "Evolución por encuesta" : "Tracking de intención"}{postulante ? ` · ${postulante.nombre}` : ""}</div>
            <div className="enc-hero-s">{porCortesV ? "Un punto por cada corte" : "Promedio móvil 7 días"}{ultimoVoto ? ` · al ${fechaLarga(ultimoVoto.fecha)}` : ""}</div>
          </div>
        </div>

        <GraficoTracking
          serie={trackVoto}
          color={postulante?.color || "#2a78d6"}
          cortes={cortesVoto}
          dominio={domVoto}
        />

        <LeyendaTracking color={postulante?.color || "#2a78d6"} />
      </section>

      {/* ====== 3. APROBACIÓN (móvil 30d) ====== */}
      {trackAprob.length > 0 && (
        <section className="enc-seccion">
          <div className="enc-hero enc-hero-sec">
            <div className="enc-hero-num">
              <span className="enc-hero-cifra chica">
                {ultimoAprob ? ultimoAprob.valor.toFixed(1) : "—"}<span className="enc-hero-pct">%</span>
              </span>
              {deltaAprob != null && (
                <span className={"enc-delta " + (deltaAprob >= 0 ? "sube" : "baja")}>
                  {deltaAprob >= 0 ? "▲" : "▼"} {Math.abs(deltaAprob).toFixed(1)} pts
                </span>
              )}
            </div>
            <div className="enc-hero-meta">
              <div className="enc-hero-t">Aprobación</div>
              <div className="enc-hero-s">{porCortesA ? "Un punto por cada corte" : "Promedio móvil 30 días"}{ultimoAprob ? ` · al ${fechaLarga(ultimoAprob.fecha)}` : ""}</div>
            </div>
          </div>
          <GraficoTracking serie={trackAprob} color="#1baf7a" dominio={domAprob} />
          <LeyendaTracking color="#1baf7a" sinCortes />
        </section>
      )}

      {/* ====== 4. PROBLEMAS PERCIBIDOS ====== */}
      {data.problemas?.items?.length > 0 && (
        <section className="enc-seccion">
          <div className="enc-seccion-head">
            <h3 className="enc-seccion-t">Principales problemas percibidos</h3>
            <span className="enc-seccion-fuente">Lo que la ciudadanía reporta como más urgente{data.problemas.fuente ? ` · ${data.problemas.fuente.casa}, ${fechaLarga(data.problemas.fuente.fecha_fin)}` : ""}</span>
          </div>
          <BarrasHorizontales items={data.problemas.items} />
        </section>
      )}
    </div>
  );
}

function LeyendaTracking({ color, sinCortes = false }) {
  return (
    <div className="enc-leyenda">
      <span className="enc-ley-it"><span className="enc-ley-linea" style={{ background: color }} />Promedio móvil</span>
      <span className="enc-ley-it"><span className="enc-ley-banda" style={{ background: color }} />Intervalo de confianza</span>
      {!sinCortes && <span className="enc-ley-it"><span className="enc-ley-punto" />Corte de encuesta</span>}
    </div>
  );
}

/* dominio [min,max] de una serie con margen en puntos, redondeado a 5 */
function dominioSerie(serie, margen = 8) {
  if (!serie || !serie.length) return [0, 100];
  let lo = Infinity, hi = -Infinity;
  serie.forEach((p) => {
    const v = Number(p.valor), b = Number(p.banda ?? 0);
    lo = Math.min(lo, v - b); hi = Math.max(hi, v + b);
  });
  lo = Math.max(0, Math.floor((lo - margen) / 5) * 5);
  hi = Math.min(100, Math.ceil((hi + margen) / 5) * 5);
  return [lo, hi];
}
