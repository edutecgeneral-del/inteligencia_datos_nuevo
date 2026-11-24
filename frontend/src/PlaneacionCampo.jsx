// PlaneacionCampo.jsx — pestaña «Inteligencia de campo» de Planeación (fase 8 · bloque 8c).
//
// CUESTIONARIO de la campaña: las preguntas que el capturista hace en el diálogo (cuando el
// diálogo es efectivo). Uno por campaña. Arranca con las preguntas BASE (¿conoce al candidato?,
// opinión), que se pueden adaptar: texto, respuestas, colores y la EQUIVALENCIA de cada respuesta
// con la respuesta base (así el mapa y las métricas de siempre siguen funcionando). Se agregan
// preguntas propias, con condiciones («mostrar solo si…»).
//
// Se edita en BORRADOR y se PUBLICA como versión nueva: la app de campo descarga la publicada.
// Lo que ya se publicó no se borra, se ARCHIVA (deja de salir en la app y sigue en los resultados).
// Lo configuran el superusuario, el administrador y los coordinadores; el resto solo lo consulta.
import { useCallback, useEffect, useMemo, useState } from "react";
import { pedirApi } from "./apiCampana.js";
import "./PlaneacionCampo.css";

const RUTA = "/territorio/campo/cuestionario";
const CON_OPCIONES = new Set(["si_no", "opcion_unica", "opcion_multiple"]);
const PALETA = ["#2e9e5b", "#7cc08f", "#e0a52a", "#f0c96a", "#d1434a", "#e8868b", "#1f5d8a", "#6b4fa0", "#3a8f8f", "#8a94a0"];
const FIJAS = [
  "Ubicación (GPS)", "¿Abrieron la puerta?", "Motivo (si no abrió)", "Resultado del diálogo",
  "Tiempo de diálogo y si fue el ideal", "Datos de la persona", "Fotos", "Vocero", "Líder de brigada y coordinador",
];

const nuevaClave = (prefijo, usadas) => {
  for (;;) {
    const c = `${prefijo}_${Math.random().toString(36).slice(2, 7)}`;
    if (!usadas.has(c)) return c;
  }
};
const clon = (x) => JSON.parse(JSON.stringify(x));
const conCandidato = (texto, nombre) => (texto || "").replaceAll("{candidato}", nombre || "el candidato");

