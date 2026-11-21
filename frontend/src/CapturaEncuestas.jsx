// CapturaEncuestas.jsx — alta y carga de encuestas (fase 5 · bloque 5f-1).
// La usa el admin de la campaña. Cada encuesta se carga de una de dos formas:
//   · Microdatos: CSV con una fila por entrevista (el sistema calcula todo)
//   · Resultados: los porcentajes del reporte de la casa encuestadora
import { useCallback, useEffect, useRef, useState } from "react";
import { pedirApi, API_BASE } from "./apiCampana.js";
import { opcionesCampana } from "./campanaActiva.js";
import { Modal, Campo } from "./CapturaComun.jsx";
import { leerCSV, aObjetos, escribirCSV, descargar } from "./csv.js";
import "./CapturaEncuestas.css";

const TIPO = { corte: "Corte", seguimiento: "Seguimiento diario" };
const CAPTURA = { microdatos: "Microdatos (CSV)", resultados: "Resultados del reporte" };
const TIPO_CAND = { propio: "Candidato propio", rival: "Rival", encuesta: "Opción de encuesta" };
const fecha = (f) => (f ? new Date(`${String(f).slice(0, 10)}T12:00:00`).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" }) : "—");
const nf = (n) => Number(n || 0).toLocaleString("es-MX");
const ALIAS = {
  fecha: ["fecha", "fecha_entrevista", "fecha entrevista"],
  seccion: ["seccion", "seccion_electoral", "secc"],
  voto: ["voto", "intencion", "intencion_voto", "intencion de voto", "candidato"],
  aprueba: ["aprueba", "aprobacion"],
  problema: ["problema", "problema_principal", "problema principal"],
  peso: ["peso", "factor", "ponderador", "factor_expansion"],
};

export default function CapturaEncuestas({ onVolver }) {
  const [d, setD] = useState(null);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [form, setForm] = useState(null);          // encuesta a editar o {} para nueva
  const [datosDe, setDatosDe] = useState(null);    // encuesta cuyos datos se cargan
  const [verProblemas, setVerProblemas] = useState(false);

  const cargar = useCallback(async () => {
    try { setD(await pedirApi("/encuestas/captura")); setError(null); } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);
  const avisar = (t) => { setAviso(t); setTimeout(() => setAviso(null), 3200); };

  if (!d) return <div className="ce">{error ? <div className="cc-error">{error}</div> : <div className="ce-tenue">Cargando encuestas…</div>}</div>;
  const puede = d.puede_editar;
  const enDatos = datosDe ? d.encuestas.find((e) => e.id === datosDe) : null;

  async function borrar(e) {
    const datos = e.captura === "microdatos" ? `${nf(e.n_respuestas)} entrevistas` : "sus resultados";
    if (!window.confirm(`¿Borrar la encuesta de ${e.casa} (${fecha(e.fecha_fin)}) con ${datos}?`)) return;
    try { await pedirApi(`/encuestas/encuesta/${e.id}`, "DELETE"); await cargar(); avisar("Encuesta borrada"); } catch (err) { setError(err.message); }
  }

  return (
    <div className="ce">
      {aviso && <div className="ce-toast">{aviso}</div>}
      <div className="ce-cab">
        <div>
          <button className="cc-link" onClick={onVolver}>← Volver al panel</button>
          <h3>Capturar encuestas</h3>
          <p className="ce-tenue">Cada encuesta se carga con sus microdatos (una fila por entrevista) o con los porcentajes del reporte.</p>
        </div>
        {puede && (
          <div className="ce-acciones">
            <button className="cc-btn sec" onClick={() => setVerProblemas(true)}>Lista de problemas</button>
            <button className="cc-btn" onClick={() => setForm({})}>+ Encuesta</button>
          </div>
        )}
      </div>
      {error && <div className="cc-error">{error}</div>}
      <div className="ce-tabla-wrap">
        <table className="ce-tabla">
          <thead><tr><th>Casa encuestadora</th><th>Tipo</th><th>Levantamiento</th><th className="n">Muestra</th><th>Captura</th><th>Datos cargados</th><th /></tr></thead>
          <tbody>
            {d.encuestas.length === 0 && <tr><td colSpan={7} className="ce-tenue">Todavía no hay encuestas. {puede && "Empieza con «+ Encuesta»."}</td></tr>}
            {d.encuestas.map((e) => {
              const res = e.resultados || [];
              const cargados = e.captura === "microdatos"
                ? (e.n_respuestas ? `${nf(e.n_respuestas)} entrevistas` : null)
                : (res.length ? `${res.filter((x) => x.pregunta === "voto").length} candidatos${res.some((x) => x.pregunta === "aprobacion") ? " · aprobación" : ""}${res.some((x) => x.pregunta === "problema") ? ` · ${res.filter((x) => x.pregunta === "problema").length} problemas` : ""}` : null);
              return (
                <tr key={e.id}>
                  <td><b>{e.casa}</b>{e.es_prueba && <span className="ce-prueba">Prueba</span>}</td>
                  <td>{TIPO[e.tipo]}</td>
                  <td>{fecha(e.fecha_inicio)} – {fecha(e.fecha_fin)}</td>
                  <td className="n">{e.muestra_n ? nf(e.muestra_n) : "—"}{e.margen_error ? ` · ±${e.margen_error}%` : ""}</td>
                  <td>{CAPTURA[e.captura]}</td>
                  <td>{cargados || <span className="ce-falta">Sin datos</span>}</td>
                  <td className="der">
                    <button className="cc-link" onClick={() => setDatosDe(e.id)}>{puede ? (cargados ? "Cambiar datos" : "Cargar datos") : "Ver datos"}</button>
                    {puede && <button className="cc-link" onClick={() => setForm(e)}>Editar</button>}
                    {puede && <button className="cc-link rojo" onClick={() => borrar(e)}>Borrar</button>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {form && <FormEncuesta encuesta={form.id ? form : null} onCerrar={() => setForm(null)}
        onGuardado={async (nuevaId, nueva) => { setForm(null); await cargar(); avisar(nueva ? "Encuesta creada; ahora carga sus datos" : "Encuesta actualizada"); if (nueva) setDatosDe(nuevaId); }} />}
      {enDatos && enDatos.captura === "resultados" && (
        <FormResultados encuesta={enDatos} candidatos={d.candidatos} problemas={d.problemas} puede={puede}
          onCerrar={() => setDatosDe(null)} onGuardado={async () => { setDatosDe(null); await cargar(); avisar("Resultados guardados"); }} />
      )}
      {enDatos && enDatos.captura === "microdatos" && (
        <CargaMicrodatos encuesta={enDatos} candidatos={d.candidatos} problemas={d.problemas} puede={puede} max={d.max_filas}
          onCerrar={() => setDatosDe(null)} onGuardado={async (n) => { setDatosDe(null); await cargar(); avisar(`${nf(n)} entrevistas cargadas`); }} />
      )}
      {verProblemas && <ListaProblemas problemas={d.problemas} onCambio={cargar} onCerrar={() => setVerProblemas(false)} />}
    </div>
  );
}

function FormEncuesta({ encuesta, onCerrar, onGuardado }) {
  const [f, setF] = useState(() => ({
    casa: encuesta?.casa || "", tipo: encuesta?.tipo || "corte", captura: encuesta?.captura || "resultados",
    fecha_inicio: encuesta?.fecha_inicio ? String(encuesta.fecha_inicio).slice(0, 10) : "",
    fecha_fin: encuesta?.fecha_fin ? String(encuesta.fecha_fin).slice(0, 10) : "",
    muestra_n: encuesta?.muestra_n ?? "", margen_error: encuesta?.margen_error ?? "", nivel_confianza: encuesta?.nivel_confianza ?? "",
    metodologia: encuesta?.metodologia || "", fuente: encuesta?.fuente || "", notas: encuesta?.notas || "",
  }));
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });
  const conDatos = encuesta && (encuesta.n_respuestas > 0 || (encuesta.resultados || []).length > 0);
  async function guardar(e) {
    e.preventDefault(); setGuardando(true); setError(null);
    try { const r = await pedirApi("/encuestas/encuesta", "POST", { ...f, id: encuesta?.id }); await onGuardado(r.id, !encuesta); }
    catch (err) { setError(err.message); } finally { setGuardando(false); }
  }
  return (
    <Modal titulo={encuesta ? "Editar encuesta" : "Nueva encuesta"} onCerrar={onCerrar} ancho={600}>
      <form className="cc-form" onSubmit={guardar}>
        <div className="cc-fila">
          <Campo etiqueta="Casa encuestadora" ancho={2}><input className="cc-input" value={f.casa} maxLength={120} onChange={set("casa")} required autoFocus /></Campo>
          <Campo etiqueta="Tipo" ancho={1}>
            <select className="cc-input" value={f.tipo} onChange={(e) => setF({ ...f, tipo: e.target.value, captura: e.target.value === "seguimiento" ? "microdatos" : f.captura })}>
              {Object.entries(TIPO).map(([k, n]) => <option key={k} value={k}>{n}</option>)}
            </select>
          </Campo>
        </div>
        <div className="ce-modos">
          {Object.entries(CAPTURA).map(([k, n]) => (
            <label key={k} className={"ce-modo" + (f.captura === k ? " on" : "") + ((f.tipo === "seguimiento" && k === "resultados") || conDatos ? " off" : "")}>
              <input type="radio" name="captura" checked={f.captura === k} disabled={(f.tipo === "seguimiento" && k === "resultados") || conDatos}
                onChange={() => setF({ ...f, captura: k })} />
              <span><b>{n}</b><small>{k === "microdatos" ? "Un CSV con una fila por entrevista; el sistema calcula los porcentajes." : "Capturas los porcentajes que trae el reporte (voto, aprobación, problemas)."}</small></span>
            </label>
          ))}
        </div>
        {f.tipo === "seguimiento" && <p className="cc-ayuda">El seguimiento diario se carga con microdatos: de ahí sale la tendencia día a día.</p>}
        {conDatos && <p className="cc-ayuda">Ya tiene datos cargados: para cambiar la forma de captura, bórrala y créala de nuevo.</p>}
        <div className="cc-fila">
          <Campo etiqueta="Inicio del levantamiento" ancho={1}><input className="cc-input" type="date" value={f.fecha_inicio} onChange={set("fecha_inicio")} required /></Campo>
          <Campo etiqueta="Cierre" ancho={1}><input className="cc-input" type="date" value={f.fecha_fin} onChange={set("fecha_fin")} required /></Campo>
        </div>
        <div className="cc-fila">
          <Campo etiqueta="Muestra (entrevistas)" ancho={1}><input className="cc-input" type="number" min="1" step="1" value={f.muestra_n} onChange={set("muestra_n")} /></Campo>
          <Campo etiqueta="Margen de error (±%)" ancho={1}><input className="cc-input" type="number" min="0" max="50" step="0.01" value={f.margen_error} onChange={set("margen_error")} /></Campo>
          <Campo etiqueta="Nivel de confianza (%)" ancho={1}><input className="cc-input" type="number" min="50" max="100" step="0.1" value={f.nivel_confianza} onChange={set("nivel_confianza")} placeholder="95" /></Campo>
        </div>
        <div className="cc-fila">
          <Campo etiqueta="Metodología" ancho={2}><input className="cc-input" value={f.metodologia} maxLength={300} onChange={set("metodologia")} placeholder="Ej. vivienda, cara a cara" /></Campo>
          <Campo etiqueta="Quién la contrató o publicó" ancho={1}><input className="cc-input" value={f.fuente} maxLength={120} onChange={set("fuente")} /></Campo>
        </div>
        <Campo etiqueta="Notas"><textarea className="cc-input" rows={2} value={f.notas} maxLength={1000} onChange={set("notas")} /></Campo>
        {error && <div className="cc-error">{error}</div>}
        <div className="cc-pie">
          <button type="button" className="cc-btn sec" onClick={onCerrar}>Cancelar</button>
          <button className="cc-btn" disabled={guardando}>{guardando ? "Guardando…" : encuesta ? "Guardar cambios" : "Crear y cargar datos"}</button>
        </div>
      </form>
    </Modal>
  );
}

function FormResultados({ encuesta, candidatos, problemas, puede, onCerrar, onGuardado }) {
  const prev = encuesta.resultados || [];
  const valor = (pregunta, campo, idx) => { const x = prev.find((r) => r.pregunta === pregunta && r[campo] === idx); return x ? String(Number(x.pct)) : ""; };
  const cands = candidatos.filter((c) => c.activo || prev.some((r) => r.candidato_id === c.id));
  const probs = problemas.filter((p) => p.activo || prev.some((r) => r.problema_id === p.id));
  const [voto, setVoto] = useState(() => Object.fromEntries(cands.map((c) => [c.id, valor("voto", "candidato_id", c.id)])));
  const [aprob, setAprob] = useState(() => { const x = prev.find((r) => r.pregunta === "aprobacion"); return x ? String(Number(x.pct)) : ""; });
  const [prob, setProb] = useState(() => Object.fromEntries(probs.map((p) => [p.id, valor("problema", "problema_id", p.id)])));
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const suma = Object.values(voto).reduce((s, v) => s + (Number(v) || 0), 0);
  async function guardar(e) {
    e.preventDefault(); setGuardando(true); setError(null);
    try {
      await pedirApi(`/encuestas/encuesta/${encuesta.id}/resultados`, "POST", {
        voto: Object.entries(voto).filter(([, v]) => v !== "").map(([c, v]) => ({ candidato_id: Number(c), pct: Number(v) })),
        aprobacion: aprob === "" ? null : Number(aprob),
        problemas: Object.entries(prob).filter(([, v]) => v !== "").map(([p, v]) => ({ problema_id: Number(p), pct: Number(v) })),
      });
      await onGuardado();
    } catch (err) { setError(err.message); } finally { setGuardando(false); }
  }
  const pct = (v, set, etiqueta) => (
    <input className="cc-input ce-pct" type="number" min="0" max="100" step="0.01" value={v} disabled={!puede} aria-label={etiqueta}
      onChange={(e) => set(e.target.value)} />
  );
  return (
    <Modal titulo={`Resultados · ${encuesta.casa} (${fecha(encuesta.fecha_fin)})`} onCerrar={onCerrar} ancho={620}>
      <form className="cc-form" onSubmit={guardar}>
        <div className="ce-bloque">
          <div className="ce-bloque-cab"><b>Intención de voto (%)</b><span className={"ce-suma" + (suma > 100.5 ? " mal" : "")}>Suma: {suma.toFixed(1)}%</span></div>
          {cands.length === 0 && <p className="cc-ayuda">La campaña no tiene candidatos. Los agrega el admin en el módulo Configuración de campaña.</p>}
          {cands.map((c) => (
            <div className="ce-fila-pct" key={c.id}>
              <i style={{ background: c.color || "#9a948c" }} /><span>{c.nombre}{c.partido && <small> · {c.partido}</small>}</span>
              <small className="ce-tipo">{TIPO_CAND[c.tipo]}</small>
              {pct(voto[c.id] ?? "", (v) => setVoto({ ...voto, [c.id]: v }), `Voto por ${c.nombre}`)}
            </div>
          ))}
          <p className="cc-ayuda">Deja vacío lo que el reporte no trae. «No sabe / ninguno» se agrega como opción de encuesta en Configuración de campaña.</p>
        </div>
        <div className="ce-bloque">
          <div className="ce-fila-pct"><span><b>Aprobación (%)</b> <small>de quienes opinan</small></span>{pct(aprob, setAprob, "Aprobación")}</div>
        </div>
        <div className="ce-bloque">
          <div className="ce-bloque-cab"><b>Principales problemas (%)</b></div>
          {probs.map((p) => (
            <div className="ce-fila-pct" key={p.id}>
              <i style={{ background: p.color || "#9a948c" }} /><span>{p.nombre}</span>
              {pct(prob[p.id] ?? "", (v) => setProb({ ...prob, [p.id]: v }), `Problema ${p.nombre}`)}
            </div>
          ))}
          {probs.length === 0 && <p className="cc-ayuda">No hay problemas en la lista; agrégalos en «Lista de problemas».</p>}
        </div>
        {error && <div className="cc-error">{error}</div>}
        {puede && (
          <div className="cc-pie">
            <button type="button" className="cc-btn sec" onClick={onCerrar}>Cancelar</button>
            <button className="cc-btn" disabled={guardando || suma > 100.5}>{guardando ? "Guardando…" : "Guardar resultados"}</button>
          </div>
        )}
      </form>
    </Modal>
  );
}

function CargaMicrodatos({ encuesta, candidatos, problemas, puede, max, onCerrar, onGuardado }) {
  const input = useRef(null);
  const [archivo, setArchivo] = useState(null);       // { nombre, filas, faltan }
  const [errores, setErrores] = useState(null);
  const [error, setError] = useState(null);
  const [enviando, setEnviando] = useState(false);

  function plantilla() {
    const c = candidatos.filter((x) => x.activo);
    const p = problemas.filter((x) => x.activo);
    const ej = (i) => [encuesta.fecha_fin ? String(encuesta.fecha_fin).slice(0, 10) : "", "", c[i % (c.length || 1)]?.nombre || "", i % 2 ? "no" : "sí", p[i % (p.length || 1)]?.nombre || "", "1"];
    descargar(`plantilla_encuesta_${encuesta.id}.csv`, escribirCSV([["fecha", "seccion", "voto", "aprueba", "problema", "peso"], ej(0), ej(1)]));
  }
  async function leer(e) {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    setErrores(null); setError(null);
    try {
      const t = await f.text();
      const { filas, encabezado } = aObjetos(leerCSV(t), ALIAS);
      const tiene = (c) => filas.length && c in filas[0];
      const faltan = [];
      if (!["voto", "aprueba", "problema"].some(tiene)) faltan.push("voto, aprueba o problema");
      if (encuesta.tipo === "seguimiento" && !tiene("fecha")) faltan.push("fecha");
      setArchivo({ nombre: f.name, filas, faltan, encabezado, columnas: Object.keys(filas[0] || {}) });
    } catch (err) { setError(`No se pudo leer el archivo: ${err.message}`); }
  }
  // Se usa fetch directo (y no pedirApi) para recibir también la lista de errores por línea.
  async function enviarConDetalle() {
    setEnviando(true); setError(null); setErrores(null);
    try {
      const r = await fetch(`${API_BASE}/encuestas/encuesta/${encuesta.id}/microdatos`, opcionesCampana({
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ filas: archivo.filas }) }));
      const d = await r.json().catch(() => ({}));
      if (!r.ok || d.ok === false) { setError(d.error || `Error ${r.status}`); setErrores(d.errores || null); return; }
      await onGuardado(d.entrevistas);
    } catch (err) { setError(err.message); } finally { setEnviando(false); }
  }

  return (
    <Modal titulo={`Microdatos · ${encuesta.casa} (${fecha(encuesta.fecha_fin)})`} onCerrar={onCerrar} ancho={640}>
      <div className="cc-form">
        <p className="ce-estado">{encuesta.n_respuestas ? <>Tiene <b>{nf(encuesta.n_respuestas)}</b> entrevistas cargadas. Al cargar otro archivo se reemplazan.</> : "Todavía no tiene entrevistas cargadas."}</p>
        {puede && (
          <>
            <div className="ce-instr">
              <b>El archivo:</b> CSV (desde Excel: «Guardar como → CSV UTF-8»), una fila por entrevista, con estas columnas:
              <ul>
                <li><code>fecha</code> de la entrevista (AAAA-MM-DD o DD/MM/AAAA){encuesta.tipo === "seguimiento" ? " — obligatoria" : " — opcional"}</li>
                <li><code>seccion</code> electoral — opcional</li>
                <li><code>voto</code>: el nombre del candidato u opción tal como está en Configuración de campaña</li>
                <li><code>aprueba</code>: sí / no (vacío si no contestó)</li>
                <li><code>problema</code>: el nombre del problema de la lista</li>
                <li><code>peso</code> o factor de expansión — opcional, 1 si no viene</li>
              </ul>
              <button className="cc-link" onClick={plantilla}>Descargar plantilla con los nombres de esta campaña</button>
            </div>
            <div className="cc-fila">
              <button className="cc-btn sec" onClick={() => input.current?.click()}>{archivo ? "Elegir otro archivo" : "Elegir archivo CSV"}</button>
              <input ref={input} type="file" accept=".csv,text/csv" hidden onChange={leer} />
              {archivo && <span className="ce-tenue">{archivo.nombre}</span>}
            </div>
            {archivo && (
              <div className="ce-vista">
                <div><b>{nf(archivo.filas.length)}</b> filas · columnas reconocidas: {archivo.columnas.length ? archivo.columnas.join(", ") : "ninguna"}</div>
                {archivo.faltan.length > 0 && <div className="cc-error">Falta la columna: {archivo.faltan.join(" · ")}. Encabezado leído: {archivo.encabezado.join(", ")}</div>}
                {archivo.filas.length > max && <div className="cc-error">Son más de {nf(max)} filas.</div>}
                {archivo.filas.length > 0 && (
                  <table className="ce-tabla mini">
                    <thead><tr>{archivo.columnas.map((c) => <th key={c}>{c}</th>)}</tr></thead>
                    <tbody>{archivo.filas.slice(0, 4).map((f, i) => <tr key={i}>{archivo.columnas.map((c) => <td key={c}>{f[c]}</td>)}</tr>)}</tbody>
                  </table>
                )}
              </div>
            )}
          </>
        )}
        {error && <div className="cc-error">{error}</div>}
        {errores && (
          <ul className="ce-errores">
            {errores.map((e, i) => <li key={i}><b>Línea {e.linea}:</b> {e.error}</li>)}
          </ul>
        )}
        <div className="cc-pie">
          <button type="button" className="cc-btn sec" onClick={onCerrar}>Cerrar</button>
          {puede && <button className="cc-btn" disabled={!archivo || enviando || archivo.faltan.length > 0 || !archivo.filas.length || archivo.filas.length > max}
            onClick={enviarConDetalle}>{enviando ? "Cargando…" : `Cargar ${archivo ? nf(archivo.filas.length) : ""} entrevistas`}</button>}
        </div>
      </div>
    </Modal>
  );
}

function ListaProblemas({ problemas, onCambio, onCerrar }) {
  const [nuevo, setNuevo] = useState("");
  const [color, setColor] = useState("#b1252b");
  const [error, setError] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  async function hacer(fn) {
    setOcupado(true); setError(null);
    try { await fn(); await onCambio(); } catch (e) { setError(e.message); } finally { setOcupado(false); }
  }
  return (
    <Modal titulo="Problemas que se preguntan en las encuestas" onCerrar={onCerrar} ancho={520}>
      <p className="cc-ayuda">Renombrar o cambiar el color no altera lo ya cargado. Desactivar quita el problema de las capturas nuevas.</p>
      <ul className="cc-cat-lista">
        {problemas.map((p) => (
          <li key={p.id} className={p.activo ? "" : "inactivo"}>
            <input type="color" value={p.color || "#888888"} disabled={ocupado} aria-label={`Color de ${p.nombre}`}
              onChange={(e) => hacer(() => pedirApi(`/encuestas/problemas/${p.id}`, "PUT", { color: e.target.value }))} />
            <NombreProblema valor={p.nombre} onGuardar={(n) => hacer(() => pedirApi(`/encuestas/problemas/${p.id}`, "PUT", { nombre: n }))} />
            <button className="cc-link" disabled={ocupado} onClick={() => hacer(() => pedirApi(`/encuestas/problemas/${p.id}`, "PUT", { activo: !p.activo }))}>{p.activo ? "Desactivar" : "Activar"}</button>
          </li>
        ))}
      </ul>
      <form className="cc-fila" onSubmit={(e) => { e.preventDefault(); if (nuevo.trim()) hacer(async () => { await pedirApi("/encuestas/problemas", "POST", { nombre: nuevo, color }); setNuevo(""); }); }}>
        <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Color del problema nuevo" />
        <input className="cc-input cc-nombre" value={nuevo} maxLength={80} onChange={(e) => setNuevo(e.target.value)} placeholder="Nuevo problema (ej. Alumbrado público)" />
        <button className="cc-btn" disabled={ocupado || !nuevo.trim()}>Agregar</button>
      </form>
      {error && <div className="cc-error">{error}</div>}
    </Modal>
  );
}

function NombreProblema({ valor, onGuardar }) {
  const [t, setT] = useState(valor);
  useEffect(() => setT(valor), [valor]);
  return (
    <input className="cc-input cc-nombre" value={t} maxLength={80} aria-label="Nombre del problema"
      onChange={(e) => setT(e.target.value)}
      onBlur={() => { if (t.trim() && t.trim() !== valor) onGuardar(t.trim()); else setT(valor); }}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
  );
}
