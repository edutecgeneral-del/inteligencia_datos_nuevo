// RelatoPorSeccion.jsx — Redacción del relato territorial por sección (fase 5 · bloque 5c).
//
// Vista de Estrategia que ocupa el lienzo (como el mapa conceptual):
//   · izquierda: mapa grande coloreado por tipo de votante; las secciones con relato
//     llevan borde y la elegida se resalta
//   · derecha: avance, filtros (tipo, con/sin relato, número), lista de secciones,
//     el editor de la sección elegida y la opción de aplicar un texto en bloque
// El tipo de votante sale de la lectura electoral de la campaña (partido y umbrales).
// Redactan el admin de la campaña y los coordinadores; el resto solo consulta.
import { useEffect, useMemo, useState } from "react";
import MapaCoropletico, { COLOR_VOTANTE, ETIQUETA_VOTANTE } from "./MapaCoropletico";
import { opcionesCampana } from "./campanaActiva.js";
import "./RelatoPorSeccion.css";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api/estrategia";
const TIPOS = ["duro", "blando", "oposicion"];
const MAX = 2000;

async function pedir(ruta, metodo = "GET", cuerpo) {
  const r = await fetch(API + ruta, opcionesCampana({
    method: metodo,
    headers: cuerpo ? { "Content-Type": "application/json" } : undefined,
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  }));
  let d = {};
  try { d = await r.json(); } catch { /* sin cuerpo */ }
  if (!r.ok || d.ok === false) throw new Error(d.error || `Error ${r.status}`);
  return d;
}

export default function RelatoPorSeccion({ puedeEditar, onCerrar }) {
  const [geo, setGeo] = useState(null);
  const [error, setError] = useState(null);
  const [sel, setSel] = useState(null);                 // seccion_id elegida
  const [filtroTipo, setFiltroTipo] = useState("todos");
  const [filtroRelato, setFiltroRelato] = useState("todas"); // todas | sin | con
  const [buscar, setBuscar] = useState("");
  const [aviso, setAviso] = useState(null);

  async function cargar() {
    try { setGeo(await pedir("/relato-mapa")); setError(null); }
    catch (e) { setError(e.message); }
  }
  useEffect(() => { cargar(); }, []);
  function avisar(t) { setAviso(t); setTimeout(() => setAviso(null), 3500); }

  const secciones = useMemo(
    () => (geo?.features || []).map((f) => f.properties).sort((a, b) => a.seccion - b.seccion),
    [geo]);
  const visibles = useMemo(() => secciones.filter((s) =>
    (filtroTipo === "todos" || (s.tipo_votante || "sin_datos") === filtroTipo)
    && (filtroRelato === "todas" || (filtroRelato === "con" ? s.tiene_relato : !s.tiene_relato))
    && (!buscar.trim() || String(s.seccion).includes(buscar.trim()))
  ), [secciones, filtroTipo, filtroRelato, buscar]);
  const atenuar = useMemo(() => {
    if (visibles.length === secciones.length) return null;
    const ok = new Set(visibles.map((s) => s.seccion_id));
    return new Set(secciones.filter((s) => !ok.has(s.seccion_id)).map((s) => s.seccion_id));
  }, [visibles, secciones]);

  const elegida = secciones.find((s) => s.seccion_id === sel) || null;
  const r = geo?.resumen;

  if (error && !geo) return <div className="rps-error">No se pudo cargar el relato: {error}</div>;
  if (!geo) return <div className="rps-cargando">Cargando secciones…</div>;

  return (
    <div className="rps">
      {aviso && <div className="rps-toast">{aviso}</div>}
      <div className="rps-cab">
        <div>
          <h2>Relato territorial por sección</h2>
          <p>
            {r.con_relato} de {r.total} secciones con relato ({Math.round(Number(r.cobertura_pct) || 0)}%)
            {r.semilla > 0 && <> · <span className="rps-ej">{r.semilla} de ejemplo</span></>}
            {!puedeEditar && <> · Solo lectura</>}
          </p>
        </div>
        <button className="rps-btn sec" onClick={onCerrar}>← Volver al lienzo</button>
      </div>

      <div className="rps-cuerpo">
        <div className="rps-mapa">
          <MapaCoropletico datos={geo} alto={520} ancho={560} marcarRelato seleccion={sel} atenuar={atenuar}
            onSeccion={(p) => setSel(p.seccion_id)} />
        </div>

        <aside className="rps-lado">
          {elegida ? (
            <EditorSeccion key={elegida.seccion_id} s={elegida} puedeEditar={puedeEditar}
              onGuardado={async (t) => { await cargar(); avisar(t); }} onCerrar={() => setSel(null)} />
          ) : (
            <div className="rps-pista">Elige una sección en el mapa o en la lista para {puedeEditar ? "redactar" : "leer"} su relato.</div>
          )}

          <div className="rps-filtros">
            <div className="rps-chips">
              {["todos", ...TIPOS].map((t) => (
                <button key={t} className={"rps-chip" + (filtroTipo === t ? " on" : "")} onClick={() => setFiltroTipo(t)}>
                  {t !== "todos" && <i style={{ background: COLOR_VOTANTE[t] }} />}
                  {t === "todos" ? "Todos" : ETIQUETA_VOTANTE[t]}
                  {t !== "todos" && <span className="rps-chip-n">{r.por_tipo?.[t]?.con_relato ?? 0}/{r.por_tipo?.[t]?.total ?? 0}</span>}
                </button>
              ))}
            </div>
            <div className="rps-fila-filtros">
              <select value={filtroRelato} onChange={(e) => setFiltroRelato(e.target.value)}>
                <option value="todas">Con y sin relato</option>
                <option value="sin">Sin relato</option>
                <option value="con">Con relato</option>
              </select>
              <input value={buscar} onChange={(e) => setBuscar(e.target.value.replace(/\D/g, ""))} placeholder="Buscar sección" inputMode="numeric" />
            </div>
          </div>

          <div className="rps-lista">
            <div className="rps-lista-n">{visibles.length} sección(es)</div>
            {visibles.map((s) => (
              <button key={s.seccion_id} className={"rps-item" + (s.seccion_id === sel ? " on" : "")} onClick={() => setSel(s.seccion_id)}>
                <i style={{ background: COLOR_VOTANTE[s.tipo_votante] || COLOR_VOTANTE._sin }} />
                <span className="rps-item-num">{s.seccion}</span>
                <span className="rps-item-txt">
                  {s.tiene_relato ? s.relato : <em>Sin relato</em>}
                </span>
                {s.es_semilla && <span className="rps-ej">Ej.</span>}
              </button>
            ))}
          </div>

          {puedeEditar && <Bloque resumen={r} onAplicado={async (t) => { await cargar(); avisar(t); }} />}
        </aside>
      </div>
    </div>
  );
}

