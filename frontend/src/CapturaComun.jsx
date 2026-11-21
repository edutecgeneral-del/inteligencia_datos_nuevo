// CapturaComun.jsx — piezas de captura compartidas por Agenda y Control Legal (fase 5 · bloque 5e).
//   Modal              ventana sobre la pantalla (Esc o × para cerrar)
//   useCatalogos       listas de la campaña (tipos de evento, áreas, rubros)
//   CatalogosCampana   editor de esas listas (agregar, renombrar, color, orden, activar)
//   ArchivosRegistro   archivos privados de un registro: ver, subir y quitar
//   FormMovimiento     ingreso o gasto para Fiscalización (también desde un evento de Agenda)
import { useCallback, useEffect, useRef, useState } from "react";
import { pedirApi, subirArchivo, urlArchivo, pesoLegible, TIPOS_ARCHIVO } from "./apiCampana.js";
import "./CapturaComun.css";

export function Modal({ titulo, onCerrar, children, ancho = 520 }) {
  useEffect(() => {
    const tecla = (e) => { if (e.key === "Escape") onCerrar(); };
    window.addEventListener("keydown", tecla);
    return () => window.removeEventListener("keydown", tecla);
  }, [onCerrar]);
  return (
    <div className="cc-velo" onMouseDown={(e) => { if (e.target === e.currentTarget) onCerrar(); }}>
      <div className="cc-modal" style={{ maxWidth: ancho }} role="dialog" aria-modal="true" aria-label={titulo}>
        <div className="cc-modal-cab"><h3>{titulo}</h3><button className="cc-x" onClick={onCerrar} aria-label="Cerrar">×</button></div>
        <div className="cc-modal-cuerpo">{children}</div>
      </div>
    </div>
  );
}

export function Campo({ etiqueta, children, ayuda, ancho }) {
  return (
    <label className="cc-campo" style={ancho ? { flex: ancho } : undefined}>
      <span>{etiqueta}</span>{children}{ayuda && <small>{ayuda}</small>}
    </label>
  );
}

/** Listas de la campaña. Devuelve { catalogos, nombres, recargar, mapa(cat) → {clave: item} }. */
export function useCatalogos(lista) {
  const [datos, setDatos] = useState({ catalogos: {}, nombres: {} });
  const [error, setError] = useState(null);
  const clave = lista.join(",");
  const recargar = useCallback(async () => {
    try { const d = await pedirApi(`/catalogos?catalogos=${clave}`); setDatos({ catalogos: d.catalogos, nombres: d.nombres }); setError(null); }
    catch (e) { setError(e.message); }
  }, [clave]);
  useEffect(() => { recargar(); }, [recargar]);
  const mapa = useCallback((cat) => Object.fromEntries((datos.catalogos[cat] || []).map((x) => [x.clave, x])), [datos]);
  return { ...datos, error, recargar, mapa };
}

export function CatalogosCampana({ lista, catalogos, nombres, onCambio, onCerrar }) {
  const [cat, setCat] = useState(lista[0]);
  const [nuevo, setNuevo] = useState("");
  const [color, setColor] = useState("#56132c");
  const [error, setError] = useState(null);
  const [ocupado, setOcupado] = useState(false);
  const items = catalogos[cat] || [];
  const conColor = cat === "tipo_evento";

  async function hacer(fn) {
    setOcupado(true); setError(null);
    try { await fn(); await onCambio(); } catch (e) { setError(e.message); } finally { setOcupado(false); }
  }
  const editar = (it, cambios) => hacer(() => pedirApi(`/catalogos/item/${it.id}`, "PUT", cambios));
  function mover(i, d) {
    const a = items[i], b = items[i + d];
    if (!b) return;
    hacer(async () => {
      await pedirApi(`/catalogos/item/${a.id}`, "PUT", { orden: b.orden === a.orden ? a.orden + d : b.orden });
      await pedirApi(`/catalogos/item/${b.id}`, "PUT", { orden: a.orden });
    });
  }

  return (
    <Modal titulo="Listas de la campaña" onCerrar={onCerrar} ancho={560}>
      <div className="cc-tabs">
        {lista.map((c) => <button key={c} className={"cc-tab" + (c === cat ? " on" : "")} onClick={() => setCat(c)}>{nombres[c] || c}</button>)}
      </div>
      <p className="cc-ayuda">Renombrar o cambiar el color no altera lo ya capturado. Al desactivar una opción deja de aparecer para lo nuevo, pero los registros que la usan la conservan.</p>
      <ul className="cc-cat-lista">
        {items.map((it, i) => (
          <li key={it.id} className={it.activo ? "" : "inactivo"}>
            {conColor && <input type="color" value={it.color || "#888888"} disabled={ocupado} aria-label={`Color de ${it.nombre}`}
              onChange={(e) => editar(it, { color: e.target.value })} />}
            <NombreEditable valor={it.nombre} deshabilitado={ocupado} onGuardar={(n) => editar(it, { nombre: n })} />
            <button className="cc-mini" disabled={ocupado || i === 0} onClick={() => mover(i, -1)} aria-label="Subir">↑</button>
            <button className="cc-mini" disabled={ocupado || i === items.length - 1} onClick={() => mover(i, 1)} aria-label="Bajar">↓</button>
            <button className="cc-link" disabled={ocupado} onClick={() => editar(it, { activo: !it.activo })}>{it.activo ? "Desactivar" : "Activar"}</button>
          </li>
        ))}
      </ul>
      <form className="cc-fila" onSubmit={(e) => { e.preventDefault(); if (nuevo.trim()) hacer(async () => { await pedirApi(`/catalogos/${cat}`, "POST", { nombre: nuevo, color: conColor ? color : null }); setNuevo(""); }); }}>
        {conColor && <input type="color" value={color} onChange={(e) => setColor(e.target.value)} aria-label="Color de la opción nueva" />}
        <input className="cc-input" value={nuevo} maxLength={60} onChange={(e) => setNuevo(e.target.value)} placeholder="Nueva opción" />
        <button className="cc-btn" disabled={ocupado || !nuevo.trim()}>Agregar</button>
      </form>
      {error && <div className="cc-error">{error}</div>}
    </Modal>
  );
}

