import { useState, useEffect, useMemo } from "react";
import { useIdentidad } from "./useIdentidad";
import IconoModulo from "./IconoModulo";
import "./HomeCampanas.css";

/*
 * HomeCampanas — landing del sistema de campañas (Tablero Electoral).
 * Layout fiel al diseño de Figma (sobrio: header + filtros + grilla de tarjetas),
 * responsivo y DINÁMICO por identidad (colores/logo del cliente vía useIdentidad).
 *
 * Todo dinámico: módulos desde /api/modulos-electorales; identidad por sesión/cliente.
 * Tarjetas sobrias con fade-in de entrada discreto.
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

const FILTROS = [
  { clave: "todos", label: "Todos" },
  { clave: "disponibles", label: "Disponibles" },
  { clave: "construccion", label: "En construcción" },
];

const IconBuscar = () => (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
  </svg>
);
const IconUser = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
  </svg>
);

// Fase 1: recibe las campañas con acceso al tablero y la elegida. Con varias muestra un
// selector; con una, solo su nombre. Al cambiar, App fija la campaña y remonta los paneles.
export default function HomeCampanas({ usuario, onAbrirModulo, onCerrarSesion,
                                       campanas = [], campana = null, onCambiarCampana }) {
  const [modulos, setModulos] = useState([]);
  const [estado, setEstado] = useState("cargando");
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState("todos");

  // Identidad por sesión (usuario logueado) — mantiene la marca del cliente.
  const { identidad } = useIdentidad(usuario ? { sesion: true } : undefined);

  useEffect(() => {
    let vivo = true;
    fetch(`${API}/api/modulos-electorales`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (!vivo) return;
        if (d.ok) { setModulos(d.modulos); setEstado("ok"); }
        else setEstado("error");
      })
      .catch(() => vivo && setEstado("error"));
    return () => { vivo = false; };
  }, []);

  // Fase 5f: un módulo con permiso_campana (p. ej. Configuración de campaña → 'configurar')
  // solo se lista si el usuario tiene ese permiso en la campaña elegida.
  const visibles = useMemo(() => modulos.filter((m) => !m.permiso_campana || campana?.permisos?.[m.permiso_campana] === true),
    [modulos, campana]);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return visibles.filter((m) => {
      const coincideTexto = !q || m.nombre.toLowerCase().includes(q);
      const coincideFiltro =
        filtro === "todos" ||
        (filtro === "disponibles" && m.navegable) ||
        (filtro === "construccion" && !m.navegable);
      return coincideTexto && coincideFiltro;
    });
  }, [visibles, busqueda, filtro]);

  const disponibles = visibles.filter((m) => m.navegable).length;
  const nombreUsuario = usuario?.nombre || usuario?.usuario || "Usuario";
  function limpiarTodo() { setBusqueda(""); setFiltro("todos"); }

  return (
    <div className="hc-root">
      <div className="hc-header">
        <div className="hc-topline">
          <div>
            <div className="hc-eyebrow">Tablero Electoral</div>
            <h1 className="hc-titulo">Sistema de monitoreo estratégico</h1>
            <p className="hc-subtitulo">Los siete ejes de la campaña, del diagnóstico a la jornada electoral</p>
          </div>
          <div className="hc-acciones">
            {campanas.length > 1 && (
              <label className="hc-campana">
                <span className="hc-campana-etq">Campaña</span>
                <select value={campana?.id ?? ""} onChange={(e) => onCambiarCampana?.(e.target.value)}>
                  {campanas.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.cliente?.nombre ? `${c.cliente.nombre} · ` : ""}{c.nombre}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {campanas.length === 1 && campana && (
              <span className="hc-campana hc-campana-unica" title={campana.cliente?.nombre || ""}>
                <span className="hc-campana-etq">Campaña</span> {campana.nombre}
              </span>
            )}
            <span className="hc-btn-user"><IconUser /> {nombreUsuario}</span>
            <button className="hc-btn-salir" onClick={onCerrarSesion}>Cerrar sesión</button>
          </div>
        </div>

        <div className="hc-filtros">
          <div className="hc-buscar">
            <span className="hc-buscar-icono"><IconBuscar /></span>
            <input
              type="text" placeholder="Buscar módulo..."
              value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
            />
          </div>
          {FILTROS.map((f) => (
            <button
              key={f.clave}
              className={"hc-chip" + (filtro === f.clave ? " activo" : "")}
              onClick={() => setFiltro(f.clave)}
            >
              {f.label}
            </button>
          ))}
          <div className="hc-contadores">
            <span>{visibles.length} módulos</span>
            <span>{disponibles} disponibles</span>
          </div>
        </div>
      </div>

      <div className="hc-linea" />

      {estado === "cargando" && <div className="hc-grid"><div className="hc-estado">Cargando módulos…</div></div>}
      {estado === "error" && <div className="hc-grid"><div className="hc-estado hc-error">No se pudieron cargar los módulos.</div></div>}

      {estado === "ok" && (
        filtrados.length === 0 ? (
          <div className="hc-grid">
            <div className="hc-vacio">
              <div className="hc-vacio-t">Sin resultados</div>
              <p>Ningún módulo coincide con la búsqueda o los filtros.</p>
              <button className="hc-vacio-btn" onClick={limpiarTodo}>Quitar búsqueda y filtros</button>
            </div>
          </div>
        ) : (
          <div className="hc-grid" key={filtro + busqueda}>
            {filtrados.map((m, i) => (
              <Tarjeta key={m.id} modulo={m} indice={i} onAbrir={onAbrirModulo} />
            ))}
          </div>
        )
      )}
    </div>
  );
}

function Tarjeta({ modulo, indice, onAbrir }) {
  const navegable = modulo.navegable;
  const categoria = (modulo.categoria || modulo.nombre || "").toUpperCase();

  // Parallax 3D: la tarjeta se inclina siguiendo el cursor.
  function onMove(e) {
    if (!navegable) return;
    const card = e.currentTarget;
    const r = card.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    card.style.setProperty("--rx", `${(0.5 - py) * 10}deg`);
    card.style.setProperty("--ry", `${(px - 0.5) * 12}deg`);
    // posición del brillo que sigue al cursor
    card.style.setProperty("--mx", `${px * 100}%`);
    card.style.setProperty("--my", `${py * 100}%`);
  }
  function onLeave(e) {
    e.currentTarget.style.setProperty("--rx", "0deg");
    e.currentTarget.style.setProperty("--ry", "0deg");
  }

  return (
    <div className="hc-scene" style={{ animationDelay: `${indice * 60}ms` }}>
      <button
        className={"hc-card" + (navegable ? "" : " no-disp")}
        onClick={() => navegable && onAbrir(modulo)}
        onMouseMove={onMove}
        onMouseLeave={onLeave}
        disabled={!navegable}
        type="button"
      >
        <span className="hc-card-brillo" aria-hidden="true" />
        <div className="hc-card-top">
          <span className="hc-card-cat"><span className="hc-card-cat-punto" />{categoria}</span>
          <span className={"hc-badge" + (navegable ? "" : " constr")}>
            {navegable ? "DISPONIBLE" : "EN CONSTRUCCIÓN"}
          </span>
        </div>
        <div className="hc-card-linea" />
        <div className="hc-card-icono"><IconoModulo clave={modulo.clave} /></div>
        <div className="hc-card-cuerpo">
          <div className="hc-card-titulo">{modulo.nombre}</div>
          <div className="hc-card-desc">{modulo.descripcion}</div>
          <span className="hc-card-vermas">{navegable ? "Ver más ›" : "Próximamente"}</span>
        </div>
      </button>
    </div>
  );
}
