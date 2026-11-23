// DirectorioCapturistas.jsx — tabla de personas de la campaña.
// CAPA 3a: + selección múltiple (checkboxes, seleccionar todos) + acciones de estado
// (activar/inactivar) y borrado (con reasignación de subordinados), de a uno y en lote.
import { useEffect, useMemo, useState } from "react";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api";

const NOMBRE_ROL = {
  capturista: "Capturista", coordinador: "Coordinador",
  admin_cliente: "Administrador", cliente: "Cliente",
  monitor: "Monitor", editor: "Editor", consultor: "Consultor",
};

function fechaCorta(iso) {
  if (!iso) return "—";
  try { return new Date(iso).toLocaleDateString("es-MX", { day: "2-digit", month: "short", year: "numeric" }); }
  catch { return "—"; }
}

const TAMANOS = [20, 40, 60, "Todos"];

// "09-0398-C1" → "398 C1"
export const etiquetaCasilla = (clave) => {
  const m = String(clave || "").match(/^\d+-0*(\d+)-(.+)$/);
  return m ? `${m[1]} ${m[2]}` : String(clave || "");
};

// Qué representa una persona el día de la jornada (según sus casillas).
function representa(p) {
  const c = p.casillas_lista || [];
  if (!c.length) return null;
  return c.length === 1 ? { tipo: "casilla", texto: `Casilla ${etiquetaCasilla(c[0])}` }
    : { tipo: "general", texto: `General · ${c.length} casillas` };
}

