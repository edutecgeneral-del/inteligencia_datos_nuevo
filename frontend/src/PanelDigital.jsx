import { useState, useEffect } from "react";
import "./PanelDigital.css";
import { LineasMenciones, DonaPlataformas, colorPlataforma, BarrasUnicos, BarrasVocerias, etiquetaSubtipo, BarrasTemasCandidato, MatrizCalor, BarrasVisitasPerfil, DonaOrigenes, tipoCuenta, PastelSOV, BarraApiladaRetorno } from "./graficosDigital";

/*
 * MÓDULO 5 — MONITOREO DIGITAL (sistema de campañas).
 * Shell con 7 apartados en sub-tabs; se construyen por fases.
 *   1. Menciones totales  (F1, VIVO)
 *   2. Menciones únicas   (F2)
 *   3. Visitas e impulsores (F4)
 *   4. Líneas de comunicación / temas (F3)
 *   5. Erosión y pauta    (F5)
 *   6. Panel comparativo  (F6)
 *   7. Tracker de crisis  (placeholder, por decisión del equipo)
 * Nada hardcodeado: candidatos, plataformas, periodos y umbrales vienen de la base.
 */

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/digital";

const APARTADOS = [
  { clave: "feed",       nombre: "Publicaciones",     vivo: true },
  { clave: "menciones",  nombre: "Menciones totales",  vivo: true },
  { clave: "unicas",     nombre: "Menciones únicas",   vivo: true },
  { clave: "impulsores", nombre: "Visitas e impulsores", vivo: true },
  { clave: "temas",      nombre: "Líneas de comunicación", vivo: true },
  { clave: "pauta",      nombre: "Erosión y pauta",    vivo: true },
  { clave: "comparativo", nombre: "Comparativo",       vivo: true },
  { clave: "tracker",    nombre: "Tracker de crisis",  vivo: false },
];

export default function PanelDigital({ municipioId = 1, ambitoId, usuario }) {
  const ambito = ambitoId ?? municipioId;
  const [activo, setActivo] = useState("menciones");

  return (
    <div className="dg5-panel">
      <div className="dg5-head">
        <div>
          <h2 className="dg5-titulo">Monitoreo digital</h2>
          <p className="dg5-sub">Presencia del candidato frente a sus adversarios en redes</p>
        </div>
      </div>

      <div className="dg5-tabs" role="tablist">
        {APARTADOS.map((a) => (
          <button key={a.clave} role="tab" aria-selected={activo === a.clave}
            className={"dg5-tab" + (activo === a.clave ? " activo" : "") + (a.vivo ? "" : " pendiente")}
            onClick={() => setActivo(a.clave)}>
            {a.nombre}
            {a.vivo && <span className="dg5-tab-dot" aria-hidden="true" />}
          </button>
        ))}
      </div>

      {activo === "feed" ? (
        <ApartadoFeed ambito={ambito} />
      ) : activo === "menciones" ? (
        <ApartadoMenciones ambito={ambito} />
      ) : activo === "unicas" ? (
        <ApartadoUnicas ambito={ambito} />
      ) : activo === "temas" ? (
        <ApartadoTemas ambito={ambito} usuario={usuario} />
      ) : activo === "impulsores" ? (
        <ApartadoImpulsores ambito={ambito} />
      ) : activo === "pauta" ? (
        <ApartadoPauta ambito={ambito} />
      ) : activo === "comparativo" ? (
        <ApartadoComparativo ambito={ambito} />
      ) : (
        <EnConstruccion apartado={APARTADOS.find((a) => a.clave === activo)} />
      )}
    </div>
  );
}

/* ============================================================
 * Apartado 1 — MENCIONES TOTALES (candidato vs. oposición)
 * ============================================================ */
