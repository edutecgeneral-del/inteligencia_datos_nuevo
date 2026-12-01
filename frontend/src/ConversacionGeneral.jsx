// ConversacionGeneral.jsx — Conversación general en Líneas de comunicación (Onclusive · O3).
// Todas las menciones del espacio de Onclusive de la campaña, mencionen o no a un candidato, vistas de
// dos formas: lo que SURGE SOLO (temas sin categorías previas, para no sesgar) y la TAXONOMÍA de la
// campaña. Lo que la taxonomía no ve se marca y se puede agregar como tema.
import { useEffect, useState } from "react";
import { opcionesCampana } from "./campanaActiva.js";
import SentimientoDoble from "./SentimientoDoble.jsx";
import "./ConversacionGeneral.css";

const BASE = import.meta.env.VITE_API_URL || "http://localhost:3001";
const API = BASE + "/api/digital";
const nf = (n) => (n ?? 0).toLocaleString("es-MX");
const PERIODOS = [7, 15, 30];
const FUERA = 60; // % de menciones de un tema sin tema de la taxonomía para marcarlo como «fuera»

function Neto({ v }) {
  if (v == null) return <span className="cg-neto">—</span>;
  const c = v > 10 ? "pos" : v < -10 ? "neg" : "neu";
  return <span className={"cg-neto " + c} title="Tono neto: % positivas menos % negativas (recalculado)">{v > 0 ? "+" : ""}{v}</span>;
}
function BarraSent({ d, titulo }) {
  const tot = (d.positivo || 0) + (d.neutral || 0) + (d.negativo || 0);
  const p = (x) => (tot ? (100 * (x || 0)) / tot : 0);
  return (
    <div className="cg-sent">
      <div className="cg-sent-t">{titulo}{d.sin_tono != null && <small> · {nf(d.sin_tono)} sin tono</small>}</div>
      <div className="cg-sent-b">
        <i style={{ width: `${p(d.positivo)}%`, background: "#2e9e5b" }} title={`Positivas ${nf(d.positivo)}`} />
        <i style={{ width: `${p(d.neutral)}%`, background: "#c3c7cc" }} title={`Neutrales ${nf(d.neutral)}`} />
        <i style={{ width: `${p(d.negativo)}%`, background: "#d1434a" }} title={`Negativas ${nf(d.negativo)}`} />
      </div>
      <div className="cg-sent-l"><span>{Math.round(p(d.positivo))}% pos.</span><span>{Math.round(p(d.negativo))}% neg.</span></div>
    </div>
  );
}