export default function DirectorioCapturistas({ campanaId, version }) {
  const [personas, setPersonas] = useState([]);
  const [resumen, setResumen] = useState({});
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [fRol, setFRol] = useState("");
  const [fSeccion, setFSeccion] = useState("");
  const [tam, setTam] = useState(20);
  const [pagina, setPagina] = useState(1);
  const [sel, setSel] = useState(new Set());      // membresia_id seleccionados
  const [ocupado, setOcupado] = useState(false);  // acción en curso
  const [dlgBorrar, setDlgBorrar] = useState(null); // { ids, subordinados }
  const [reasignarA, setReasignarA] = useState(""); // membresía del nuevo superior
  const [editar, setEditar] = useState(null);       // persona en edición
  const [asignables, setAsignables] = useState([]); // roles que puedo asignar
  const [cred, setCred] = useState(null);            // { nombre, usuario, password } recién generadas
  const cabecera = campanaId != null ? { "x-campana-id": String(campanaId) } : {};

  const recargar = () => {
    setCargando(true);
    fetch(`${API}/directorio`, { credentials: "include", headers: cabecera })
      .then((r) => r.json())
      .then((d) => {
        if (d.ok) { setPersonas(d.personas || []); setResumen(d.resumen || {}); setError(""); }
        else setError(d.error || "Sin acceso");
      })
      .catch(() => setError("No se pudo cargar el directorio"))
      .finally(() => setCargando(false));
  };

  useEffect(() => { recargar(); setSel(new Set()); }, [campanaId, version]);

  // Roles que puedo asignar (para editar rol).
  useEffect(() => {
    fetch(`${API}/roles-asignables`, { credentials: "include", headers: cabecera })
      .then((r) => r.json()).then((d) => { if (d.ok) setAsignables(d.roles || []); })
      .catch(() => {});
  }, [campanaId]);

  const rolesPresentes = useMemo(
    () => [...new Set(personas.filter((p) => !p.eliminado).map((p) => p.rol))], [personas]);

  // Coordinadores vivos (para reasignar subordinados al borrar).
  const coordinadores = useMemo(
    () => personas.filter((p) => !p.eliminado && p.rol === "coordinador"), [personas]);

  const filtrada = useMemo(() => {
    const t = q.trim().toLowerCase();
    return personas.filter((p) => {
      if (p.eliminado) return false;
      if (fRol && p.rol !== fRol) return false;
      if (fSeccion) {
        const s = fSeccion.trim();
        if (p.rol !== "capturista") return false;
        const enLista = Array.isArray(p.secciones_lista) && p.secciones_lista.map(String).includes(s);
        if (!enLista && !p.secciones_todas) return false;
      }
      if (!t) return true;
      return (p.nombre?.toLowerCase().includes(t) || p.superior?.toLowerCase().includes(t)
        || p.dado_de_alta_por?.toLowerCase().includes(t));
    });
  }, [personas, q, fRol, fSeccion]);

  const totalPag = tam === "Todos" ? 1 : Math.max(1, Math.ceil(filtrada.length / tam));
  const pagActual = Math.min(pagina, totalPag);
  const visibles = useMemo(() => {
    if (tam === "Todos") return filtrada;
    const ini = (pagActual - 1) * tam;
    return filtrada.slice(ini, ini + tam);
  }, [filtrada, tam, pagActual]);

  useEffect(() => { setPagina(1); }, [q, fRol, fSeccion, tam]);

  // — Selección —
  const toggle = (id) => setSel((s) => {
    const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n;
  });
  const visiblesIds = visibles.map((p) => p.membresia_id);
  const todosVisiblesSel = visiblesIds.length > 0 && visiblesIds.every((id) => sel.has(id));
  const toggleTodos = () => setSel((s) => {
    const n = new Set(s);
    if (todosVisiblesSel) visiblesIds.forEach((id) => n.delete(id));
    else visiblesIds.forEach((id) => n.add(id));
    return n;
  });

  // — Acciones —
  // Fase 1: genera (o restablece) la contraseña del tablero de un coordinador / admin.
  // El backend valida campaña, rol y jerarquía; la contraseña se muestra una sola vez.
  const generarContrasena = async (p) => {
    if (!window.confirm(`¿Generar una contraseña nueva para ${p.nombre}? La anterior dejará de funcionar.`)) return;
    setOcupado(true); setError("");
    try {
      const r = await fetch(`${API}/directorio/contrasena`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", ...cabecera },
        body: JSON.stringify({ membresia_id: p.membresia_id }),
      });
      const d = await r.json();
      if (!d.ok) { setError(d.error || "No se pudo generar la contraseña"); return; }
      setCred(d);
    } catch {
      setError("No se pudo conectar con el servidor");
    } finally {
      setOcupado(false);
    }
  };

  const cambiarEstado = async (ids, activo) => {
    setOcupado(true);
    try {
      const r = await fetch(`${API}/directorio/estado`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", ...cabecera },
        body: JSON.stringify({ ids, activo }),
      });
      const d = await r.json();
      if (!d.ok) alert(d.error || "No se pudo cambiar el estado");
      else { recargar(); setSel(new Set()); }
    } catch { alert("Error de conexión"); } finally { setOcupado(false); }
  };

  // Abrir diálogo de borrado: consulta cuántos subordinados hay.
  const pedirBorrar = async (ids) => {
    setReasignarA("");
    try {
      const r = await fetch(`${API}/directorio/subordinados`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", ...cabecera },
        body: JSON.stringify({ ids }),
      });
      const d = await r.json();
      setDlgBorrar({ ids, subordinados: d.total || 0 });
    } catch { setDlgBorrar({ ids, subordinados: 0 }); }
  };

  const confirmarBorrar = async () => {
    if (!dlgBorrar) return;
    setOcupado(true);
    try {
      const r = await fetch(`${API}/directorio/eliminar`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", ...cabecera },
        body: JSON.stringify({ ids: dlgBorrar.ids, reasignar_a: reasignarA ? Number(reasignarA) : null }),
      });
      const d = await r.json();
      if (!d.ok) alert(d.error || "No se pudo eliminar");
      else { recargar(); setSel(new Set()); setDlgBorrar(null); }
    } catch { alert("Error de conexión"); } finally { setOcupado(false); }
  };

  // Abrir editor con los datos actuales de la persona.
  const abrirEditar = (p) => {
    setEditar({
      membresia_id: p.membresia_id,
      nombre: p.nombre,
      rol: p.rol,
      superior_id: "",  // se resuelve por nombre abajo; vacío = no cambiar
      secciones: Array.isArray(p.secciones_lista) ? p.secciones_lista.join(", ") : "",
      casillas: Array.isArray(p.casillas_lista) ? p.casillas_lista.map(etiquetaCasilla).map((x) => x.replace(" ", "-")).join(", ") : "",
      casillas_original: Array.isArray(p.casillas_lista) ? p.casillas_lista.map(etiquetaCasilla).map((x) => x.replace(" ", "-")).join(", ") : "",
      rol_original: p.rol,
    });
  };

  const guardarEdicion = async () => {
    if (!editar) return;
    setOcupado(true);
    try {
      // Secciones: parsear "349, 350, 360-365" a array (solo si es capturista)
      let secciones;
      if (editar.rol === "capturista") {
        secciones = [];
        for (const parte of String(editar.secciones || "").split(",")) {
          const t = parte.trim(); if (!t) continue;
          const m = t.match(/^(\d+)\s*-\s*(\d+)$/);
          if (m) { let a = +m[1], b = +m[2]; if (a > b) [a, b] = [b, a]; for (let n = a; n <= b; n++) secciones.push(n); }
          else if (/^\d+$/.test(t)) secciones.push(+t);
        }
      }
      const cuerpo = {
        membresia_id: editar.membresia_id,
        nombre: editar.nombre,
        rol_nuevo: editar.rol !== editar.rol_original ? editar.rol : undefined,
        superior_id: editar.superior_id !== "" ? (editar.superior_id ? Number(editar.superior_id) : null) : undefined,
        secciones,
        // Casillas: solo se mandan si cambiaron (el backend las valida contra el ámbito).
        casillas: editar.rol === "capturista" && editar.casillas.trim() !== editar.casillas_original.trim()
          ? editar.casillas : undefined,
      };
      const r = await fetch(`${API}/directorio/editar`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", ...cabecera },
        body: JSON.stringify(cuerpo),
      });
      const d = await r.json();
      if (!d.ok) alert(d.error || "No se pudo guardar");
      else { recargar(); setEditar(null); }
    } catch { alert("Error de conexión"); } finally { setOcupado(false); }
  };

  const secciones = (p) => p.rol !== "capturista" ? "—" : (p.secciones_todas ? "Todas" : `${p.n_secciones} sec.`);
  const aCargo = (p) => (p.rol === "capturista" ? "—" : (p.personas_a_cargo ?? 0));

  if (error) return <div className="dir-error">{error}</div>;

  const nSel = sel.size;

  // Códigos de acceso a la app de campo: solo capturistas activos (respeta los filtros).
  const codigosExportables = filtrada.filter((p) => p.rol === "capturista" && p.activo && !p.eliminado && p.codigo);
  const exportarCodigos = () => {
    const celda = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const filas = codigosExportables.map((p) => [
      p.nombre, p.telefono, p.codigo, p.superior,
      p.secciones_todas ? "Todo el ámbito" : (p.secciones_lista || []).join(" "),
      (p.casillas_lista || []).join(" "),
    ].map(celda).join(","));
    const csv = ["Nombre,Teléfono,Código (app de campo),Superior,Secciones,Casillas que representa", ...filas].join("\n");
    const url = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a"); a.href = url; a.download = "codigos-capturistas.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="tdir">
      <div className="tdir-resumen">
        {resumen.admin_cliente != null && <div className="tdir-card"><span className="tdir-card-n">{resumen.admin_cliente}</span><span className="tdir-card-l">Administradores</span></div>}
        {resumen.coordinador != null && <div className="tdir-card"><span className="tdir-card-n">{resumen.coordinador}</span><span className="tdir-card-l">Coordinadores</span></div>}
        {resumen.capturista != null && <div className="tdir-card"><span className="tdir-card-n">{resumen.capturista}</span><span className="tdir-card-l">Capturistas</span></div>}
      </div>

      <div className="tdir-exportar">
        <button className="tdir-exportar-btn" disabled={!codigosExportables.length} onClick={exportarCodigos}>
          ↓ Exportar códigos de capturistas ({codigosExportables.length})
        </button>
        <span className="tdir-exportar-nota">
          Solo capturistas activos{(fRol || fSeccion || q) ? " de la lista filtrada" : ""}: entran a la app de campo con su código.
          {" "}Coordinadores y administradores entran al tablero con usuario y contraseña (se genera en Editar → contraseña).
        </span>
      </div>

      <div className="tdir-controles">
        <input className="tdir-buscar" placeholder="Buscar por nombre, superior o quién dio de alta…"
          value={q} onChange={(e) => setQ(e.target.value)} />
        <div className="tdir-filtros">
          <select value={fRol} onChange={(e) => setFRol(e.target.value)}>
            <option value="">Todos los roles</option>
            {rolesPresentes.map((r) => <option key={r} value={r}>{NOMBRE_ROL[r] || r}</option>)}
          </select>
          <input className="tdir-filtro-sec" type="number" inputMode="numeric"
            placeholder="Sección" value={fSeccion} onChange={(e) => setFSeccion(e.target.value)} />
          {(fRol || fSeccion || q) && <button className="tdir-limpiar" onClick={() => { setFRol(""); setFSeccion(""); setQ(""); }}>Limpiar</button>}
        </div>
      </div>

      {/* Barra de acciones en lote (aparece con selección) */}
      {nSel > 0 && (
        <div className="tdir-lote">
          <span className="tdir-lote-n">{nSel} seleccionado{nSel > 1 ? "s" : ""}</span>
          <button disabled={ocupado} onClick={() => cambiarEstado([...sel], true)}>Activar</button>
          <button disabled={ocupado} onClick={() => cambiarEstado([...sel], false)}>Inactivar</button>
          <button className="tdir-lote-del" disabled={ocupado} onClick={() => pedirBorrar([...sel])}>Eliminar</button>
          <button className="tdir-lote-x" onClick={() => setSel(new Set())}>✕</button>
        </div>
      )}

      <div className="tdir-conteo">
        {cargando ? "Cargando…" : `${filtrada.length} personas`}
        {!cargando && tam !== "Todos" && filtrada.length > tam && ` · página ${pagActual} de ${totalPag}`}
      </div>

      <div className="tdir-scroll">
        <table className="tdir-tabla">
          <thead>
            <tr>
              <th className="tdir-check"><input type="checkbox" checked={todosVisiblesSel} onChange={toggleTodos} /></th>
              <th>Nombre</th><th>Rol</th><th>Alta</th><th>Dado de alta por</th>
              <th>A cargo</th><th>Secciones</th><th>Superior</th><th>Acciones</th>
            </tr>
          </thead>
          <tbody>
            {!cargando && visibles.length === 0 && (
              <tr><td colSpan={9} className="tdir-vacio">No hay personas que coincidan.</td></tr>
            )}
            {visibles.map((p) => (
              <tr key={p.membresia_id} className={(p.activo ? "" : "tdir-inactivo") + (sel.has(p.membresia_id) ? " tdir-sel" : "")}>
                <td className="tdir-check"><input type="checkbox" checked={sel.has(p.membresia_id)} onChange={() => toggle(p.membresia_id)} /></td>
                <td className="tdir-nombre">{p.nombre}{!p.activo && <span className="tdir-tag">inactivo</span>}
                  {representa(p) && (
                    <span className={"tdir-rep r-" + representa(p).tipo}
                      title={(p.casillas_lista || []).map(etiquetaCasilla).join(", ")}>{representa(p).texto}</span>
                  )}</td>
                <td><span className={"tdir-rol r-" + p.rol}>{NOMBRE_ROL[p.rol] || p.rol}</span></td>
                <td>{fechaCorta(p.fecha_alta)}</td>
                <td>{p.dado_de_alta_por || "—"}</td>
                <td className="tdir-num">{aCargo(p)}</td>
                <td className="tdir-num">{secciones(p)}</td>
                <td>{p.superior || "—"}</td>
                <td className="tdir-acciones">
                  <button title="Editar" disabled={ocupado} onClick={() => abrirEditar(p)}>✎</button>
                  {p.rol !== "capturista" && p.activo && (
                    <button title="Generar contraseña del tablero" disabled={ocupado}
                      onClick={() => generarContrasena(p)}>🔑</button>
                  )}
                  <button title={p.activo ? "Inactivar" : "Activar"} disabled={ocupado}
                    onClick={() => cambiarEstado([p.membresia_id], !p.activo)}>
                    {p.activo ? "⏸" : "▶"}
                  </button>
                  <button title="Eliminar" className="tdir-acc-del" disabled={ocupado}
                    onClick={() => pedirBorrar([p.membresia_id])}>🗑</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="tdir-pag">
        <div className="tdir-pag-tam">Mostrar
          {TAMANOS.map((t) => <button key={t} className={"tdir-pag-btn" + (tam === t ? " on" : "")} onClick={() => setTam(t)}>{t}</button>)}
        </div>
        {tam !== "Todos" && totalPag > 1 && (
          <div className="tdir-pag-nav">
            <button disabled={pagActual <= 1} onClick={() => setPagina((p) => p - 1)}>‹</button>
            <span>{pagActual} / {totalPag}</span>
            <button disabled={pagActual >= totalPag} onClick={() => setPagina((p) => p + 1)}>›</button>
          </div>
        )}
      </div>

      {/* Diálogo de borrado con reasignación */}
      {dlgBorrar && (
        <div className="tdir-modal-fondo" onClick={() => !ocupado && setDlgBorrar(null)}>
          <div className="tdir-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Eliminar {dlgBorrar.ids.length > 1 ? `${dlgBorrar.ids.length} personas` : "persona"}</h3>
            <p>El registro se marca como <b>usuario eliminado</b>. Sus capturas se conservan.</p>
            {dlgBorrar.subordinados > 0 && (
              <div className="tdir-modal-sub">
                <p>Tiene <b>{dlgBorrar.subordinados}</b> persona(s) a su cargo. ¿Qué hacer con ellas?</p>
                <select value={reasignarA} onChange={(e) => setReasignarA(e.target.value)}>
                  <option value="">Dejarlas sin coordinador</option>
                  {coordinadores.filter((c) => !dlgBorrar.ids.includes(c.membresia_id)).map((c) => (
                    <option key={c.membresia_id} value={c.membresia_id}>Reasignar a {c.nombre}</option>
                  ))}
                </select>
              </div>
            )}
            <div className="tdir-modal-btns">
              <button className="tdir-modal-cancel" disabled={ocupado} onClick={() => setDlgBorrar(null)}>Cancelar</button>
              <button className="tdir-modal-ok" disabled={ocupado} onClick={confirmarBorrar}>
                {ocupado ? "Eliminando…" : "Eliminar"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal de edición */}
      {editar && (
        <div className="tdir-modal-fondo" onClick={() => !ocupado && setEditar(null)}>
          <div className="tdir-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Editar persona</h3>

            <label className="tdir-ed-lbl">Nombre completo</label>
            <input className="tdir-ed-input" value={editar.nombre}
              onChange={(e) => setEditar({ ...editar, nombre: e.target.value })} />

            <label className="tdir-ed-lbl">Rol</label>
            <select className="tdir-ed-input" value={editar.rol}
              onChange={(e) => setEditar({ ...editar, rol: e.target.value })}>
              {/* rol actual + los asignables, sin duplicar */}
              {[...new Set([editar.rol_original, ...asignables.map((r) => r.clave)])].map((rk) => (
                <option key={rk} value={rk}>{NOMBRE_ROL[rk] || rk}</option>
              ))}
            </select>

            <label className="tdir-ed-lbl">Superior (opcional)</label>
            <select className="tdir-ed-input" value={editar.superior_id}
              onChange={(e) => setEditar({ ...editar, superior_id: e.target.value })}>
              <option value="">— No cambiar —</option>
              <option value="0">Sin superior</option>
              {/* superiores posibles: coordinadores si edito un capturista, admins si edito un coordinador */}
              {(editar.rol === "capturista" ? coordinadores : personas.filter((x) => !x.eliminado && x.rol === "admin_cliente"))
                .filter((x) => x.membresia_id !== editar.membresia_id)
                .map((x) => <option key={x.membresia_id} value={x.membresia_id}>{x.nombre}</option>)}
            </select>

            {editar.rol === "capturista" && (
              <>
                <label className="tdir-ed-lbl">Secciones (vacío = todo el ámbito)</label>
                <input className="tdir-ed-input" placeholder="Ej. 349-352 o 349,360-365"
                  value={editar.secciones}
                  onChange={(e) => setEditar({ ...editar, secciones: e.target.value })} />
                <label className="tdir-ed-lbl" htmlFor="tdir-ed-casillas">Casillas que representa (vacío = ninguna)</label>
                <input id="tdir-ed-casillas" className="tdir-ed-input" placeholder="Ej. 398-B · 398-B, 399-C1 · 398"
                  value={editar.casillas}
                  onChange={(e) => setEditar({ ...editar, casillas: e.target.value })} />
                <div className="tdir-ed-nota">Una casilla = representante de casilla; varias = representante general.</div>
              </>
            )}

            <div className="tdir-modal-btns">
              <button className="tdir-modal-cancel" disabled={ocupado} onClick={() => setEditar(null)}>Cancelar</button>
              <button className="tdir-modal-ok tdir-modal-guardar" disabled={ocupado} onClick={guardarEdicion}>
                {ocupado ? "Guardando…" : "Guardar"}
              </button>
            </div>
          </div>
        </div>
      )}
      {cred && (
        <div className="tdir-modal-fondo" onClick={() => setCred(null)}>
          <div className="tdir-modal" onClick={(e) => e.stopPropagation()}>
            <h3>Acceso al tablero</h3>
            <p><b>{cred.nombre}</b> ya puede entrar al tablero con:</p>
            <div className="ind-cred">
              <div className="ind-cred-fila"><span>Usuario</span><code>{cred.usuario}</code></div>
              <div className="ind-cred-fila"><span>Contraseña</span><code>{cred.password}</code></div>
              <div className="ind-cred-nota">
                Anótala y entrégasela: no se podrá volver a ver. Si se pierde, genera otra.
              </div>
            </div>
            <div className="tdir-modal-btns">
              <button className="tdir-modal-cancel" onClick={() => setCred(null)}>Listo</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
