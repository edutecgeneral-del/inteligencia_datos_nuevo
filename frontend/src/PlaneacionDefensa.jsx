// PlaneacionDefensa.jsx — pestaña «Defensa del voto» de Planeación (fase 6 · 7c).
// BOLETA DEL ACTA: los contendientes (candidaturas que compiten) y las opciones que trae el acta
// de casilla (partidos y combinaciones de coalición), cada una sumando a su contendiente. Con
// esto se capturan las actas el día de la jornada y se hace el conteo rápido.
// Solo el admin de la campaña la edita; se puede sugerir con la última elección del mismo cargo.
// Cuando ya hay actas capturadas, la boleta queda fija.
// SIMULACRO (7d): el admin lo inicia y lo termina. Mientras está activo, incidencias y actas se
// guardan como prueba y el tablero muestra solo el simulacro; al terminarlo, solo lo real.
// Lo del simulacro se borra en Administración → «Datos de prueba».
import { useCallback, useEffect, useState } from "react";
import { pedirApi } from "./apiCampana.js";

const RUTA = "/territorio/planeacion/boleta";
const COLORES = ["#8B1A3A", "#1F5D8A", "#2E9E5B", "#E0A52A", "#6B4FA0", "#D1434A", "#3A8F8F", "#B5730F", "#5B6B7A", "#A4265F"];
const aEditor = (lista) => (lista || []).map((c) => ({
  nombre: c.nombre, color: c.color || "#5B6B7A", es_propio: !!c.es_propio,
  opciones: (c.opciones || []).map((o) => (typeof o === "string" ? o : o.etiqueta)).join(", "),
}));