export default function ConversacionGeneral() {
  const [dias, setDias] = useState(30);
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [abierto, setAbierto] = useState(null); // { tipo, id, nombre }
  const [menciones, setMenciones] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [agregados, setAgregados] = useState(() => new Set());

  const cargar = () => {
    setError(null);
    fetch(`${API}/conversacion?dias=${dias}`, opcionesCampana())
      .then((r) => r.json()).then((x) => (x.ok === false ? setError(x.error) : setD(x)))
      .catch(() => setError("No se pudo cargar la conversación"));
  };
  useEffect(() => { setD(null); cargar(); }, [dias]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!abierto) { setMenciones(null); return; }
    let vivo = true; setMenciones(null);
    const q = new URLSearchParams({ tipo: abierto.tipo, dias: String(dias) });
    if (abierto.id != null) q.set("id", abierto.id);
    fetch(`${API}/conversacion/menciones?${q}`, opcionesCampana())
      .then((r) => r.json()).then((x) => vivo && setMenciones(x.menciones || []))
      .catch(() => vivo && setMenciones([]));
    return () => { vivo = false; };
  }, [abierto, dias]);

  async function agregarATaxonomia(t) {
    try {
      const r = await fetch(`${BASE}/api/campana-config/temas`, opcionesCampana({
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: t.nombre.replaceAll(" · ", " ").slice(0, 80), terminos: (t.terminos || []).slice(0, 10), color: "#6b7280", activo: true }),
      }));
      const x = await r.json();
      if (!r.ok || x.ok === false) throw new Error(x.error || "No se pudo agregar");
      setAgregados((a) => new Set(a).add(t.id));
      setAviso(`«${t.nombre}» se agregó a la taxonomía. Se aplica en la siguiente actualización diaria; puedes ajustar su nombre y términos en Configuración de campaña.`);
    } catch (e) { setAviso(e.message); }
  }

  const periodos = (
    <div className="cg-periodos" role="group" aria-label="Periodo">
      {PERIODOS.map((p) => <button key={p} type="button" className={p === dias ? "on" : ""} onClick={() => setDias(p)}>{p} días</button>)}
    </div>
  );
  if (error) return <div className="cg"><div className="cg-cab">{periodos}</div><p className="cg-vacio">{error}</p></div>;
  if (!d) return <div className="cg"><p className="cg-vacio">Cargando la conversación…</p></div>;
  if (d.estado !== "con_datos") {
    return (
      <div className="cg">
        <p className="cg-vacio">
          Aún no hay conversación general: llega de Onclusive (Digital → Configuración → Fuente de datos).
          Cada mención del espacio entra aquí, mencione o no a un candidato.
        </p>
      </div>
    );
  }
  const total = d.total || 0;
  const delta = d.total_previo ? Math.round((100 * (total - d.total_previo)) / d.total_previo) : null;
  const fuera = (d.temas_auto || []).filter((t) => (t.fuera_taxonomia_pct ?? 0) >= FUERA);
  const abrir = (tipo, id, nombre) => setAbierto(abierto && abierto.tipo === tipo && abierto.id === id ? null : { tipo, id, nombre });

  return (
    <div className="cg">
      <div className="cg-cab">
        <div>
          <h4>Conversación general del espacio</h4>
          <p>Todas las menciones de Onclusive de esta campaña, mencionen o no a un candidato · {d.ventana.desde} a {d.ventana.hasta}</p>
        </div>
        {periodos}
      </div>
      {aviso && <div className="cg-aviso" role="status">{aviso}<button type="button" onClick={() => setAviso(null)} aria-label="Cerrar">×</button></div>}

      <div className="cg-kpis">
        <div className="cg-kpi"><b>{nf(total)}</b><span>menciones</span>
          {delta != null && <small className={delta >= 0 ? "sube" : "baja"}>{delta >= 0 ? "▲" : "▼"} {Math.abs(delta)}% vs periodo anterior</small>}</div>
        <div className="cg-kpi"><b>{total ? Math.round((100 * d.con_candidato) / total) : 0}%</b><span>menciona a algún candidato</span>
          <small>{(d.por_candidato || []).map((c) => `${c.nombre} ${nf(c.n)}`).join(" · ") || "ninguna"}</small></div>
        <BarraSent d={d.sentimiento.recalculado} titulo="Sentimiento · Recalculado" />
        <BarraSent d={d.sentimiento.onclusive} titulo="Sentimiento · Onclusive" />
      </div>

      {fuera.length > 0 && (
        <div className="cg-alerta">
          <b>Lo que la taxonomía no ve:</b> {fuera.length === 1 ? "un tema de la conversación" : `${fuera.length} temas de la conversación`} casi
          no cae en ningún tema configurado ({fuera.map((t) => `«${t.nombre}»`).join(", ")}).
          {" "}En total, {total ? Math.round((100 * d.sin_taxonomia) / total) : 0}% de las menciones no tiene tema de la taxonomía.
        </div>
      )}

      <div className="cg-caras">
        <section className="cg-cara" aria-label="Lo que surge solo">
          <h5>Lo que surge solo <small>sin categorías previas</small></h5>
          {!(d.temas_auto || []).length ? (
            <p className="cg-vacio">{d.corrida?.mensaje ? `Todavía no hay temas: ${d.corrida.mensaje}.` : "Los temas se calculan una vez al día."}</p>
          ) : (
            <ul className="cg-lista">
              {d.temas_auto.map((t) => (
                <li key={t.id} className={abierto?.tipo === "auto" && abierto.id === t.id ? "on" : ""}>
                  <button type="button" className="cg-fila" onClick={() => abrir("auto", t.id, t.nombre)}>
                    <span className="cg-nom">{t.nombre}</span>
                    <span className="cg-barra"><i style={{ width: `${Math.min(100, (t.pct || 0) * 2)}%` }} /></span>
                    <span className="cg-n">{nf(t.n)} · {t.pct}%</span>
                    <Neto v={t.neto} />
                  </button>
                  <div className="cg-sub">
                    {(t.fuera_taxonomia_pct ?? 0) >= FUERA
                      ? <span className="cg-fuera">Fuera de la taxonomía ({t.fuera_taxonomia_pct}%)</span>
                      : <span>En la taxonomía: {(t.taxonomia || []).map((x) => x.nombre).join(", ") || "—"}</span>}
                    {t.con_candidato_pct > 0 && <span> · {t.con_candidato_pct}% menciona a un candidato</span>}
                    {d.puede_configurar && (t.fuera_taxonomia_pct ?? 0) >= FUERA && !agregados.has(t.id) && (
                      <button type="button" className="cg-link" onClick={() => agregarATaxonomia(t)}>Agregar a la taxonomía</button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
          {d.sin_tema_auto > 0 && (
            <button type="button" className="cg-resto" onClick={() => abrir("sin_auto", null, "Sin tema claro")}>Sin tema claro: {nf(d.sin_tema_auto)} menciones</button>
          )}
        </section>

        <section className="cg-cara" aria-label="Por la taxonomía">
          <h5>Por la taxonomía de la campaña <small>temas configurados</small></h5>
          <ul className="cg-lista">
            {(d.taxonomia || []).map((t) => {
              const dt = t.previo ? Math.round((100 * (t.n - t.previo)) / t.previo) : null;
              return (
                <li key={t.tema_id} className={abierto?.tipo === "taxonomia" && abierto.id === t.tema_id ? "on" : ""}>
                  <button type="button" className="cg-fila" onClick={() => abrir("taxonomia", t.tema_id, t.nombre)} disabled={!t.n}>
                    <span className="cg-nom"><i className="cg-punto" style={{ background: t.color || "#6b7280" }} />{t.nombre}</span>
                    <span className="cg-barra"><i style={{ width: `${Math.min(100, (t.pct || 0) * 2)}%`, background: t.color || undefined }} /></span>
                    <span className="cg-n">{nf(t.n)} · {t.pct ?? 0}%</span>
                    <Neto v={t.neto} />
                  </button>
                  <div className="cg-sub">
                    {dt != null ? <span className={dt >= 0 ? "sube" : "baja"}>{dt >= 0 ? "▲" : "▼"} {Math.abs(dt)}% vs periodo anterior</span> : <span>sin periodo anterior</span>}
                    {t.con_candidato_pct > 0 && <span> · {t.con_candidato_pct}% menciona a un candidato</span>}
                  </div>
                </li>
              );
            })}
          </ul>
          <button type="button" className="cg-resto" onClick={() => abrir("sin_taxonomia", null, "Sin tema de la taxonomía")}>
            Sin tema de la taxonomía: {nf(d.sin_taxonomia)} ({total ? Math.round((100 * d.sin_taxonomia) / total) : 0}%)
          </button>
        </section>
      </div>

      {abierto && (
        <section className="cg-menc" aria-label="Menciones del tema">
          <div className="cg-menc-cab"><b>{abierto.nombre}</b><button type="button" onClick={() => setAbierto(null)} aria-label="Cerrar">×</button></div>
          {!menciones ? <p className="cg-vacio">Cargando…</p> : !menciones.length ? <p className="cg-vacio">Sin menciones.</p> : (
            <ul>
              {menciones.map((m) => (
                <li key={m.id}>
                  <div className="cg-menc-top">
                    <span className="cg-plat">{m.plataforma}</span>
                    <span>{m.autor || "—"}</span>
                    {m.candidato && <span className="cg-cand">{m.candidato}</span>}
                    <span className="cg-fecha">{new Date(m.fecha).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" })}</span>
                    <SentimientoDoble recalculado={m.sentimiento} fuente={m.sentimiento_fuente} />
                  </div>
                  {m.titulo && <div className="cg-menc-tit">{m.titulo}</div>}
                  <div className="cg-menc-txt">{m.texto}</div>
                  {m.url && <a href={m.url} target="_blank" rel="noopener noreferrer">Ver original ↗</a>}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </div>
  );
}