export default function PlaneacionCampo({ avisar }) {
  const [datos, setDatos] = useState(null);
  const [def, setDef] = useState(null);     // borrador en edición (local)
  const [sucio, setSucio] = useState(false); // cambios locales sin guardar
  const [sel, setSel] = useState(0);
  const [error, setError] = useState(null);
  const [err, setErr] = useState(null);
  const [ocupado, setOcupado] = useState(false);

  const recibir = useCallback((d) => { setDatos(d); setDef(clon(d.borrador)); setSucio(false); setErr(null); }, []);
  const cargar = useCallback(async () => {
    try { recibir(await pedirApi(RUTA)); setError(null); } catch (e) { setError(e.message); }
  }, [recibir]);
  useEffect(() => { cargar(); }, [cargar]);

  // Claves publicadas (no se pueden borrar, solo archivar).
  const publicadas = useMemo(() => {
    const p = new Set(), o = new Set();
    for (const q of datos?.publicado?.definicion?.preguntas || []) {
      if (datos.publicado.version > 0) p.add(q.clave);
      for (const x of q.opciones || []) if (datos.publicado.version > 0) o.add(`${q.clave}:${x.clave}`);
    }
    return { p, o };
  }, [datos]);

  if (error) return <section className="pl-card"><div className="pl-error">No se pudo cargar el cuestionario: {error}</div></section>;
  if (!datos || !def) return <section className="pl-card"><div className="pl-tn">Cargando el cuestionario…</div></section>;

  const puede = datos.puede_editar;
  const preguntas = def.preguntas;
  const actual = preguntas[sel] || null;
  const baseDe = Object.fromEntries(datos.base.map((b) => [b.clave, b]));
  const candidato = datos.candidato_propio;

  const cambiar = (fn) => { setDef((d) => { const n = clon(d); fn(n); return n; }); setSucio(true); };
  const cambiarPregunta = (fn) => cambiar((d) => fn(d.preguntas[sel]));
  const mover = (i, delta) => {
    const j = i + delta; if (j < 0 || j >= preguntas.length) return;
    cambiar((d) => { const [x] = d.preguntas.splice(i, 1); d.preguntas.splice(j, 0, x); });
    setSel(j);
  };
  const agregar = () => {
    const usadas = new Set(preguntas.map((p) => p.clave));
    cambiar((d) => d.preguntas.push({
      clave: nuevaClave("p", usadas), tipo: "opcion_unica", texto: "Nueva pregunta", obligatoria: true, activa: true, archivada: false,
      opciones: [{ clave: "op_1", etiqueta: "Opción 1", color: PALETA[0] }, { clave: "op_2", etiqueta: "Opción 2", color: PALETA[4] }],
    }));
    setSel(preguntas.length);
  };
  const quitar = (i) => {
    const q = preguntas[i];
    if (publicadas.p.has(q.clave)) { cambiar((d) => { d.preguntas[i].archivada = true; }); return; }
    if (!window.confirm(`¿Quitar «${q.texto}»?`)) return;
    cambiar((d) => {
      d.preguntas.splice(i, 1);
      for (const p of d.preguntas) if (p.condicion?.pregunta === q.clave) p.condicion = null;
    });
    setSel(Math.max(0, i - 1));
  };

  const guardar = async () => {
    setOcupado(true); setErr(null);
    try { recibir(await pedirApi(RUTA, "PUT", { definicion: def })); avisar("Borrador guardado"); }
    catch (e) { setErr(e.message); } finally { setOcupado(false); }
  };
  const publicar = async () => {
    if (!window.confirm(`¿Publicar la versión ${datos.publicado.version + 1}? La app de campo la descargará la próxima vez que se abra o sincronice.`)) return;
    setOcupado(true); setErr(null);
    try {
      if (sucio) recibir(await pedirApi(RUTA, "PUT", { definicion: def }));
      const d = await pedirApi(`${RUTA}/publicar`, "POST", {});
      recibir(d); avisar(`Versión ${d.version} publicada`);
    } catch (e) { setErr(e.message); } finally { setOcupado(false); }
  };
  const descartar = async () => {
    if (!window.confirm("¿Descartar los cambios y volver a la versión publicada?")) return;
    setOcupado(true); setErr(null);
    try { recibir(await pedirApi(`${RUTA}/descartar`, "POST", {})); setSel(0); avisar("Cambios descartados"); }
    catch (e) { setErr(e.message); } finally { setOcupado(false); }
  };

  const pendiente = sucio || datos.hay_cambios;
  const fecha = (f) => (f ? new Date(f).toLocaleString("es-MX", { dateStyle: "medium", timeStyle: "short" }) : null);

  return (
    <section className="pl-card pc">
      <div className="pl-card-cab">
        <div>
          <h3>Cuestionario de Inteligencia de campo</h3>
          <div className="pl-tn">
            {datos.publicado.version > 0
              ? <>Publicada: versión {datos.publicado.version} · {fecha(datos.publicado.publicado_en)}</>
              : "Publicada: preguntas base (aún no se ha publicado una versión propia)"}
            {pendiente && <span className="pc-chip">Cambios sin publicar</span>}
            {!puede && <span className="pc-chip gris">Solo lectura</span>}
          </div>
        </div>
        {puede && (
          <div className="pc-acc">
            <button className="pl-btn sec" disabled={ocupado || !sucio} onClick={guardar}>Guardar borrador</button>
            <button className="pl-btn sec" disabled={ocupado || !datos.hay_cambios} onClick={descartar}>Descartar cambios</button>
            <button className="pl-btn" disabled={ocupado || !pendiente} onClick={publicar}>Publicar versión {datos.publicado.version + 1}</button>
          </div>
        )}
      </div>
      <p className="pl-tn pc-intro">
        Estas preguntas se hacen cuando el diálogo es <b>efectivo</b>. La app de campo descarga la versión publicada.
        Cada respuesta de las preguntas base se liga a una <b>respuesta base</b> para que el mapa y las métricas de siempre sigan funcionando.
        Lo que ya se publicó no se borra: se archiva.
        {!candidato && <> · <b>Ojo:</b> la campaña no tiene candidato propio en Configuración de campaña; {"{candidato}"} se mostrará como «el candidato».</>}
      </p>
      {err && <div className="pl-error">{err}</div>}

      <div className="pc-cuerpo">
        {/* Lista */}
        <div className="pc-lista">
          <div className="pc-lista-h">Bloque fijo de la visita</div>
          {FIJAS.map((f) => <div key={f} className="pc-fija">🔒 {f}</div>)}
          <div className="pc-lista-h">Preguntas del diálogo efectivo</div>
          {preguntas.map((q, i) => (
            <div key={q.clave} className={"pc-item" + (i === sel ? " on" : "") + (q.archivada || q.activa === false ? " apagada" : "")}
              onClick={() => setSel(i)}>
              <span className="pc-item-n">{i + 1}</span>
              <span className="pc-item-t">{conCandidato(q.texto, candidato)}</span>
              <span className="pc-item-b">
                {q.base && <span className="pc-tag base">Base</span>}
                {q.condicion && <span className="pc-tag">Condición</span>}
                {q.activa === false && <span className="pc-tag gris">Oculta</span>}
                {q.archivada && <span className="pc-tag gris">Archivada</span>}
              </span>
              {puede && (
                <span className="pc-item-acc" onClick={(e) => e.stopPropagation()}>
                  <button title="Subir" disabled={i === 0} onClick={() => mover(i, -1)}>↑</button>
                  <button title="Bajar" disabled={i === preguntas.length - 1} onClick={() => mover(i, 1)}>↓</button>
                </span>
              )}
            </div>
          ))}
          {puede && <button className="pc-agregar" onClick={agregar}>+ Agregar pregunta</button>}
        </div>

        {/* Editor */}
        <div className="pc-editor">
          {actual ? (
            <EditorPregunta q={actual} i={sel} preguntas={preguntas} base={actual.base ? baseDe[actual.base] : null}
              tipos={datos.tipos} puede={puede} publicada={publicadas.p.has(actual.clave)}
              opcionPublicada={(o) => publicadas.o.has(`${actual.clave}:${o}`)}
              catalogos={datos.catalogos} candidato={candidato} onCambio={cambiarPregunta} onQuitar={() => quitar(sel)} />
          ) : <div className="pl-tn">Elige una pregunta.</div>}
        </div>

        {/* Vista previa */}
        <div className="pc-previa">
          <div className="pc-previa-h">Vista previa en la app</div>
          <VistaPrevia preguntas={preguntas} candidato={candidato} catalogos={datos.catalogos} />
        </div>
      </div>

      {datos.versiones?.length > 0 && (
        <div className="pl-tn pc-versiones">
          Versiones publicadas: {datos.versiones.map((v) => `v${v.version} (${fecha(v.publicado_en)}${v.publicado_por ? ` · ${v.publicado_por}` : ""})`).join(" · ")}
        </div>
      )}
    </section>
  );
}

