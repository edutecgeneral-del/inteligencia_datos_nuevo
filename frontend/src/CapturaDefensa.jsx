// CapturaDefensa.jsx — app de campo, módulo DEFENSA DEL VOTO (fase 6, bloque 7a).
// El representante ve sus casillas: dónde están, cómo llegar y su lista nominal.
// Representante de casilla = una casilla; representante general = varias.
// Coordinadores y administradores pueden buscar cualquier casilla del ámbito por sección.
// Bloque 7b: desde cada casilla se reporta una INCIDENCIA (tipo del catálogo u «Otra» con
// texto, gravedad en semáforo que elige quien reporta, descripción y hasta 3 fotos). Se
// guarda primero en el teléfono y se envía sola cuando hay señal (cola offline).
// Bloque 7c: al cierre se captura el ACTA de la casilla: foto obligatoria y los votos tal como
// vienen en el acta; si la suma no cuadra o pasa la lista nominal, se avisa antes de enviar.
import { useEffect, useState } from "react";
import { comprimir } from "./CapturaMovilizacion.jsx";
import { encolar } from "./colaOffline.js";
import "./CapturaMovilizacion.css";
import "./CapturaDefensa.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api";

const comoLlegar = (c) => c.latitud != null && c.longitud != null
  ? `https://www.google.com/maps/search/?api=1&query=${c.latitud},${c.longitud}`
  : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([c.ubicacion, c.domicilio].filter(Boolean).join(", "))}`;

// Semáforo de gravedad: lo elige quien reporta.
export const GRAVEDAD = [
  { clave: "verde",    nombre: "Leve",  desc: "No afecta la votación",                 color: "#2e9e5b" },
  { clave: "amarillo", nombre: "Media", desc: "Afecta, pero la casilla sigue",         color: "#e0a52a" },
  { clave: "rojo",     nombre: "Grave", desc: "Se detuvo la votación o hay riesgo",    color: "#d14040" },
];
const COLOR_GRAVEDAD = Object.fromEntries(GRAVEDAD.map((g) => [g.clave, g.color]));
const hora = (t) => (t ? new Date(t).toLocaleTimeString("es-MX", { hour: "2-digit", minute: "2-digit" }) : "");
const uid = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
const etiquetaCasilla = (clave) => { const m = String(clave || "").match(/^\d+-0*(\d+)-(.+)$/); return m ? `${m[1]} ${m[2]}` : clave; };

function FormIncidencia({ casilla, tipos, cabecera, candado, onListo, onCancelar }) {
  const [tipo, setTipo] = useState("");
  const [otro, setOtro] = useState("");
  const [gravedad, setGravedad] = useState("");
  const [descripcion, setDescripcion] = useState("");
  const [fotos, setFotos] = useState([]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  const agregarFotos = async (e) => {
    const files = [...(e.target.files || [])]; e.target.value = "";
    const nuevas = [];
    for (const f of files) { const d = await comprimir(f); if (d) nuevas.push(d); }
    setFotos((prev) => [...prev, ...nuevas].slice(0, 3));
  };
  const falta = !tipo ? "qué pasó" : tipo === "otra" && otro.trim().length < 3 ? "describir la incidencia en «¿Qué pasó?»" : !gravedad ? "la gravedad" : "";

  const enviar = async () => {
    if (falta || enviando) return;
    setEnviando(true); setError("");
    // App de campo: candado de GPS (8b), obligatorio. Tablero: ubicación si está disponible.
    const cand = candado?.activo ? await candado.verificar() : { ok: true };
    if (!cand.ok) { setError(cand.mensaje); setEnviando(false); return; }
    const pos = cand.gps ? { latitude: cand.gps.lat, longitude: cand.gps.lon } : await new Promise((r) => {
      if (!navigator.geolocation) return r(null);
      navigator.geolocation.getCurrentPosition((p) => r(p.coords), () => r(null), { timeout: 4000, maximumAge: 60000 });
    });
    try {
      const nombreTipo = tipo === "otra" ? otro.trim() : (tipos.find((t) => t.clave === tipo)?.nombre || tipo);
      await encolar({
        endpoint: `${API}/captura/defensa/incidencias`,
        cabecera,
        etiqueta: `Incidencia · casilla ${etiquetaCasilla(casilla.casilla)} · ${nombreTipo}`,
        payload: {
          casilla_clave: casilla.casilla, tipo, otro_texto: tipo === "otra" ? otro.trim() : null,
          gravedad, descripcion: descripcion.trim() || null, fotos,
          lat: pos?.latitude ?? null, lon: pos?.longitude ?? null, gps: cand.gps,
          ocurrida_en: new Date().toISOString(), uid_cliente: uid(),
        },
      });
      onListo();
    } catch {
      setError("No se pudo guardar en el teléfono. Intenta de nuevo.");
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="def-form">
      <div className="def-form-cab">
        <div>
          <div className="def-form-tit">Reportar incidencia</div>
          <div className="cap-sub">Sección {casilla.seccion} · {casilla.tipo}</div>
        </div>
        <button className="cap-cambiar" onClick={onCancelar}>Cancelar</button>
      </div>

      <p className="cap-lbl">¿Qué pasó?</p>
      <div className="def-tipos" role="radiogroup" aria-label="Tipo de incidencia">
        {tipos.map((t) => (
          <button key={t.clave} role="radio" aria-checked={tipo === t.clave}
            className={"def-tipo-op" + (tipo === t.clave ? " on" : "")} onClick={() => setTipo(t.clave)}>{t.nombre}</button>
        ))}
      </div>
      {tipo === "otra" && (
        <input className="cap-select def-otro" maxLength={120} placeholder="Escribe qué pasó" aria-label="Escribe qué pasó"
          value={otro} onChange={(e) => setOtro(e.target.value)} autoFocus />
      )}

      <p className="cap-lbl">Gravedad</p>
      <div className="def-semaforo" role="radiogroup" aria-label="Gravedad">
        {GRAVEDAD.map((g) => (
          <button key={g.clave} role="radio" aria-checked={gravedad === g.clave} aria-label={`${g.nombre}: ${g.desc}`}
            className={"def-grav" + (gravedad === g.clave ? " on" : "")}
            style={gravedad === g.clave ? { background: g.color, borderColor: g.color, color: "#fff" } : { borderColor: g.color }}
            onClick={() => setGravedad(g.clave)}>
            <span className="def-grav-luz" style={{ background: g.color }} />
            <b>{g.nombre}</b><small>{g.desc}</small>
          </button>
        ))}
      </div>

      <p className="cap-lbl">Detalles (opcional)</p>
      <textarea className="cap-select def-desc" rows={3} maxLength={1000} placeholder="Qué viste, a qué hora empezó, quiénes participaron…"
        aria-label="Detalles" value={descripcion} onChange={(e) => setDescripcion(e.target.value)} />

      <p className="cap-lbl">Fotos (opcional, {fotos.length}/3)</p>
      <div className="cap-fotos">
        {fotos.map((f, i) => (
          <div className="cap-foto" key={i}>
            <img src={f} alt={`Foto ${i + 1}`} />
            <button onClick={() => setFotos((p) => p.filter((_, j) => j !== i))} aria-label={`Quitar foto ${i + 1}`}>×</button>
          </div>
        ))}
        {fotos.length < 3 && (
          <label className="cap-foto-add" aria-label="Agregar foto">
            +
            <input type="file" accept="image/*" capture="environment" multiple onChange={agregarFotos} hidden />
          </label>
        )}
      </div>

      {error && <div className="cap-error def-err">{error}</div>}
      <button className="cap-guardar def-enviar" disabled={!!falta || enviando || candado?.bloqueado} onClick={enviar}>
        {enviando ? "Guardando…" : falta ? `Falta ${falta}` : "Enviar incidencia"}
      </button>
    </div>
  );
}

// ───────────── Acta de casilla (7c): foto + números tal como vienen en el acta ─────────────
const ESTADO_ACTA = { capturada: "por verificar", verificada: "verificada", con_inconsistencia: "con inconsistencia" };

// Campo numérico del acta (fuera del formulario para que no pierda el foco al teclear).
function Campo({ id, etiqueta, valor, onCambio, fuerte }) {
  return (
    <label className={"def-acta-campo" + (fuerte ? " fuerte" : "")}>
      <span>{etiqueta}</span>
      <input inputMode="numeric" pattern="[0-9]*" placeholder="0" value={valor} aria-label={etiqueta} id={id}
        onChange={(e) => onCambio(e.target.value.replace(/\D/g, "").slice(0, 4))} />
    </label>
  );
}

function FormActa({ casilla, boleta, cabecera, candado, onListo, onCancelar }) {
  const [fotos, setFotos] = useState([]);
  const [v, setV] = useState({});                 // { opcion_id: "12" }
  const [nr, setNr] = useState("");
  const [nulos, setNulos] = useState("");
  const [total, setTotal] = useState("");
  const [revisar, setRevisar] = useState(null);   // avisos antes de enviar
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  const agregarFotos = async (e) => {
    const files = [...(e.target.files || [])]; e.target.value = "";
    const nuevas = [];
    for (const f of files) { const d = await comprimir(f, 1800, 0.8); if (d) nuevas.push(d); }   // más resolución: hay que leer números
    setFotos((prev) => [...prev, ...nuevas].slice(0, 3));
  };
  const num = (x) => (x === "" ? 0 : Number(x));
  const opciones = boleta.flatMap((c) => c.opciones);
  const suma = opciones.reduce((a, o) => a + num(v[o.id] ?? ""), 0) + num(nr) + num(nulos);
  const ln = Number(casilla.lista_nominal) || 0;
  const falta = !fotos.length ? "la foto del acta" : total === "" ? "el total de votos del acta" : "";

  const avisos = () => {
    const a = [];
    if (suma !== num(total)) a.push(`La suma de lo que capturaste (${suma}) no es igual al total del acta (${num(total)}).`);
    if (ln > 0 && Math.max(suma, num(total)) > ln) a.push(`Hay más votos que personas en la lista nominal de la casilla (${ln}).`);
    return a;
  };
  const intentar = () => {
    if (falta) return;
    const a = avisos();
    if (a.length) { setRevisar(a); return; }
    enviar();
  };
  const enviar = async () => {
    setEnviando(true); setError("");
    const cand = candado?.activo ? await candado.verificar() : { ok: true }; // candado de GPS (8b)
    if (!cand.ok) { setError(cand.mensaje); setRevisar(null); setEnviando(false); return; }
    try {
      await encolar({
        endpoint: `${API}/captura/defensa/actas`,
        cabecera,
        etiqueta: `Acta · casilla ${etiquetaCasilla(casilla.casilla)}`,
        payload: {
          casilla_clave: casilla.casilla,
          votos: Object.fromEntries(opciones.map((o) => [o.id, num(v[o.id] ?? "")])),
          no_registrados: num(nr), nulos: num(nulos), total_acta: num(total),
          fotos, uid_cliente: uid(), gps: cand.gps,
        },
      });
      onListo(casilla.casilla);
    } catch {
      setError("No se pudo guardar en el teléfono. Intenta de nuevo.");
    } finally { setEnviando(false); }
  };

  if (revisar) {
    return (
      <div className="def-form">
        <div className="def-form-tit">Revisa antes de enviar</div>
        <ul className="def-avisos">{revisar.map((t, i) => <li key={i}>{t}</li>)}</ul>
        <p className="cap-sub">Compara cada número con la foto. Si así vienen en el acta, envíala: tu coordinador la revisará.</p>
        <div className="def-dos">
          <button className="cap-cambiar" onClick={() => setRevisar(null)}>Corregir</button>
          <button className="cap-guardar def-enviar" disabled={enviando} onClick={enviar}>{enviando ? "Guardando…" : "Sí, así viene en el acta"}</button>
        </div>
        {error && <div className="cap-error def-err">{error}</div>}
      </div>
    );
  }

  const cuadra = total !== "" && suma === num(total);

  return (
    <div className="def-form">
      <div className="def-form-cab">
        <div>
          <div className="def-form-tit">Acta de la casilla</div>
          <div className="cap-sub">Sección {casilla.seccion} · {casilla.tipo}{ln ? ` · lista nominal ${ln}` : ""}</div>
        </div>
        <button className="cap-cambiar" onClick={onCancelar}>Cancelar</button>
      </div>

      <p className="cap-lbl">1. Foto del acta (obligatoria, {fotos.length}/3)</p>
      <div className="cap-fotos">
        {fotos.map((f, i) => (
          <div className="cap-foto" key={i}>
            <img src={f} alt={`Foto del acta ${i + 1}`} />
            <button onClick={() => setFotos((p) => p.filter((_, j) => j !== i))} aria-label={`Quitar foto ${i + 1}`}>×</button>
          </div>
        ))}
        {fotos.length < 3 && (
          <label className="cap-foto-add" aria-label="Tomar foto del acta">
            +
            <input type="file" accept="image/*" capture="environment" multiple onChange={agregarFotos} hidden />
          </label>
        )}
      </div>
      <p className="def-ayuda">Que se vea el acta completa y los números se lean bien.</p>

      <p className="cap-lbl">2. Votos, tal como vienen en el acta</p>
      {boleta.map((c) => (
        <div key={c.id} className="def-acta-grupo">
          <div className="def-acta-cont"><i style={{ background: c.color || "#5B6B7A" }} />{c.nombre}</div>
          <div className="def-acta-grid">
            {c.opciones.map((o) => (
              <Campo key={o.id} id={`op-${o.id}`} etiqueta={o.etiqueta} valor={v[o.id] ?? ""}
                onCambio={(x) => setV((p) => ({ ...p, [o.id]: x }))} />
            ))}
          </div>
        </div>
      ))}
      <div className="def-acta-grid def-acta-otros">
        <Campo id="nr" etiqueta="Candidaturas no registradas" valor={nr} onCambio={setNr} />
        <Campo id="nulos" etiqueta="Votos nulos" valor={nulos} onCambio={setNulos} />
        <Campo id="total" etiqueta="Total de votos del acta" valor={total} onCambio={setTotal} fuerte />
      </div>
      <div className={"def-suma" + (total === "" ? "" : cuadra ? " ok" : " mal")} role="status">
        Suma de lo capturado: <b>{suma}</b>
        {total !== "" && (cuadra ? " · cuadra con el total ✓" : ` · no cuadra con el total (${num(total)})`)}
      </div>

      {error && <div className="cap-error def-err">{error}</div>}
      <button className="cap-guardar def-enviar" disabled={!!falta || enviando || candado?.bloqueado} onClick={intentar}>
        {falta ? `Falta ${falta}` : "Enviar acta"}
      </button>
    </div>
  );
}

function MisIncidencias({ lista }) {
  if (!lista?.length) return null;
  return (
    <div className="def-mias">
      {lista.map((i) => (
        <div className="def-mia" key={i.id}>
          <span className="def-mia-luz" style={{ background: COLOR_GRAVEDAD[i.gravedad] }} />
          <span className="def-mia-txt">{i.tipo === "otra" ? i.otro_texto : i.tipo_nombre}</span>
          <span className="def-mia-hora">{hora(i.ocurrida_en)}</span>
          {i.estado === "atendida" && <span className="def-mia-ok">Atendida</span>}
        </div>
      ))}
    </div>
  );
}

function TarjetaCasilla({ c, onReportar, incidencias, acta, onActa }) {
  return (
    <div className="def-casilla">
      <div className="def-casilla-tit">
        <span className="def-sec">Sección {c.seccion}</span>
        <span className="def-tipo">{c.tipo}</span>
      </div>
      {c.ubicacion && <div className="def-ubic">{c.ubicacion}</div>}
      {c.domicilio && <div className="def-dom">{c.domicilio}</div>}
      {c.referencia && <div className="def-ref">{c.referencia}</div>}
      <div className="def-pie">
        <span>Lista nominal: <b>{c.lista_nominal ?? "—"}</b></span>
        <a className="def-llegar" href={comoLlegar(c)} target="_blank" rel="noopener noreferrer">Cómo llegar ↗</a>
      </div>
      {onReportar && (
        <button className="def-reportar" onClick={() => onReportar(c)}>⚠️ Reportar incidencia</button>
      )}
      {acta ? (
        <div className="def-acta-lista">📝 Acta {acta.pendiente ? "guardada, se envía con señal" : `capturada${acta.capturada_en ? ` a las ${hora(acta.capturada_en)}` : ""} · ${ESTADO_ACTA[acta.estado] || acta.estado}`}</div>
      ) : onActa && (
        <button className="def-acta-btn" onClick={() => onActa(c)}>📝 Capturar acta</button>
      )}
      <MisIncidencias lista={incidencias} />
    </div>
  );
}

export default function CapturaDefensa({ campanaId, candado }) {
  const [ctx, setCtx] = useState(null);
  const [error, setError] = useState("");
  const [seccion, setSeccion] = useState("");
  const [otras, setOtras] = useState(null);
  const [buscando, setBuscando] = useState(false);
  const [errorBusca, setErrorBusca] = useState("");
  const [tipos, setTipos] = useState([]);
  const [mias, setMias] = useState([]);
  const [reportando, setReportando] = useState(null);   // casilla en la que se reporta
  const [enviada, setEnviada] = useState(false);
  const [boleta, setBoleta] = useState([]);
  const [actas, setActas] = useState([]);
  const [pendientes, setPendientes] = useState([]);    // actas guardadas en el teléfono (aún sin confirmar)
  const [capturando, setCapturando] = useState(null);  // casilla cuya acta se captura
  const cabecera = campanaId != null ? { "x-campana-id": String(campanaId) } : {};

  const cargarMias = () =>
    fetch(`${API}/captura/defensa/incidencias`, { credentials: "include", headers: cabecera })
      .then((r) => r.json()).then((d) => { if (d.ok) setMias(d.incidencias || []); }).catch(() => {});

  useEffect(() => {
    fetch(`${API}/captura/defensa/incidencias/tipos`, { credentials: "include", headers: cabecera })
      .then((r) => r.json()).then((d) => { if (d.ok) setTipos(d.tipos || []); }).catch(() => {});
    cargarMias();
    fetch(`${API}/captura/defensa/boleta`, { credentials: "include", headers: cabecera })
      .then((r) => r.json()).then((d) => { if (d.ok) setBoleta(d.contendientes || []); }).catch(() => {});
    cargarActas();
  }, [campanaId]);

  function cargarActas() {
    return fetch(`${API}/captura/defensa/actas`, { credentials: "include", headers: cabecera })
      .then((r) => r.json()).then((d) => { if (d.ok) setActas(d.actas || []); }).catch(() => {});
  }

  useEffect(() => {
    fetch(`${API}/captura/defensa/contexto`, { credentials: "include", headers: cabecera })
      .then((r) => r.json())
      .then((d) => { if (d.ok) setCtx(d); else setError(d.error || "No se pudo cargar"); })
      .catch(() => setError("Sin conexión. Intenta de nuevo cuando tengas señal."));
  }, [campanaId]);

  const buscar = async (e) => {
    e.preventDefault();
    if (!seccion) return;
    setBuscando(true); setErrorBusca(""); setOtras(null);
    try {
      const r = await fetch(`${API}/captura/defensa/casillas?seccion=${encodeURIComponent(seccion)}`,
        { credentials: "include", headers: cabecera });
      const d = await r.json();
      if (d.ok) setOtras(d.casillas); else setErrorBusca(d.error || "No se encontró la sección");
    } catch { setErrorBusca("Sin conexión"); } finally { setBuscando(false); }
  };

  if (error) return <div className="cap-envo"><div className="cap-error">{error}</div></div>;
  if (!ctx) return <div className="cap-envo"><div className="cap-cargando">Cargando tus casillas…</div></div>;

  if (capturando) {
    return (
      <div className="cap-envo">
        <FormActa casilla={capturando} boleta={boleta} cabecera={cabecera} candado={candado}
          onCancelar={() => setCapturando(null)}
          onListo={(clave) => { setCapturando(null); setPendientes((p) => [...p, clave]); setEnviada("acta"); setTimeout(cargarActas, 2500); }} />
      </div>
    );
  }
  if (reportando) {
    return (
      <div className="cap-envo">
        <FormIncidencia casilla={reportando} tipos={tipos} cabecera={cabecera} candado={candado}
          onCancelar={() => setReportando(null)}
          onListo={() => { setReportando(null); setEnviada(true); setTimeout(cargarMias, 2500); }} />
      </div>
    );
  }
  const reportar = tipos.length ? (c) => { setEnviada(false); setReportando(c); } : null;
  const deCasilla = (clave) => mias.filter((i) => i.casilla === clave);
  const actaDe = (clave) => actas.find((a) => a.casilla === clave) || (pendientes.includes(clave) ? { pendiente: true } : null);
  const capturar = boleta.length ? (c) => { setEnviada(false); setCapturando(c); } : null;

  const n = ctx.casillas.length;
  return (
    <div className="cap-envo">
      {ctx.simulacro && (
        <div className="def-simulacro" role="status">SIMULACRO · lo que captures aquí es de práctica</div>
      )}
      <h2 className="cap-h">
        {ctx.tipo === "casilla" ? "Representante de casilla" : ctx.tipo === "general" ? "Representante general" : "Defensa del voto"}
      </h2>
      <p className="cap-sub">
        {n === 0 ? "No tienes casillas asignadas." : n === 1 ? "Esta es tu casilla el día de la jornada." : `Cubres ${n} casillas el día de la jornada.`}
      </p>

      {n === 0 && !ctx.puede_elegir && (
        <div className="cap-aviso">Pide a tu coordinador que te asigne tu casilla desde Territorio → Altas.</div>
      )}

      {enviada && (
        <div className="def-enviada" role="status">✓ {enviada === "acta" ? "Acta guardada" : "Incidencia guardada"}. Se envía sola en cuanto haya señal.</div>
      )}

      <div className="def-lista">
        {ctx.casillas.map((c) => <TarjetaCasilla key={c.casilla} c={c} onReportar={reportar} incidencias={deCasilla(c.casilla)}
          acta={actaDe(c.casilla)} onActa={capturar} />)}
      </div>

      {ctx.puede_elegir && (
        <div className="def-buscar">
          <p className="cap-lbl">Apoyar en otra casilla</p>
          <form onSubmit={buscar} className="def-buscar-form">
            <input className="cap-select" inputMode="numeric" placeholder="Número de sección" aria-label="Número de sección"
              value={seccion} onChange={(e) => setSeccion(e.target.value.replace(/\D/g, ""))} />
            <button className="def-buscar-btn" disabled={!seccion || buscando}>{buscando ? "Buscando…" : "Buscar"}</button>
          </form>
          {errorBusca && <div className="cap-aviso">{errorBusca}</div>}
          {otras && <div className="def-lista">{otras.map((c) => <TarjetaCasilla key={c.casilla} c={c} onReportar={reportar} incidencias={deCasilla(c.casilla)}
            acta={actaDe(c.casilla)} onActa={capturar} />)}</div>}
        </div>
      )}

      {!boleta.length && <p className="def-nota">La captura del acta se activa cuando el admin configure la boleta de la campaña.</p>}
    </div>
  );
}