function ApartadoMenciones({ ambito }) {
  const [estado, setEstado] = useState("cargando");
  const [data, setData] = useState(null);
  const [dias, setDias] = useState(null); // null → el default del ámbito
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    const params = new URLSearchParams();
    if (ambito != null) params.set("ambito", ambito);
    if (dias != null) params.set("dias", dias);
    fetch(`${API}/menciones?${params}`, { credentials: "include" })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => {
        if (!vivo) return;
        setData(d);
        setEstado(d.estado === "con_datos" ? "listo" : "sin_datos");
      })
      .catch((e) => { if (vivo) { setErrMsg(e.message); setEstado("error"); } });
    return () => { vivo = false; };
  }, [ambito, dias]);

  if (estado === "cargando") return <div className="dg5-loader">Cargando monitoreo…</div>;
  if (estado === "error") return <div className="dg5-error">No se pudo cargar: {errMsg}</div>;
  if (estado === "sin_datos") {
    return (
      <div className="dg5-vacio">
        <div className="dg5-vacio-t">Sin monitoreo digital para este ámbito todavía</div>
        <p className="dg5-vacio-x">{data?.contrato || "Este apartado se activa al conectar la ingesta de redes."}</p>
      </div>
    );
  }

  const meta = data.meta || {};
  const candidatos = data.candidatos || [];
  const postulante = candidatos.find((c) => c.es_postulante);

  return (
    <div className="dg5-apartado">
      {/* Encabezado del apartado: candidato + selector de periodo + nota de actualización */}
      <div className="dg5-ap-head">
        <div>
          <h3 className="dg5-ap-t">Menciones totales</h3>
          <p className="dg5-ap-s">
            {postulante ? <>Candidato: <strong style={{ color: postulante.color }}>{postulante.nombre}</strong> · </> : null}
            actualización {meta.actualizacion} · comparación vs. periodo anterior
          </p>
        </div>
        <div className="dg5-periodos" role="group" aria-label="Periodo">
          {(meta.periodos || []).map((p) => (
            <button key={p}
              className={"dg5-periodo" + ((meta.periodo === p) ? " activo" : "")}
              onClick={() => setDias(p)}>
              {p} días
            </button>
          ))}
        </div>
      </div>

      {/* Tarjetas por plataforma: menciones del candidato + flecha % */}
      <div className="dg5-tarjetas">
        {(data.tarjetas || []).map((t, k) => (
          <div className="dg5-tarjeta" key={k}>
            <div className="dg5-tarjeta-plat">
              <span className="dg5-tarjeta-pt" style={{ background: colorPlataforma(t.plataforma) }} />
              {t.plataforma}
            </div>
            <div className="dg5-tarjeta-num">{Number(t.menciones).toLocaleString("es-MX")}</div>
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

      {/* Gráfico de líneas candidato vs oposición con picos */}
      <section className="dg5-seccion">
        <div className="dg5-seccion-head">
          <h4 className="dg5-seccion-t">Volumen diario por candidato</h4>
          <div className="dg5-ley">
            {candidatos.map((c) => (
              <span className="dg5-ley-it" key={c.id}>
                <span className="dg5-ley-pt" style={{ background: c.color || "#8a8178" }} />
                {c.nombre}{c.es_postulante ? " ●" : ""}
              </span>
            ))}
          </div>
        </div>
        <LineasMenciones serie={data.serie} candidatos={candidatos} picos={data.picos} />
        {(data.picos || []).length > 0 && (
          <p className="dg5-nota-picos">
            Picos marcados: días que superan la media móvil de 7 días en{" "}
            más de 2 desviaciones estándar{(data.picos || []).some((p) => p.etiqueta) ? " · con su evento detonante" : ""}.
          </p>
        )}
      </section>

      {/* Dona: distribución por plataforma */}
      <section className="dg5-seccion">
        <div className="dg5-seccion-head">
          <h4 className="dg5-seccion-t">Distribución por plataforma</h4>
          <span className="dg5-seccion-nota">
            menciones del candidato · {fechaLarga(meta.ventana?.desde)} – {fechaLarga(meta.ventana?.hasta)}
          </span>
        </div>
        <DonaPlataformas distribucion={data.distribucion} />
      </section>
    </div>
  );
}

/* ============================================================
 * Apartado 2 — MENCIONES ÚNICAS (usuarios únicos, ratio, retención, vocerías)
 * ============================================================ */
function ApartadoFeed({ ambito }) {
  const [estado, setEstado] = useState("cargando");
  const [data, setData] = useState(null);
  const [errMsg, setErrMsg] = useState("");
  // filtros
  const [dias, setDias] = useState(30);
  const [plataforma, setPlataforma] = useState("");
  const [sentimiento, setSentimiento] = useState("");
  const [temaId, setTemaId] = useState("");
  const [orden, setOrden] = useState("reciente"); // 'reciente' | 'engagement'

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    const params = new URLSearchParams();
    if (ambito != null) params.set("ambito", ambito);
    params.set("dias", dias);
    params.set("orden", orden);
    params.set("limite", 100);
    if (plataforma) params.set("plataforma", plataforma);
    if (sentimiento) params.set("sentimiento", sentimiento);
    if (temaId) params.set("tema_id", temaId);
    fetch(`${API}/feed?${params}`, { credentials: "include" })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => {
        if (!vivo) return;
        setData(d);
        setEstado(d.estado === "con_datos" ? "listo" : "sin_datos");
      })
      .catch((e) => { if (vivo) { setErrMsg(e.message); setEstado("error"); } });
    return () => { vivo = false; };
  }, [ambito, dias, plataforma, sentimiento, temaId, orden]);

  if (estado === "cargando") return <div className="dg5-loader">Cargando publicaciones…</div>;
  if (estado === "error") return <div className="dg5-error">No se pudo cargar: {errMsg}</div>;
  if (estado === "sin_datos") {
    return (
      <div className="dg5-vacio">
        <div className="dg5-vacio-t">Sin publicaciones para este ámbito todavía</div>
        <p className="dg5-vacio-x">Se activa al conectar la ingesta de redes.</p>
      </div>
    );
  }

  const menciones = data.menciones || [];
  const plataformas = data.plataformas || [];
  const temas = data.temas || [];
  const fmtFecha = (iso) => {
    try { return new Date(iso).toLocaleString("es-MX", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }); }
    catch { return ""; }
  };
  const colorSent = (s) => s === "positivo" ? "#2e9e5b" : s === "negativo" ? "#d1434a" : "#9aa0a6";
  const etiSent = (s) => s === "positivo" ? "Positivo" : s === "negativo" ? "Negativo" : "Neutral";
  const nf = (v) => (v == null ? 0 : Number(v).toLocaleString("es-MX"));

  return (
    <div className="dg5-apartado">
      <div className="dg5-ap-head">
        <div>
          <h3 className="dg5-ap-t">Publicaciones</h3>
          <p className="dg5-ap-s">{nf(data.total)} menciones en el periodo</p>
        </div>
        <div className="dg5-periodos" role="group" aria-label="Periodo">
          {[7, 15, 30].map((p) => (
            <button key={p} className={"dg5-periodo" + (dias === p ? " activo" : "")}
              onClick={() => setDias(p)}>{p}d</button>
          ))}
        </div>
      </div>

      {/* Filtros del feed */}
      <div className="dg5-feed-filtros">
        <select value={plataforma} onChange={(e) => setPlataforma(e.target.value)}>
          <option value="">Todas las plataformas</option>
          {plataformas.map((p) => <option key={p} value={p}>{p}</option>)}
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
        <div className="dg5-feed-orden">
          <button className={"dg5-orden-b" + (orden === "reciente" ? " on" : "")} onClick={() => setOrden("reciente")}>Recientes</button>
          <button className={"dg5-orden-b" + (orden === "engagement" ? " on" : "")} onClick={() => setOrden("engagement")}>Más virales</button>
        </div>
      </div>

      {/* Lista de publicaciones */}
      <div className="dg5-feed">
        {menciones.length === 0 && <div className="dg5-vacio-x">No hay publicaciones con estos filtros.</div>}
        {menciones.map((m) => (
          <div className="dg5-post" key={m.id}>
            <div className="dg5-post-top">
              <span className="dg5-post-plat">{m.plataforma}</span>
              <span className="dg5-post-autor">@{m.autor}</span>
              <span className="dg5-post-fecha">{fmtFecha(m.fecha)}</span>
              <span className="dg5-post-sent" style={{ background: colorSent(m.sentimiento) }}>{etiSent(m.sentimiento)}</span>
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
    </div>
  );
}

function ApartadoUnicas({ ambito }) {
  const [estado, setEstado] = useState("cargando");
  const [data, setData] = useState(null);
  const [dias, setDias] = useState(null);
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    const params = new URLSearchParams();
    if (ambito != null) params.set("ambito", ambito);
    if (dias != null) params.set("dias", dias);
    fetch(`${API}/unicas?${params}`, { credentials: "include" })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => {
        if (!vivo) return;
        setData(d);
        setEstado(d.estado === "con_datos" ? "listo" : "sin_datos");
      })
      .catch((e) => { if (vivo) { setErrMsg(e.message); setEstado("error"); } });
    return () => { vivo = false; };
  }, [ambito, dias]);

  if (estado === "cargando") return <div className="dg5-loader">Cargando menciones únicas…</div>;
  if (estado === "error") return <div className="dg5-error">No se pudo cargar: {errMsg}</div>;
  if (estado === "sin_datos") {
    return (
      <div className="dg5-vacio">
        <div className="dg5-vacio-t">Sin monitoreo digital para este ámbito todavía</div>
        <p className="dg5-vacio-x">{data?.contrato}</p>
      </div>
    );
  }

  const meta = data.meta || {};
  const candidatos = data.candidatos || [];
  const ratio = data.ratio || {};
  const nuevos = data.nuevos || {};
  const ret = data.retenidos || {};
  const SEM_COLOR = { verde: "#0ca30c", amarillo: "#e0a800", rojo: "#d03b3b" };
  const retPositiva = ret.pct != null && Number(ret.pct) >= Number(ret.umbral_positivo || 40);

  return (
    <div className="dg5-apartado">
      <div className="dg5-ap-head">
        <div>
          <h3 className="dg5-ap-t">Menciones únicas</h3>
          <p className="dg5-ap-s">cuentas distintas hablando de cada candidato · actualización {meta.actualizacion}</p>
        </div>
        <div className="dg5-periodos" role="group" aria-label="Periodo">
          {(meta.periodos || []).map((p) => (
            <button key={p} className={"dg5-periodo" + ((meta.periodo === p) ? " activo" : "")}
              onClick={() => setDias(p)}>{p} días</button>
          ))}
        </div>
      </div>

      {/* Hero: ratio con semáforo */}
      <div className="dg5-ratio">
        <div className="dg5-ratio-num-wrap">
          <span className="dg5-ratio-punto" style={{ background: SEM_COLOR[ratio.semaforo] || "#b4b2a9" }} />
          <span className="dg5-ratio-num">{ratio.valor ?? "—"}</span>
          <span className="dg5-ratio-etq" style={{ color: SEM_COLOR[ratio.semaforo] }}>
            conversación {ratio.etiqueta}
          </span>
        </div>
        <div className="dg5-ratio-meta">
          {Number(ratio.menciones||0).toLocaleString("es-MX")} menciones · {Number(ratio.usuarios_unicos||0).toLocaleString("es-MX")} cuentas únicas
          <span className="dg5-ratio-ley">
            {" "}· dispersa &gt;{ratio.umbrales?.verde_min} · moderada {ratio.umbrales?.amarillo_min}–{ratio.umbrales?.verde_min} · concentrada &lt;{ratio.umbrales?.amarillo_min}
          </span>
        </div>
      </div>

      {/* Barras de usuarios únicos diarios por candidato + tendencia */}
      <section className="dg5-seccion">
        <div className="dg5-seccion-head">
          <h4 className="dg5-seccion-t">Usuarios únicos diarios</h4>
          <div className="dg5-ley">
            {candidatos.map((c) => (
              <span className="dg5-ley-it" key={c.id}>
                <span className="dg5-ley-pt" style={{ background: c.color || "#8a8178" }} />
                {c.nombre}{c.es_postulante ? " ●" : ""}
              </span>
            ))}
            <span className="dg5-ley-it"><span className="dg5-ley-linea" /> tendencia 7d</span>
          </div>
        </div>
        <BarrasUnicos serie={data.serie} candidatos={candidatos} />
      </section>

      {/* Tarjetas: nuevos y retenidos */}
      <div className="dg5-dos-tarjetas">
        <div className="dg5-tarjeta">
          <div className="dg5-tarjeta-plat">Usuarios nuevos</div>
          <div className="dg5-tarjeta-num">{Number(nuevos.n||0).toLocaleString("es-MX")}</div>
          <div className="dg5-tarjeta-delta igual">
            {nuevos.pct_de_unicos != null ? `${nuevos.pct_de_unicos}% de las cuentas únicas del periodo` : "—"}
          </div>
          <p className="dg5-tarjeta-def">Mencionaron al candidato por primera vez en el periodo.</p>
        </div>
        <div className="dg5-tarjeta">
          <div className="dg5-tarjeta-plat">Usuarios retenidos</div>
          <div className="dg5-tarjeta-num" style={{ color: retPositiva ? "#0ca30c" : "#d03b3b" }}>
            {ret.pct != null ? `${ret.pct}%` : "—"}
          </div>
          <div className={"dg5-tarjeta-delta " + (retPositiva ? "sube" : "baja")}>
            {retPositiva ? "▲ retención positiva" : "▼ bajo el umbral"} (umbral {ret.umbral_positivo}%)
          </div>
          <p className="dg5-tarjeta-def">Hablaron del candidato en este periodo y también en el anterior.</p>
        </div>
      </div>

      {/* Vocerías propias */}
      <section className="dg5-seccion">
        <div className="dg5-seccion-head">
          <h4 className="dg5-seccion-t">Vocerías propias</h4>
          <span className="dg5-seccion-nota">contribución de cada cuenta oficial a la conversación propia</span>
        </div>
        {(data.vocerias || []).length === 0 ? (
          <p className="dg5-voc-vacio">Sin cuentas oficiales registradas para este ámbito. Se dan de alta en el catálogo de cuentas.</p>
        ) : (
          <>
            <BarrasVocerias vocerias={data.vocerias} />
            <div className="dg5-voc-tabla-wrap">
              <table className="dg5-voc-tabla">
                <thead>
                  <tr><th>Cuenta</th><th>Tipo</th><th>Seguidores</th><th>Menciones</th><th>Alcance est.</th><th>Tendencia</th></tr>
                </thead>
                <tbody>
                  {data.vocerias.map((v, k) => (
                    <tr key={k}>
                      <td><div className="dg5-voc-cta">@{v.handle}</div><div className="dg5-voc-nom">{v.nombre} · {v.plataforma}</div></td>
                      <td>{etiquetaSubtipo(v.subtipo)}</td>
                      <td>{Number(v.followers||0).toLocaleString("es-MX")}</td>
                      <td>{v.menciones}</td>
                      <td>{Number(v.alcance_estimado||0).toLocaleString("es-MX")}</td>
                      <td className={"dg5-voc-tend " + v.tendencia}>
                        {v.tendencia === "sube" ? "▲" : v.tendencia === "baja" ? "▼" : "="}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

/* ============================================================
 * Apartado 4 — LÍNEAS DE COMUNICACIÓN (temas)
 * ============================================================ */
function ApartadoTemas({ ambito, usuario }) {
  const [estado, setEstado] = useState("cargando");
  const [data, setData] = useState(null);
  const [dias, setDias] = useState(null);
  const [errMsg, setErrMsg] = useState("");
  const [modalEmergente, setModalEmergente] = useState(null); // término a aprobar
  const [aprobando, setAprobando] = useState(false);
  const esAdmin = usuario?.rol === "admin";

  const cargar = () => {
    setEstado("cargando");
    const params = new URLSearchParams();
    if (ambito != null) params.set("ambito", ambito);
    if (dias != null) params.set("dias", dias);
    fetch(`${API}/temas?${params}`, { credentials: "include" })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { setData(d); setEstado(d.estado === "con_datos" ? "listo" : "sin_datos"); })
      .catch((e) => { setErrMsg(e.message); setEstado("error"); });
  };
  useEffect(() => { let v = true; if (v) cargar(); return () => { v = false; }; }, [ambito, dias]);

  const aprobarTema = (termino) => {
    setAprobando(true);
    fetch(`${API}/temas/aprobar`, {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clave: termino }),
    })
      .then((r) => r.json())
      .then(() => { setModalEmergente(null); setAprobando(false); cargar(); })
      .catch(() => { setAprobando(false); });
  };

  if (estado === "cargando") return <div className="dg5-loader">Cargando análisis temático…</div>;
  if (estado === "error") return <div className="dg5-error">No se pudo cargar: {errMsg}</div>;
  if (estado === "sin_datos") {
    return <div className="dg5-vacio"><div className="dg5-vacio-t">Sin monitoreo digital todavía</div>
      <p className="dg5-vacio-x">{data?.contrato}</p></div>;
  }

  const meta = data.meta || {};
  const temas = data.temas || [];
  const candidatos = data.candidatos || [];
  const emergentes = data.emergentes || [];
  const alin = data.alineacion || {};

  return (
    <div className="dg5-apartado">
      <div className="dg5-ap-head">
        <div>
          <h3 className="dg5-ap-t">Líneas de comunicación</h3>
          <p className="dg5-ap-s">de qué se habla sobre cada candidato · misma taxonomía que el módulo mediático</p>
        </div>
        <div className="dg5-periodos" role="group" aria-label="Periodo">
          {(meta.periodos || []).map((p) => (
            <button key={p} className={"dg5-periodo" + ((meta.periodo === p) ? " activo" : "")}
              onClick={() => setDias(p)}>{p} días</button>
          ))}
        </div>
      </div>

      {/* ALERTA de tema emergente */}
      <div className={"dg5-emergente-alerta" + (emergentes.length ? " activa" : "")}>
        {emergentes.length === 0 ? (
          <span className="dg5-emergente-none">Temas emergentes: <b>ninguno</b> en los últimos 7 días.</span>
        ) : (
          <>
            <div className="dg5-emergente-txt">
              <span className="dg5-emergente-icono" aria-hidden="true">▲</span>
              <span>
                <b>{emergentes.length} tema{emergentes.length > 1 ? "s" : ""} emergente{emergentes.length > 1 ? "s" : ""}</b>{" "}
                fuera de la taxonomía duplicó su participación.
              </span>
            </div>
            <button className="dg5-emergente-btn" onClick={() => setModalEmergente(emergentes)}>
              Mostrar
            </button>
          </>
        )}
      </div>

      {/* Distribución temática por candidato */}
      <section className="dg5-seccion">
        <div className="dg5-seccion-head">
          <h4 className="dg5-seccion-t">Distribución temática</h4>
          <div className="dg5-ley">
            {candidatos.map((c) => (
              <span className="dg5-ley-it" key={c.id}>
                <span className="dg5-ley-pt" style={{ background: c.color || "#8a8178" }} />
                {c.nombre}{c.es_postulante ? " ●" : ""}
              </span>
            ))}
          </div>
        </div>
        <BarrasTemasCandidato distribucion={data.distribucion} temas={temas} candidatos={candidatos} />
      </section>

      {/* Matriz de calor de sentimiento */}
      <section className="dg5-seccion">
        <div className="dg5-seccion-head">
          <h4 className="dg5-seccion-t">Sentimiento por tema</h4>
          <span className="dg5-seccion-nota">verde favorable · rojo crítico</span>
        </div>
        <MatrizCalor matriz={data.matriz} temas={temas} candidatos={candidatos} />
      </section>

      {/* Alineación temática */}
      <section className="dg5-seccion">
        <div className="dg5-seccion-head">
          <h4 className="dg5-seccion-t">Alineación temática</h4>
          <span className="dg5-seccion-nota">qué tanto habla el candidato de lo que se discute</span>
        </div>
        <div className="dg5-alin">
          <div className="dg5-alin-score">
            <span className="dg5-alin-num">{alin.score ?? "—"}</span>
            <span className="dg5-alin-de">/ 100</span>
          </div>
          <div className="dg5-alin-barras">
            {(alin.detalle || []).map((d, k) => (
              <div className="dg5-alin-fila" key={k}>
                <span className="dg5-alin-tema">{d.tema}</span>
                <div className="dg5-alin-par">
                  <div className="dg5-alin-mini"><div className="dg5-alin-mini-fill cand" style={{ width: `${d.candidato_pct}%` }} /></div>
                  <div className="dg5-alin-mini"><div className="dg5-alin-mini-fill gen" style={{ width: `${d.general_pct}%` }} /></div>
                </div>
                <span className="dg5-alin-nums">{d.candidato_pct}% / {d.general_pct}%</span>
              </div>
            ))}
          </div>
          <p className="dg5-alin-ley">Por tema: <span className="dg5-alin-lg cand">candidato</span> vs. <span className="dg5-alin-lg gen">conversación general</span></p>
        </div>
      </section>

      {/* MODAL de temas emergentes */}
      {modalEmergente && (
        <div className="dg5-modal-fondo" onClick={() => !aprobando && setModalEmergente(null)}>
          <div className="dg5-modal" onClick={(e) => e.stopPropagation()}>
            <h4 className="dg5-modal-t">Temas emergentes detectados</h4>
            <p className="dg5-modal-x">Estos términos ganaron volumen en la conversación pero no están en la taxonomía. ¿Incluir como tema relevante?</p>
            {modalEmergente.map((em, k) => (
              <div className="dg5-modal-item" key={k}>
                <div>
                  <div className="dg5-modal-termino">{em.termino.replace(/_/g, " ")}</div>
                  <div className="dg5-modal-meta">
                    {em.menciones_recientes} menciones en 7 días · {em.negativas} negativas
                    {em.menciones_previas === 0 ? " · nuevo" : ` · antes ${em.menciones_previas}`}
                  </div>
                </div>
                {esAdmin ? (
                  <button className="dg5-modal-si" disabled={aprobando}
                    onClick={() => aprobarTema(em.termino)}>
                    {aprobando ? "…" : "Sí, incluir"}
                  </button>
                ) : (
                  <span className="dg5-modal-solo-admin">Solo un administrador puede incluirlo</span>
                )}
              </div>
            ))}
            <div className="dg5-modal-acciones">
              <button className="dg5-modal-cerrar" onClick={() => setModalEmergente(null)} disabled={aprobando}>
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

/* ============================================================
 * Apartado 3 — VISITAS Y PRINCIPALES IMPULSORES
 * ============================================================ */
function ApartadoImpulsores({ ambito }) {
  const [estado, setEstado] = useState("cargando");
  const [data, setData] = useState(null);
  const [dias, setDias] = useState(null);
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    const params = new URLSearchParams();
    if (ambito != null) params.set("ambito", ambito);
    if (dias != null) params.set("dias", dias);
    fetch(`${API}/impulsores?${params}`, { credentials: "include" })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { if (!vivo) return; setData(d); setEstado(d.estado === "con_datos" ? "listo" : "sin_datos"); })
      .catch((e) => { if (vivo) { setErrMsg(e.message); setEstado("error"); } });
    return () => { vivo = false; };
  }, [ambito, dias]);

  if (estado === "cargando") return <div className="dg5-loader">Cargando visitas e impulsores…</div>;
  if (estado === "error") return <div className="dg5-error">No se pudo cargar: {errMsg}</div>;
  if (estado === "sin_datos") {
    return <div className="dg5-vacio"><div className="dg5-vacio-t">Sin datos de visitas todavía</div>
      <p className="dg5-vacio-x">{data?.contrato}</p></div>;
  }

  const meta = data.meta || {};
  const r = data.resumen || {};
  const impulsores = data.impulsores || [];
  const TONO_COLOR = { positivo: "#0ca30c", negativo: "#d03b3b", neutral: "#8a8178" };
  const TONO_LBL = { positivo: "Favorable", negativo: "Crítico", neutral: "Neutral" };

  return (
    <div className="dg5-apartado">
      <div className="dg5-ap-head">
        <div>
          <h3 className="dg5-ap-t">Visitas y principales impulsores</h3>
          <p className="dg5-ap-s">tráfico a los activos digitales del candidato y quién amplifica la conversación</p>
        </div>
        <div className="dg5-periodos" role="group" aria-label="Periodo">
          {(meta.periodos || []).map((p) => (
            <button key={p} className={"dg5-periodo" + ((meta.periodo === p) ? " activo" : "")}
              onClick={() => setDias(p)}>{p} días</button>
          ))}
        </div>
      </div>

      {/* Tarjetas resumen de visitas */}
      <div className="dg5-tarjetas">
        <div className="dg5-tarjeta">
          <div className="dg5-tarjeta-plat">Visitas a perfiles</div>
          <div className="dg5-tarjeta-num">{Number(r.visitas_perfiles||0).toLocaleString("es-MX")}</div>
          <p className="dg5-tarjeta-def">Suma de visitas a los perfiles sociales oficiales.</p>
        </div>
        <div className="dg5-tarjeta">
          <div className="dg5-tarjeta-plat">Visitas al sitio web</div>
          <div className="dg5-tarjeta-num">{Number(r.visitas_web||0).toLocaleString("es-MX")}</div>
          <p className="dg5-tarjeta-def">Tráfico al sitio oficial de campaña.</p>
        </div>
        <div className="dg5-tarjeta">
          <div className="dg5-tarjeta-plat">Conversiones</div>
          <div className="dg5-tarjeta-num">{Number(r.conversiones||0).toLocaleString("es-MX")}</div>
          <div className="dg5-tarjeta-delta igual">
            {r.tasa_conversion != null ? `${r.tasa_conversion}% del tráfico web` : "—"}
          </div>
        </div>
      </div>

      {/* Visitas a perfiles + orígenes web */}
      <div className="dg5-dos-col">
        <section className="dg5-seccion">
          <div className="dg5-seccion-head"><h4 className="dg5-seccion-t">Visitas a perfiles por plataforma</h4></div>
          <BarrasVisitasPerfil perfiles={data.perfiles} />
        </section>
        <section className="dg5-seccion">
          <div className="dg5-seccion-head"><h4 className="dg5-seccion-t">Origen del tráfico web</h4></div>
          <DonaOrigenes origenes={data.origenes} />
        </section>
      </div>

      {/* Ranking de impulsores */}
      <section className="dg5-seccion">
        <div className="dg5-seccion-head">
          <h4 className="dg5-seccion-t">Principales impulsores</h4>
          <span className="dg5-seccion-nota">cuentas que más mencionan al candidato · clasificadas por tipo y tono</span>
        </div>
        <div className="dg5-imp-tabla-wrap">
          <table className="dg5-imp-tabla">
            <thead>
              <tr>
                <th>#</th><th>Cuenta</th><th>Tipo</th><th>Menciones</th>
                <th>Seguidores</th><th>Alcance est.</th><th>Credibilidad</th><th>Tono</th>
              </tr>
            </thead>
            <tbody>
              {impulsores.map((im, k) => {
                const tc = tipoCuenta(im.tipo);
                return (
                  <tr key={k}>
                    <td className="dg5-imp-rank">{k + 1}</td>
                    <td>
                      <div className="dg5-imp-cta">@{im.handle}</div>
                      {im.nombre && <div className="dg5-imp-nom">{im.nombre}{im.plataforma ? ` · ${im.plataforma}` : ""}</div>}
                    </td>
                    <td><span className="dg5-imp-tipo" style={{ color: tc.color, borderColor: tc.color }}>{tc.lbl}</span></td>
                    <td className="dg5-imp-num">{im.menciones}</td>
                    <td className="dg5-imp-num">{im.followers != null ? Number(im.followers).toLocaleString("es-MX") : "—"}</td>
                    <td className="dg5-imp-num">{im.alcance_estimado ? Number(im.alcance_estimado).toLocaleString("es-MX") : "—"}</td>
                    <td className="dg5-imp-cred">
                      {im.credibilidad != null ? (
                        <span className="dg5-imp-estrellas" title={`Credibilidad ${im.credibilidad}/5`}>
                          {"★".repeat(im.credibilidad)}<span className="dg5-imp-estrellas-off">{"★".repeat(5 - im.credibilidad)}</span>
                        </span>
                      ) : <span className="dg5-imp-na">—</span>}
                    </td>
                    <td>
                      <span className="dg5-imp-tono" style={{ color: TONO_COLOR[im.tono] }}>
                        ● {TONO_LBL[im.tono] || im.tono}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="dg5-imp-leyenda">
          La credibilidad (1–5) aplica solo a cuentas de medios del Directorio Curado. El alcance estimado es menciones × seguidores.
        </p>
      </section>
    </div>
  );
}

/* ============================================================
 * Apartado 5 — EROSIÓN Y POSICIONAMIENTO EN PAUTA
 * ============================================================ */
function ApartadoPauta({ ambito }) {
  const [estado, setEstado] = useState("cargando");
  const [data, setData] = useState(null);
  const [dias, setDias] = useState(null);
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    const params = new URLSearchParams();
    if (ambito != null) params.set("ambito", ambito);
    if (dias != null) params.set("dias", dias);
    fetch(`${API}/pauta?${params}`, { credentials: "include" })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { if (!vivo) return; setData(d); setEstado(d.estado === "con_datos" ? "listo" : "sin_datos"); })
      .catch((e) => { if (vivo) { setErrMsg(e.message); setEstado("error"); } });
    return () => { vivo = false; };
  }, [ambito, dias]);

  if (estado === "cargando") return <div className="dg5-loader">Cargando pauta…</div>;
  if (estado === "error") return <div className="dg5-error">No se pudo cargar: {errMsg}</div>;
  if (estado === "sin_datos") {
    return <div className="dg5-vacio"><div className="dg5-vacio-t">Sin registro de pauta todavía</div>
      <p className="dg5-vacio-x">{data?.contrato}</p></div>;
  }

  const meta = data.meta || {};
  const candidatos = data.candidatos || [];
  const cpi = data.cpi || {};
  const postulante = candidatos.find((c) => c.es_postulante);

  // ¿el postulante lidera orgánico pero va detrás en pagado? → señal de erosión
  const sovOrg = data.sov_organico || [];
  const sovPag = data.sov_pagado || [];
  const liderOrg = sovOrg[0]?.candidato_id;
  const liderPag = sovPag[0]?.candidato_id;
  const hayErosion = postulante && liderOrg === postulante.id && liderPag !== postulante.id;

  return (
    <div className="dg5-apartado">
      <div className="dg5-ap-head">
        <div>
          <h3 className="dg5-ap-t">Erosión y posicionamiento en pauta</h3>
          <p className="dg5-ap-s">impacto de la pauta digital · orgánico vs. pagado</p>
        </div>
        <div className="dg5-periodos" role="group" aria-label="Periodo">
          {(meta.periodos || []).map((p) => (
            <button key={p} className={"dg5-periodo" + ((meta.periodo === p) ? " activo" : "")}
              onClick={() => setDias(p)}>{p} días</button>
          ))}
        </div>
      </div>

      {/* alerta de erosión si aplica */}
      {hayErosion && (
        <div className="dg5-erosion-alerta">
          <span className="dg5-erosion-icono" aria-hidden="true">⚠</span>
          <span>
            <b>Posible erosión:</b> {postulante.nombre} lidera la conversación orgánica pero un adversario
            domina la pauta pagada. La inversión rival puede estar desplazando el posicionamiento propio.
          </span>
        </div>
      )}

      {/* CPI hero + retorno */}
      <div className="dg5-pauta-top">
        <div className="dg5-cpi">
          <div className="dg5-cpi-lbl">Costo por interacción {postulante ? `· ${postulante.nombre}` : ""}</div>
          <div className="dg5-cpi-val-wrap">
            <span className="dg5-cpi-val">${cpi.valor ?? "—"}</span>
            {cpi.delta_pct != null && (
              <span className={"dg5-cpi-delta " + (cpi.mejora ? "bueno" : "malo")}>
                {cpi.delta_pct > 0 ? "▲" : "▼"} {Math.abs(cpi.delta_pct).toFixed(1)}%
                <span className="dg5-cpi-vs"> vs. semana previa</span>
              </span>
            )}
          </div>
          <p className="dg5-cpi-nota">
            {cpi.mejora === true ? "Cada interacción cuesta menos que la semana pasada." :
             cpi.mejora === false ? "Cada interacción cuesta más que la semana pasada." :
             "Sin semana previa para comparar."}
          </p>
        </div>
        <div className="dg5-retorno-wrap">
          <div className="dg5-seccion-t" style={{ marginBottom: 10 }}>Retorno de pauta</div>
          <BarraApiladaRetorno retorno={data.retorno} />
        </div>
      </div>

      {/* dos pasteles SOV */}
      <div className="dg5-dos-col">
        <section className="dg5-seccion">
          <div className="dg5-seccion-head">
            <h4 className="dg5-seccion-t">Share of Voice orgánico</h4>
            <span className="dg5-seccion-nota">menciones no pagadas</span>
          </div>
          <PastelSOV datos={sovOrg} candidatos={candidatos} />
        </section>
        <section className="dg5-seccion">
          <div className="dg5-seccion-head">
            <h4 className="dg5-seccion-t">Share of Voice pagado</h4>
            <span className="dg5-seccion-nota">interacciones por pauta</span>
          </div>
          <PastelSOV datos={sovPag} candidatos={candidatos} />
        </section>
      </div>
    </div>
  );
}

/* ============================================================
 * Apartado 6 — PANEL COMPARATIVO (integra F1-F5 + coherencia)
 * ============================================================ */
function ApartadoComparativo({ ambito }) {
  const [estado, setEstado] = useState("cargando");
  const [data, setData] = useState(null);
  const [dias, setDias] = useState(null);
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    let vivo = true;
    setEstado("cargando");
    const params = new URLSearchParams();
    if (ambito != null) params.set("ambito", ambito);
    if (dias != null) params.set("dias", dias);
    fetch(`${API}/comparativo?${params}`, { credentials: "include" })
      .then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json(); })
      .then((d) => { if (!vivo) return; setData(d); setEstado(d.estado === "con_datos" ? "listo" : "sin_datos"); })
      .catch((e) => { if (vivo) { setErrMsg(e.message); setEstado("error"); } });
    return () => { vivo = false; };
  }, [ambito, dias]);

  if (estado === "cargando") return <div className="dg5-loader">Cargando panel comparativo…</div>;
  if (estado === "error") return <div className="dg5-error">No se pudo cargar: {errMsg}</div>;
  if (estado === "sin_datos") {
    return <div className="dg5-vacio"><div className="dg5-vacio-t">Sin datos comparativos todavía</div>
      <p className="dg5-vacio-x">{data?.contrato}</p></div>;
  }

  const meta = data.meta || {};
  const filas = data.filas || [];
  const coh = data.coherencia || {};
  const SEM = { verde: "#0ca30c", amarillo: "#e0a800", rojo: "#d03b3b" };
  const punto = (color) => <span className="dg5-cmp-pt" style={{ background: SEM[color] || "transparent" }} />;

  // indicadores como filas (tabla transpuesta: indicador × candidato, como la imagen de referencia)
  const fmtNum = (n) => Number(n || 0).toLocaleString("es-MX");
  const fmtDelta = (d) => d == null ? "—" : `${d > 0 ? "▲" : d < 0 ? "▼" : ""}${Math.abs(d).toFixed(0)}%`;

  const INDICADORES = [
    { lbl: "Menciones totales", val: (f) => <>{fmtNum(f.menciones)} <span className={"dg5-cmp-delta " + (f.menciones_delta_pct > 0 ? "sube" : f.menciones_delta_pct < 0 ? "baja" : "")}>{fmtDelta(f.menciones_delta_pct)}</span></> },
    { lbl: "Usuarios únicos", val: (f) => fmtNum(f.usuarios_unicos) },
    { lbl: "Ratio menciones / usuarios", val: (f) => <>{f.ratio ?? "—"} {punto(f.ratio_semaforo)}</> },
    { lbl: "Sentimiento neto", val: (f) => <>{f.sentimiento_neto > 0 ? "+" : ""}{f.sentimiento_neto} {punto(f.sentimiento_semaforo)}</> },
    { lbl: "Tema más asociado", val: (f) => f.tema_top || "—" },
    { lbl: "SOV orgánico", val: (f) => `${f.sov_organico}%` },
    { lbl: "SOV pagado", val: (f) => `${f.sov_pagado}%` },
    { lbl: "Pauta estimada", val: (f) => `$${fmtNum(f.pauta_gasto)}` },
    { lbl: "Coherencia narrativa", val: (f) => {
        if (!f.es_postulante) return <span className="dg5-cmp-na">—</span>;
        if (coh.estado !== "con_datos") return <span className="dg5-cmp-na">definir mensaje</span>;
        return <>{coh.score}% {punto(coh.semaforo)}</>;
      } },
  ];

  return (
    <div className="dg5-apartado">
      <div className="dg5-ap-head">
        <div>
          <h3 className="dg5-ap-t">Panel comparativo</h3>
          <p className="dg5-ap-s">todas las métricas del candidato frente a sus adversarios, de un vistazo</p>
        </div>
        <div className="dg5-periodos" role="group" aria-label="Periodo">
          {(meta.periodos || []).map((p) => (
            <button key={p} className={"dg5-periodo" + ((meta.periodo === p) ? " activo" : "")}
              onClick={() => setDias(p)}>{p} días</button>
          ))}
        </div>
      </div>

      <div className="dg5-cmp-wrap">
        <table className="dg5-cmp-tabla">
          <thead>
            <tr>
              <th className="dg5-cmp-esq">Indicador</th>
              {filas.map((f) => (
                <th key={f.candidato_id} className={"dg5-cmp-ch" + (f.es_postulante ? " post" : "")}>
                  <span className="dg5-cmp-chpt" style={{ background: f.color }} />
                  {f.nombre}
                  {f.es_postulante && <span className="dg5-cmp-badge">tu candidato</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {INDICADORES.map((ind, k) => (
              <tr key={k}>
                <td className="dg5-cmp-rh">{ind.lbl}</td>
                {filas.map((f) => (
                  <td key={f.candidato_id} className={"dg5-cmp-cel" + (f.es_postulante ? " post" : "")}>
                    {ind.val(f)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {coh.estado === "con_datos" && (
        <div className="dg5-cmp-coh-nota">
          <b>Coherencia narrativa:</b> {coh.menciones_alineadas} de {coh.menciones_totales} publicaciones del candidato
          usan las palabras clave de su mensaje central{coh.lema ? ` ("${coh.lema}")` : ""}.
        </div>
      )}
    </div>
  );
}

/* ============================================================ */
function EnConstruccion({ apartado }) {
  const NOTAS = {
    unicas: "Usuarios únicos, ratio de concentración, retención y vocerías propias.",
    impulsores: "Visitas a perfiles y web oficial, y ranking de cuentas impulsoras.",
    temas: "Distribución temática, sentimiento por tema y alerta de temas emergentes.",
    pauta: "Share of Voice orgánico y pagado, costo por interacción y retorno de pauta.",
    comparativo: "Tabla integrada candidato vs. adversarios con todas las métricas.",
    tracker: "Seguimiento por hora de crisis o eventos específicos, con trackers configurables.",
  };
  return (
    <div className="dg5-vacio">
      <div className="dg5-vacio-t">{apartado?.nombre} · en construcción</div>
      <p className="dg5-vacio-x">{NOTAS[apartado?.clave] || "Este apartado se construye en una fase posterior."}</p>
    </div>
  );
}

const MESES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
function fechaLarga(iso) {
  if (!iso) return "";
  const [a, m, d] = iso.split("-").map(Number);
  return `${d} ${MESES[m - 1]}`;
}