function EditorPregunta({ q, i, preguntas, base, tipos, puede, publicada, opcionPublicada, catalogos, candidato, onCambio, onQuitar }) {
  const dis = !puede;
  const anteriores = preguntas.slice(0, i).filter((p) => CON_OPCIONES.has(p.tipo) && !p.archivada);
  const madre = q.condicion ? preguntas.find((p) => p.clave === q.condicion.pregunta) : null;
  const usadas = new Set((q.opciones || []).map((o) => o.clave));

  const setTipo = (tipo) => onCambio((p) => {
    p.tipo = tipo;
    if (CON_OPCIONES.has(tipo) && !p.opciones?.length) {
      p.opciones = tipo === "si_no"
        ? [{ clave: "si", etiqueta: "Sí", color: PALETA[0] }, { clave: "no", etiqueta: "No", color: PALETA[9] }]
        : [{ clave: "op_1", etiqueta: "Opción 1", color: PALETA[0] }, { clave: "op_2", etiqueta: "Opción 2", color: PALETA[4] }];
    }
    if (!CON_OPCIONES.has(tipo)) delete p.opciones;
    if (tipo === "escala" && !p.escala) p.escala = { min: 1, max: 5, etiqueta_min: "", etiqueta_max: "" };
    if (tipo === "numero" && !p.numero) p.numero = { min: null, max: null };
  });

  return (
    <div className="pc-ed">
      <div className="pc-ed-cab">
        <b>Pregunta {i + 1}</b>
        {base ? <span className="pc-tag base">Pregunta base</span> : <span className="pc-tag">Propia de la campaña</span>}
        {puede && !base && !q.archivada && (
          <button className="pc-link peligro" onClick={onQuitar}>{publicada ? "Archivar" : "Quitar"}</button>
        )}
        {puede && !base && q.archivada && (
          <button className="pc-link" onClick={() => onCambio((p) => { p.archivada = false; })}>Reactivar</button>
        )}
      </div>

      <label className="pc-lbl">Texto de la pregunta</label>
      <textarea className="pc-in" rows={2} disabled={dis} value={q.texto} maxLength={200}
        onChange={(e) => onCambio((p) => { p.texto = e.target.value; })} />
      <div className="pl-tn">Escribe {"{candidato}"} para que aparezca el nombre del candidato propio.</div>

      <div className="pc-fila">
        <div>
          <label className="pc-lbl">Tipo</label>
          <select className="pc-in" disabled={dis || !!base || publicada} value={q.tipo} onChange={(e) => setTipo(e.target.value)}>
            {Object.entries(tipos).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
        </div>
        <label className="pc-check">
          <input type="checkbox" disabled={dis} checked={q.obligatoria !== false}
            onChange={(e) => onCambio((p) => { p.obligatoria = e.target.checked; })} /> Obligatoria
        </label>
        {base && (
          <label className="pc-check">
            <input type="checkbox" disabled={dis} checked={q.activa === false}
              onChange={(e) => onCambio((p) => { p.activa = !e.target.checked; })} /> Ocultar en la app
          </label>
        )}
      </div>
      {base && q.activa === false && <div className="pc-aviso">Oculta: su indicador base (mapa y métricas) dejará de llenarse en esta campaña.</div>}

      {CON_OPCIONES.has(q.tipo) && (
        <>
          <label className="pc-lbl">Respuestas</label>
          <table className="pc-ops">
            <thead><tr><th>Color</th><th>Respuesta</th>{base && <th>Equivale a (base)</th>}<th></th></tr></thead>
            <tbody>
              {q.opciones.map((o, j) => (
                <tr key={o.clave} className={o.archivada ? "apagada" : ""}>
                  <td>
                    <input type="color" disabled={dis} value={o.color} onChange={(e) => onCambio((p) => { p.opciones[j].color = e.target.value; })} />
                  </td>
                  <td>
                    <input className="pc-in" disabled={dis} value={o.etiqueta} maxLength={80}
                      onChange={(e) => onCambio((p) => { p.opciones[j].etiqueta = e.target.value; })} />
                  </td>
                  {base && (
                    <td>
                      <select className="pc-in" disabled={dis} value={o.base || ""} onChange={(e) => onCambio((p) => { p.opciones[j].base = e.target.value; })}>
                        <option value="">— Elige —</option>
                        {base.opciones.map((b) => <option key={b.clave} value={b.clave}>{b.etiqueta}</option>)}
                      </select>
                    </td>
                  )}
                  <td className="pc-ops-acc">
                    {puede && (<>
                      <button title="Subir" disabled={j === 0} onClick={() => onCambio((p) => { const [x] = p.opciones.splice(j, 1); p.opciones.splice(j - 1, 0, x); })}>↑</button>
                      {o.archivada
                        ? <button onClick={() => onCambio((p) => { p.opciones[j].archivada = false; })}>Reactivar</button>
                        : <button onClick={() => onCambio((p) => {
                            if (opcionPublicada(o.clave)) p.opciones[j].archivada = true; else p.opciones.splice(j, 1);
                          })}>{opcionPublicada(o.clave) ? "Archivar" : "Quitar"}</button>}
                    </>)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {puede && (
            <button className="pc-link" onClick={() => onCambio((p) => {
              const clave = nuevaClave("op", usadas);
              p.opciones.push({ clave, etiqueta: `Opción ${p.opciones.length + 1}`, color: PALETA[p.opciones.length % PALETA.length], ...(base ? { base: "" } : {}) });
            })}>+ Agregar respuesta</button>
          )}
          {base && <div className="pl-tn">Ejemplo: si cambias la opinión a 5 niveles, «Muy buena» y «Buena» equivalen a «Positiva».</div>}
        </>
      )}

      {q.tipo === "escala" && (
        <div className="pc-fila">
          {[["min", "Desde"], ["max", "Hasta"]].map(([k, t]) => (
            <div key={k}><label className="pc-lbl">{t}</label>
              <input className="pc-in corto" type="number" min={0} max={10} disabled={dis} value={q.escala?.[k] ?? ""}
                onChange={(e) => onCambio((p) => { p.escala[k] = e.target.value === "" ? "" : Number(e.target.value); })} /></div>
          ))}
          {[["etiqueta_min", "Texto del inicio"], ["etiqueta_max", "Texto del final"]].map(([k, t]) => (
            <div key={k}><label className="pc-lbl">{t}</label>
              <input className="pc-in" disabled={dis} value={q.escala?.[k] || ""} maxLength={40} placeholder={k === "etiqueta_min" ? "Muy mala" : "Muy buena"}
                onChange={(e) => onCambio((p) => { p.escala[k] = e.target.value; })} /></div>
          ))}
        </div>
      )}
      {q.tipo === "numero" && (
        <div className="pc-fila">
          {[["min", "Mínimo"], ["max", "Máximo"]].map(([k, t]) => (
            <div key={k}><label className="pc-lbl">{t} (opcional)</label>
              <input className="pc-in corto" type="number" disabled={dis} value={q.numero?.[k] ?? ""}
                onChange={(e) => onCambio((p) => { p.numero[k] = e.target.value === "" ? null : Number(e.target.value); })} /></div>
          ))}
        </div>
      )}
      {q.tipo === "candidato" && <div className="pl-tn">Opciones: los candidatos activos de Configuración de campaña ({catalogos.candidatos.length}).</div>}
      {q.tipo === "tema" && <div className="pl-tn">Opciones: los temas de debate activos de Configuración de campaña ({catalogos.temas.length}).</div>}

      <label className="pc-lbl">Mostrar</label>
      <div className="pc-fila">
        <select className="pc-in" disabled={dis || !anteriores.length} value={q.condicion?.pregunta || ""}
          onChange={(e) => onCambio((p) => { p.condicion = e.target.value ? { pregunta: e.target.value, opciones: [] } : null; })}>
          <option value="">Siempre</option>
          {anteriores.map((p) => <option key={p.clave} value={p.clave}>Solo si en «{conCandidato(p.texto, candidato).slice(0, 50)}» responden…</option>)}
        </select>
      </div>
      {madre && (
        <div className="pc-cond">
          {(madre.opciones || []).filter((o) => !o.archivada).map((o) => (
            <label key={o.clave} className="pc-check">
              <input type="checkbox" disabled={dis} checked={q.condicion.opciones.includes(o.clave)}
                onChange={(e) => onCambio((p) => {
                  const s = new Set(p.condicion.opciones); if (e.target.checked) s.add(o.clave); else s.delete(o.clave);
                  p.condicion.opciones = [...s];
                })} /> {o.etiqueta}
            </label>
          ))}
        </div>
      )}
    </div>
  );
}

// Lo que verá el capturista, con las condiciones aplicadas a las respuestas que se elijan aquí.
function VistaPrevia({ preguntas, candidato, catalogos }) {
  const [resp, setResp] = useState({});
  const visible = (q) => {
    if (q.archivada || q.activa === false) return false;
    if (!q.condicion) return true;
    const r = resp[q.condicion.pregunta];
    const elegidas = Array.isArray(r) ? r : r != null ? [r] : [];
    return elegidas.some((x) => q.condicion.opciones.includes(x));
  };
  const opcionesDe = (q) => (q.tipo === "candidato"
    ? catalogos.candidatos.map((c) => ({ clave: String(c.id), etiqueta: c.nombre, color: c.color || "#5b6b7a" }))
    : q.tipo === "tema" ? catalogos.temas.map((t) => ({ clave: String(t.id), etiqueta: t.nombre, color: t.color || "#5b6b7a" }))
      : (q.opciones || []).filter((o) => !o.archivada));
  return (
    <div className="pc-tel">
      {preguntas.filter(visible).map((q) => {
        const r = resp[q.clave];
        return (
          <div key={q.clave} className="pc-tel-q">
            <div className="pc-tel-l">{conCandidato(q.texto, candidato)}{q.obligatoria !== false && " *"}</div>
            {(CON_OPCIONES.has(q.tipo) || q.tipo === "candidato" || q.tipo === "tema") && (
              <div className="pc-tel-ops">
                {opcionesDe(q).map((o) => {
                  const multi = q.tipo === "opcion_multiple";
                  const on = multi ? (r || []).includes(o.clave) : r === o.clave;
                  return (
                    <button key={o.clave} className={"pc-tel-op" + (on ? " on" : "")}
                      style={on ? { background: o.color, borderColor: o.color, color: "#fff" } : { borderColor: o.color }}
                      onClick={() => setResp((p) => ({ ...p, [q.clave]: multi
                        ? (on ? (r || []).filter((x) => x !== o.clave) : [...(r || []), o.clave]) : o.clave }))}>
                      {o.etiqueta}
                    </button>
                  );
                })}
              </div>
            )}
            {q.tipo === "escala" && q.escala && (
              <div className="pc-tel-esc">
                <div className="pc-tel-ops">
                  {Array.from({ length: Number(q.escala.max) - Number(q.escala.min) + 1 }, (_, k) => Number(q.escala.min) + k).map((v) => (
                    <button key={v} className={"pc-tel-op num" + (r === v ? " on" : "")} onClick={() => setResp((p) => ({ ...p, [q.clave]: v }))}>{v}</button>
                  ))}
                </div>
                {(q.escala.etiqueta_min || q.escala.etiqueta_max) && (
                  <div className="pc-tel-esc-et"><span>{q.escala.etiqueta_min}</span><span>{q.escala.etiqueta_max}</span></div>
                )}
              </div>
            )}
            {q.tipo === "numero" && <input className="pc-in" inputMode="numeric" placeholder="0" />}
            {q.tipo === "texto" && <textarea className="pc-in" rows={2} placeholder="Escribe la respuesta" />}
          </div>
        );
      })}
      <div className="pl-tn">Toca las respuestas para ver las preguntas con condición.</div>
    </div>
  );
}