export default function PlaneacionDefensa({ avisar }) {
  const [datos, setDatos] = useState(null);
  const [error, setError] = useState(null);
  const [editor, setEditor] = useState(null);      // lista en edición (null = no se edita)
  const [ocupado, setOcupado] = useState(false);
  const [err, setErr] = useState(null);

  const cargar = useCallback(async () => {
    try { setDatos(await pedirApi(RUTA)); setError(null); } catch (e) { setError(e.message); }
  }, []);
  useEffect(() => { cargar(); }, [cargar]);

  if (error) return <section className="pl-card"><div className="pl-error">No se pudo cargar la boleta: {error}</div></section>;
  if (!datos) return <section className="pl-card"><div className="pl-tn">Cargando la boleta…</div></section>;

  const puede = datos.puede_editar && datos.actas === 0 && !datos.actas_simulacro;
  const actual = datos.contendientes || [];

  const sugerir = async () => {
    setOcupado(true); setErr(null);
    try {
      const s = await pedirApi(`${RUTA}/sugerida`);
      if (!s.contendientes?.length) { setErr("No hay una elección anterior de este cargo para sugerir la boleta."); return; }
      setEditor(aEditor(s.contendientes));
      avisar?.(`Boleta sugerida con la elección ${s.anio}. Revísala y guárdala.`);
    } catch (e) { setErr(e.message); } finally { setOcupado(false); }
  };
  const guardar = async () => {
    setOcupado(true); setErr(null);
    try {
      await pedirApi(RUTA, "PUT", { contendientes: editor.map((c) => ({
        nombre: c.nombre, color: c.color, es_propio: c.es_propio,
        opciones: c.opciones.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean),
      })) });
      setEditor(null); await cargar(); avisar?.("Boleta guardada");
    } catch (e) { setErr(e.message); } finally { setOcupado(false); }
  };
  const simulacro = async (activo) => {
    const txt = activo
      ? "¿Iniciar el simulacro? Todo lo que se capture en Defensa del voto será de práctica hasta que lo termines."
      : "¿Terminar el simulacro? El tablero volverá a mostrar solo lo real. Lo del simulacro se borra en «Datos de prueba».";
    if (!window.confirm(txt)) return;
    setOcupado(true); setErr(null);
    try { await pedirApi("/territorio/planeacion/simulacro", "PUT", { activo }); await cargar(); avisar?.(activo ? "Simulacro iniciado" : "Simulacro terminado"); }
    catch (e) { setErr(e.message); } finally { setOcupado(false); }
  };
  const cambia = (i, campo, valor) => setEditor((l) => l.map((c, j) => (j === i ? { ...c, [campo]: valor }
    : campo === "es_propio" && valor ? { ...c, es_propio: false } : c)));

  return (
    <>
    <section className={"pl-card pl-simulacro" + (datos.simulacro ? " activo" : "")}>
      <div className="pl-card-cab">
        <h3>Simulacro de jornada {datos.simulacro && <span className="pl-sim-chip">EN CURSO</span>}</h3>
        {datos.puede_editar && (
          <button className={"pl-btn" + (datos.simulacro ? " sec" : "")} disabled={ocupado} onClick={() => simulacro(!datos.simulacro)}>
            {datos.simulacro ? "Terminar simulacro" : "Iniciar simulacro"}
          </button>
        )}
      </div>
      <p className="pl-tn pl-explica">
        {datos.simulacro
          ? "Todo lo que se reporte en Defensa del voto (incidencias y actas) es de práctica, y el mapa muestra solo el simulacro. Los representantes ven el aviso en la app."
          : "Para ensayar la jornada: mientras dure el simulacro, incidencias y actas se guardan como prueba y no se mezclan con la jornada real."}
        {(datos.actas_simulacro > 0 || datos.incidencias_simulacro > 0) &&
          ` Del simulacro hay ${datos.actas_simulacro} actas y ${datos.incidencias_simulacro} incidencias; se borran en Administración → «Datos de prueba» (lo hace el superusuario).`}
      </p>
    </section>
    <section className="pl-card pl-boleta">
      <div className="pl-card-cab">
        <h3>Boleta del acta</h3>
        {!datos.puede_editar && <span className="pl-tn">La define el administrador de la campaña</span>}
      </div>
      <p className="pl-tn pl-explica">
        Las opciones que trae el acta de casilla y a qué candidatura suma cada una: cada partido y cada combinación
        de partidos de una coalición. Con esto los representantes capturan el acta el día de la jornada y se hace el
        conteo rápido.
      </p>
      {datos.actas > 0 && (
        <div className="pl-nota-ind">Ya hay {datos.actas} actas capturadas: la boleta ya no se puede cambiar.</div>
      )}
      {!datos.actas && datos.actas_simulacro > 0 && datos.puede_editar && (
        <div className="pl-nota-ind">Hay actas del simulacro: para cambiar la boleta, bórralas primero en «Datos de prueba».</div>
      )}

      {!editor && (
        <>
          {actual.length === 0
            ? <div className="pl-tn">Aún no hay boleta para esta campaña.</div>
            : (
              <div className="pl-bol-lista">
                {actual.map((c) => (
                  <div key={c.id} className="pl-bol-cont">
                    <span className="pl-bol-color" style={{ background: c.color || "#5B6B7A" }} />
                    <b>{c.nombre}</b>{c.es_propio && <span className="pl-bol-propio">nuestra candidatura</span>}
                    <div className="pl-bol-ops">{c.opciones.map((o) => <span key={o.id}>{o.etiqueta}</span>)}</div>
                  </div>
                ))}
              </div>
            )}
          {puede && (
            <div className="pl-bol-acciones">
              <button className="pl-btn sec" disabled={ocupado} onClick={sugerir}>Sugerir con la última elección</button>
              <button className="pl-btn" disabled={ocupado} onClick={() => setEditor(actual.length ? aEditor(actual)
                : [{ nombre: "", color: COLORES[0], es_propio: true, opciones: "" }])}>
                {actual.length ? "Editar boleta" : "Capturar a mano"}
              </button>
            </div>
          )}
        </>
      )}

      {editor && (
        <div className="pl-bol-editor">
          {editor.map((c, i) => (
            <div key={i} className="pl-bol-fila">
              <input type="color" value={c.color} aria-label={`Color de ${c.nombre || `contendiente ${i + 1}`}`}
                onChange={(e) => cambia(i, "color", e.target.value)} />
              <input className="pl-bol-nombre" value={c.nombre} placeholder="Candidatura (p. ej. PAN-PRI-PRD)" maxLength={80}
                aria-label={`Nombre del contendiente ${i + 1}`} onChange={(e) => cambia(i, "nombre", e.target.value)} />
              <label className="pl-bol-check">
                <input type="radio" name="bol-propio" checked={c.es_propio} onChange={() => cambia(i, "es_propio", true)} /> Nuestra
              </label>
              <button className="pl-bol-quitar" title="Quitar" aria-label={`Quitar ${c.nombre || `contendiente ${i + 1}`}`}
                onClick={() => setEditor((l) => l.filter((_, j) => j !== i))}>×</button>
              <input className="pl-bol-opciones" value={c.opciones} placeholder="Opciones del acta, separadas por coma: PAN, PRI, PAN-PRI…"
                aria-label={`Opciones de ${c.nombre || `contendiente ${i + 1}`}`} onChange={(e) => cambia(i, "opciones", e.target.value)} />
            </div>
          ))}
          <button className="pl-btn sec" onClick={() => setEditor((l) => [...l, { nombre: "", color: COLORES[l.length % COLORES.length], es_propio: false, opciones: "" }])}>
            + Agregar contendiente
          </button>
          <div className="pl-bol-acciones">
            <button className="pl-btn sec" disabled={ocupado} onClick={() => { setEditor(null); setErr(null); }}>Cancelar</button>
            <button className="pl-btn sec" disabled={ocupado} onClick={sugerir}>Sugerir con la última elección</button>
            <button className="pl-btn" disabled={ocupado || !editor.length} onClick={guardar}>{ocupado ? "Guardando…" : "Guardar boleta"}</button>
          </div>
        </div>
      )}
      {err && <div className="pl-error">{err}</div>}
    </section>
    </>
  );
}