function EditorSeccion({ s, puedeEditar, onGuardado, onCerrar }) {
  const [texto, setTexto] = useState(s.relato || "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const cambio = texto.trim() !== (s.relato || "").trim();

  async function guardar(valor) {
    setGuardando(true); setError(null);
    try {
      await pedir(`/relato/${s.seccion_id}`, "PUT", { relato: valor });
      await onGuardado(valor.trim() ? `Relato de la sección ${s.seccion} guardado` : `Relato de la sección ${s.seccion} quitado`);
    } catch (e) { setError(e.message); } finally { setGuardando(false); }
  }

  return (
    <div className="rps-editor">
      <div className="rps-editor-cab">
        <span className="rps-editor-num">Sección {s.seccion}</span>
        <span className={"rps-tipo " + (s.tipo_votante || "sin")}>{ETIQUETA_VOTANTE[s.tipo_votante] || "Sin datos"}</span>
        {s.es_semilla && <span className="rps-ej">Ejemplo</span>}
        <button className="rps-x" onClick={onCerrar} aria-label="Cerrar">×</button>
      </div>
      {puedeEditar ? (
        <>
          <textarea value={texto} onChange={(e) => setTexto(e.target.value.slice(0, MAX))} rows={7}
            placeholder="Qué se le dice a esta sección: el mensaje, el tono y los temas que la mueven." />
          <div className="rps-editor-pie">
            <span className="rps-cont">{texto.length}/{MAX}</span>
            {s.tiene_relato && <button className="rps-link" disabled={guardando} onClick={() => guardar("")}>Quitar</button>}
            <button className="rps-btn" disabled={guardando || !cambio || !texto.trim()} onClick={() => guardar(texto)}>
              {guardando ? "Guardando…" : "Guardar"}
            </button>
          </div>
          {s.es_semilla && <p className="rps-ayuda">Es texto de ejemplo; al guardarlo deja de serlo.</p>}
        </>
      ) : (
        <p className="rps-leer">{s.relato || "Esta sección todavía no tiene relato."}</p>
      )}
      {error && <div className="rps-error">{error}</div>}
    </div>
  );
}

function Bloque({ resumen, onAplicado }) {
  const [abierto, setAbierto] = useState(false);
  const [tipo, setTipo] = useState("blando");
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const t = resumen.por_tipo?.[tipo] || { total: 0, con_relato: 0 };
  const sinRelato = t.total - t.con_relato;

  async function aplicar() {
    if (!window.confirm(`Se aplicará este texto a ${sinRelato} sección(es) ${ETIQUETA_VOTANTE[tipo].toLowerCase()}s sin relato. Las que ya tienen relato no se tocan. ¿Continuar?`)) return;
    setEnviando(true); setError(null);
    try {
      const d = await pedir("/relato/bloque", "POST", { tipo, relato: texto });
      setTexto(""); setAbierto(false);
      await onAplicado(`Relato aplicado a ${d.aplicadas} sección(es)`);
    } catch (e) { setError(e.message); } finally { setEnviando(false); }
  }

  if (!abierto) return <button className="rps-btn sec rps-bloque-abrir" onClick={() => setAbierto(true)}>Aplicar un texto a varias secciones…</button>;
  return (
    <div className="rps-bloque">
      <div className="rps-bloque-cab">
        <b>Aplicar a varias secciones</b>
        <button className="rps-x" onClick={() => setAbierto(false)} aria-label="Cerrar">×</button>
      </div>
      <label>Secciones
        <select value={tipo} onChange={(e) => setTipo(e.target.value)}>
          {TIPOS.map((k) => <option key={k} value={k}>{ETIQUETA_VOTANTE[k]} sin relato ({(resumen.por_tipo?.[k]?.total ?? 0) - (resumen.por_tipo?.[k]?.con_relato ?? 0)})</option>)}
        </select>
      </label>
      <textarea value={texto} onChange={(e) => setTexto(e.target.value.slice(0, MAX))} rows={4} placeholder="Texto base; después se afina sección por sección." />
      {error && <div className="rps-error">{error}</div>}
      <button className="rps-btn" disabled={enviando || !texto.trim() || sinRelato <= 0} onClick={aplicar}>
        {enviando ? "Aplicando…" : `Aplicar a ${sinRelato} sección(es)`}
      </button>
    </div>
  );
}