function NombreEditable({ valor, onGuardar, deshabilitado }) {
  const [t, setT] = useState(valor);
  useEffect(() => setT(valor), [valor]);
  return (
    <input className="cc-input cc-nombre" value={t} maxLength={60} disabled={deshabilitado} aria-label="Nombre"
      onChange={(e) => setT(e.target.value)}
      onBlur={() => { if (t.trim() && t.trim() !== valor) onGuardar(t.trim()); else setT(valor); }}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
  );
}

const ICONO = { "application/pdf": "PDF", "application/xml": "XML" };

/** Archivos de un registro. roles: [{ rol, etiqueta }] — la subida pregunta el rol si hay varios. */
export function ArchivosRegistro({ entidad, entidadId, archivos, roles, puedeEditar, onCambio, vacio = "Sin archivos." }) {
  const input = useRef(null);
  const [rol, setRol] = useState(roles[0].rol);
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState(null);
  const etiquetaDe = (r) => roles.find((x) => x.rol === r)?.etiqueta || r;
  const lista = archivos.filter((a) => roles.some((x) => x.rol === a.rol));

  async function subir(e) {
    const files = [...(e.target.files || [])];
    e.target.value = "";
    if (!files.length) return;
    setSubiendo(true); setError(null);
    try {
      for (const f of files) await subirArchivo(f, { entidad, entidadId, rol });
      await onCambio();
    } catch (err) { setError(err.message); } finally { setSubiendo(false); }
  }
  async function quitar(a) {
    if (!window.confirm(`¿Quitar «${a.nombre}»?`)) return;
    try { await pedirApi(`/archivos/${a.id}`, "DELETE"); await onCambio(); } catch (err) { setError(err.message); }
  }

  return (
    <div className="cc-archivos">
      {lista.length === 0 && <div className="cc-tenue">{vacio}</div>}
      {lista.map((a) => (
        <div className="cc-archivo" key={a.id}>
          <span className="cc-arch-ico">{ICONO[a.mime] || "IMG"}</span>
          <a href={urlArchivo(a.id)} target="_blank" rel="noopener noreferrer" className="cc-arch-nombre" title={a.nombre}>{a.titulo || a.nombre}</a>
          <span className="cc-tenue">{roles.length > 1 ? `${etiquetaDe(a.rol)} · ` : ""}{pesoLegible(a.tamano)}</span>
          {puedeEditar && <button className="cc-x chico" onClick={() => quitar(a)} aria-label={`Quitar ${a.nombre}`}>×</button>}
        </div>
      ))}
      {puedeEditar && (
        <div className="cc-fila">
          {roles.length > 1 && (
            <select className="cc-input" value={rol} onChange={(e) => setRol(e.target.value)} aria-label="Tipo de archivo">
              {roles.map((r) => <option key={r.rol} value={r.rol}>{r.etiqueta}</option>)}
            </select>
          )}
          <button className="cc-btn sec" disabled={subiendo} onClick={() => input.current?.click()}>
            {subiendo ? "Subiendo…" : `Subir ${roles.length > 1 ? "archivo" : etiquetaDe(rol).toLowerCase()}`}
          </button>
          <input ref={input} type="file" accept={TIPOS_ARCHIVO} multiple hidden onChange={subir} data-entidad={entidad} />
        </div>
      )}
      {puedeEditar && <small className="cc-tenue">PDF, imagen o XML de hasta 10 MB.</small>}
      {error && <div className="cc-error">{error}</div>}
    </div>
  );
}

const hoyLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

/**
 * Alta o edición de un movimiento de Fiscalización.
 * inicial: { id?, tipo, rubro, concepto, monto, fecha_mov, comprobado, reportado_sif, evento_id?, archivos? }
 * Al editar (con id) también se suben y quitan sus comprobantes; onArchivos recarga después de cada cambio.
 */
export function FormMovimiento({ inicial = {}, rubrosGasto = [], rubrosIngreso = [], onGuardado, onCerrar, onArchivos,
                                 titulo = "Registrar movimiento", puedeEditar = true }) {
  const [f, setF] = useState(() => {
    const { archivos: _a, evento: _e, ...resto } = inicial;
    return { tipo: "gasto", rubro: "", concepto: "", monto: "", fecha_mov: hoyLocal(), comprobado: false, reportado_sif: false,
             ...resto, rubro: resto.rubro || "", concepto: resto.concepto || "", fecha_mov: String(resto.fecha_mov || hoyLocal()).slice(0, 10) };
  });
  const [error, setError] = useState(null);
  const [guardando, setGuardando] = useState(false);
  const rubros = (f.tipo === "gasto" ? rubrosGasto : rubrosIngreso).filter((r) => r.activo || r.clave === f.rubro);
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === "checkbox" ? e.target.checked : e.target.value });
  async function guardar(e) {
    e.preventDefault();
    setGuardando(true); setError(null);
    try {
      const { id, tipo, rubro, concepto, monto, fecha_mov, comprobado, reportado_sif, evento_id } = f;
      await pedirApi("/legal/movimiento", "POST", { id, tipo, rubro: rubro || null, concepto, monto: Number(monto), fecha_mov,
                                                    comprobado, reportado_sif, ...(id ? {} : { evento_id }) });
      await onGuardado();
    } catch (err) { setError(err.message); } finally { setGuardando(false); }
  }
  return (
    <Modal titulo={titulo} onCerrar={onCerrar}>
      <form className="cc-form" onSubmit={guardar}>
        {!inicial.evento_id && !inicial.evento && (
          <div className="cc-fila">
            {["gasto", "ingreso"].map((t) => (
              <label key={t} className="cc-check"><input type="radio" checked={f.tipo === t} onChange={() => setF({ ...f, tipo: t, rubro: "" })} /> {t === "gasto" ? "Gasto" : "Ingreso"}</label>
            ))}
          </div>
        )}
        <div className="cc-fila">
          <Campo etiqueta="Rubro" ancho={1}>
            <select className="cc-input" value={f.rubro} onChange={set("rubro")}>
              <option value="">Sin rubro</option>
              {rubros.map((r) => <option key={r.clave} value={r.clave}>{r.nombre}</option>)}
            </select>
          </Campo>
          <Campo etiqueta="Fecha" ancho={1}><input className="cc-input" type="date" value={f.fecha_mov} onChange={set("fecha_mov")} required /></Campo>
        </div>
        <Campo etiqueta="Concepto"><input className="cc-input" value={f.concepto} maxLength={300} onChange={set("concepto")} /></Campo>
        <Campo etiqueta="Monto (MXN)"><input className="cc-input" type="number" min="0.01" step="0.01" value={f.monto} onChange={set("monto")} required /></Campo>
        <div className="cc-fila">
          <label className="cc-check"><input type="checkbox" checked={f.comprobado} onChange={set("comprobado")} /> Comprobado</label>
          <label className="cc-check"><input type="checkbox" checked={f.reportado_sif} onChange={set("reportado_sif")} /> Reportado al SIF</label>
        </div>
        {inicial.evento_id && !inicial.id && <p className="cc-ayuda">Queda ligado al evento; los comprobantes se suben desde Control Legal.</p>}
        {inicial.evento && <p className="cc-ayuda">Viene de la Agenda: {inicial.evento.titulo}</p>}
        {inicial.id && (
          <div className="cc-campo"><span>Comprobantes</span>
            <ArchivosRegistro entidad="legal_movimiento" entidadId={inicial.id} archivos={inicial.archivos || []} puedeEditar={puedeEditar}
              roles={[{ rol: "comprobante", etiqueta: "Comprobante (PDF o imagen)" }, { rol: "cfdi", etiqueta: "Factura XML (CFDI)" }]}
              vacio="Sin comprobantes." onCambio={onArchivos || (async () => {})} />
          </div>
        )}
        {error && <div className="cc-error">{error}</div>}
        <div className="cc-pie">
          <button type="button" className="cc-btn sec" onClick={onCerrar}>Cancelar</button>
          <button className="cc-btn" disabled={guardando}>{guardando ? "Guardando…" : "Guardar"}</button>
        </div>
      </form>
    </Modal>
  );
}
