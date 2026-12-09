import { useState, useEffect, useMemo } from "react";
import MarcaCliente from "./MarcaCliente.jsx";
import IconoModulo from "./IconoModulo";
import "./HomeCampanas.css";

/*
 * HomeCampanas — landing del sistema de campañas (Tablero Electoral).
 * Layout fiel al diseño de Figma (sobrio: header + búsqueda/grupos + grilla de tarjetas),
 * responsivo y DINÁMICO por identidad (colores/logo del cliente vía useIdentidad).
 *
 * Todo dinámico: módulos desde /api/modulos-electorales; identidad por sesión/cliente.
 * Tarjetas sobrias con fade-in de entrada discreto.
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

// Inicio en dos grupos: los EJES de la campaña (Diagnóstico … Agenda) y la CONFIGURACIÓN
// (Configuración de campaña y Administración). Altas y Captura ya no van en el inicio: están
// dentro de Territorio, junto a Planeación. Quién ve qué lo decide el backend (Administración
// solo al superusuario) y el permiso de la campaña (Configuración de campaña: 'configurar').
//   · Superusuario: botones «Ejes de campaña» / «Configuración».
//   · Admin de cliente: los ejes directo y un botón a Configuración de campaña.
//   · Coordinador: solo los ejes.
const GRUPO_CONFIG = new Set(["configuracion", "administracion"]);
const DENTRO_DE_TERRITORIO = new Set(["altas", "captura"]);
const IconEngrane = () => (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h0a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h0a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v0a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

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
                                       campanas = [], campana = null, onCambiarCampana, identidad = null }) {
  const [modulos, setModulos] = useState([]);
  const [estado, setEstado] = useState("cargando");
  const [busqueda, setBusqueda] = useState("");
  const [grupo, setGrupo] = useState("ejes"); // "ejes" | "config" (solo con botones)

  // La identidad (marca del cliente de la campaña elegida) la resuelve App y llega por prop.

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

  const ejes = visibles.filter((m) => !GRUPO_CONFIG.has(m.clave) && !DENTRO_DE_TERRITORIO.has(m.clave));
  const config = visibles.filter((m) => GRUPO_CONFIG.has(m.clave));
  const conBotones = config.length > 1;          // superusuario: Ejes / Configuración
  const accesoConfig = config.length === 1 ? config[0] : null; // admin: botón directo
  const grupoActual = conBotones && grupo === "config" ? config : ejes;

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return grupoActual.filter((m) => !q || m.nombre.toLowerCase().includes(q));
  }, [grupoActual, busqueda]);

  const nombreUsuario = usuario?.nombre || usuario?.usuario || "Usuario";
  function limpiarTodo() { setBusqueda(""); }

  return (
    <div className="hc-root">
      <div className="hc-header">
        <div className="hc-topline">
          <div>
            <MarcaCliente identidad={identidad} clase="hc-marca" />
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
                      {c.solo_lectura ? ` (archivada${c.archivado_modo === "oculta" ? ", oculta" : ""})` : ""}
                      {c.cliente_activo === false ? " (cliente inactivo)" : ""}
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
          {conBotones && [["ejes", "Ejes de campaña"], ["config", "Configuración"]].map(([clave, label]) => (
            <button
              key={clave}
              className={"hc-chip" + (grupo === clave ? " activo" : "")}
              onClick={() => setGrupo(clave)}
            >
              {label}
            </button>
          ))}
          {accesoConfig && (
            <button className="hc-chip hc-chip-config" onClick={() => onAbrirModulo(accesoConfig)}>
              <IconEngrane /> {accesoConfig.nombre}
            </button>
          )}
          <div className="hc-contadores">
            <span>{grupoActual.length} módulo{grupoActual.length === 1 ? "" : "s"}</span>
          </div>
        </div>
      </div>

      {campana?.solo_lectura && (
        <div className="hc-aviso-archivo" role="status">
          <b>Campaña archivada.</b> Puedes consultar todos sus módulos, pero nadie captura ni edita.
          Para volver a trabajarla, el superusuario la reactiva en Administración.
        </div>
      )}
      {!campanas.length && (
        <div className="hc-aviso-archivo" role="status">
          <b>No tienes campañas disponibles.</b> Puede que la campaña se haya archivado o que el acceso
          de tu cliente esté suspendido. Habla con el administrador de tu campaña.
        </div>
      )}

      <div className="hc-linea" />

      {estado === "cargando" && <div className="hc-grid"><div className="hc-estado">Cargando módulos…</div></div>}
      {estado === "error" && <div className="hc-grid"><div className="hc-estado hc-error">No se pudieron cargar los módulos.</div></div>}

      {estado === "ok" && (
        filtrados.length === 0 ? (
          <div className="hc-grid">
            <div className="hc-vacio">
              <div className="hc-vacio-t">Sin resultados</div>
              <p>Ningún módulo coincide con la búsqueda.</p>
              <button className="hc-vacio-btn" onClick={limpiarTodo}>Quitar búsqueda</button>
            </div>
          </div>
        ) : (
          <div className="hc-grid" key={grupo + busqueda}>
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
