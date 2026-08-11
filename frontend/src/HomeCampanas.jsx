import { useState, useEffect, useMemo } from "react";
import { useIdentidad } from "./useIdentidad";
import MiniaturaModulo from "./MiniaturaModulo";
import "./HomeCampanas.css";

/*
 * HomeCampanas — vista de entrada del sistema de campañas (Tablero Electoral).
 *
 * Todo dinámico, nada hardcodeado:
 *  - Módulos desde /api/modulos-electorales (core.modulos_electorales): nombre,
 *    color, orden, estado, y CÓMO se ve su miniatura (preview_tipo/preview_url).
 *  - Identidad gráfica desde useIdentidad (core.municipio_identidad), resuelta por
 *    el municipio del usuario o el ?municipio de la URL. Logo/colores no fijos.
 *  - Tarjetas con miniatura del panel que se desliza al hover (estilo Centro de
 *    Inteligencia). Captura real si el panel existe; ilustración si aún no.
 *  - Parallax 3D al pasar el cursor. Animación de entrada escalonada. CSS puro.
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

const FILTROS = [
  { clave: "todos", label: "Todos" },
  { clave: "disponibles", label: "Disponibles" },
  { clave: "construccion", label: "En construcción" },
];

export default function HomeCampanas({ usuario, onAbrirModulo, onCerrarSesion }) {
  const [modulos, setModulos] = useState([]);
  const [estado, setEstado] = useState("cargando");
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState("todos");

  // Identidad del municipio (del usuario logueado; cae a URL/1 dentro del hook).
  const { identidad } = useIdentidad(usuario?.municipio_id);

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

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return modulos.filter((m) => {
      const coincideTexto = !q || m.nombre.toLowerCase().includes(q);
      const coincideFiltro =
        filtro === "todos" ||
        (filtro === "disponibles" && m.navegable) ||
        (filtro === "construccion" && !m.navegable);
      return coincideTexto && coincideFiltro;
    });
  }, [modulos, busqueda, filtro]);

  const disponibles = modulos.filter((m) => m.navegable).length;
  function limpiarTodo() { setBusqueda(""); setFiltro("todos"); }

  // Nombre para mostrar: identidad del municipio > candidatura del usuario > genérico
  const contexto = identidad?.nombre_display || usuario?.candidatura || "Candidatura";

  return (
    <div className="hc-root">
      <header className="hc-header">
        <div className="hc-eyebrow">TABLERO ELECTORAL</div>
        <div className="hc-header-derecha">
          {identidad?.logo_url
            ? <img className="hc-logo" src={identidad.logo_url} alt={contexto} />
            : <span className="hc-contexto">{contexto}</span>}
          <button className="hc-cerrar" onClick={onCerrarSesion}>CERRAR SESIÓN</button>
          <div className="hc-avatar">{iniciales(contexto, usuario)}</div>
        </div>
      </header>

      <main className="hc-main">
        <div className="hc-titulo-bloque">
          <h1 className="hc-titulo">Sistema de monitoreo estratégico.</h1>
          <p className="hc-sub">Los siete ejes de la campaña, del diagnóstico a la jornada electoral. Elige un módulo para trabajar.</p>
        </div>

        <div className="hc-barra">
          <input
            className="hc-buscar" type="text" placeholder="Buscar módulo…"
            value={busqueda} onChange={(e) => setBusqueda(e.target.value)}
          />
          <div className="hc-filtros">
            {FILTROS.map((f) => (
              <button
                key={f.clave}
                className={"hc-filtro" + (filtro === f.clave ? " activo" : "")}
                onClick={() => setFiltro(f.clave)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <span className="hc-conteo">
            {modulos.length} MÓDULO{modulos.length !== 1 ? "S" : ""} · {disponibles} DISPONIBLE{disponibles !== 1 ? "S" : ""}
          </span>
        </div>

        {estado === "cargando" && <div className="hc-estado">Cargando módulos…</div>}
        {estado === "error" && <div className="hc-estado hc-estado-error">No se pudieron cargar los módulos.</div>}

        {estado === "ok" && (
          filtrados.length === 0 ? (
            <div className="hc-vacio">
              <div className="hc-vacio-titulo">Sin resultados</div>
              <p>Ningún módulo coincide con la búsqueda o los filtros activos.</p>
              <button className="hc-vacio-btn" onClick={limpiarTodo}>Quitar búsqueda y filtros</button>
            </div>
          ) : (
            <div className="hc-grid3" key={filtro + busqueda}>
              {filtrados.map((m, i) => (
                <TarjetaModulo key={m.id} modulo={m} indice={i} onAbrir={onAbrirModulo} />
              ))}
            </div>
          )
        )}
      </main>
    </div>
  );
}

function TarjetaModulo({ modulo, indice, onAbrir }) {
  const navegable = modulo.navegable;

  // Parallax 3D: inclina la tarjeta siguiendo el cursor.
  function onMove(e) {
    const card = e.currentTarget;
    const r = card.getBoundingClientRect();
    const px = (e.clientX - r.left) / r.width;
    const py = (e.clientY - r.top) / r.height;
    const rx = (0.5 - py) * 12;
    const ry = (px - 0.5) * 14;
    card.style.setProperty("--rx", `${rx}deg`);
    card.style.setProperty("--ry", `${ry}deg`);
  }
  function onLeave(e) {
    e.currentTarget.style.setProperty("--rx", "0deg");
    e.currentTarget.style.setProperty("--ry", "0deg");
  }

  return (
    <div className="hc-scene" style={{ animationDelay: `${indice * 70}ms` }}>
      <div
        className={"hc-card" + (navegable ? "" : " hc-card-inactiva")}
        style={{ "--acento": modulo.color }}
        onMouseMove={onMove}
        onMouseLeave={onLeave}
        onClick={() => navegable && onAbrir(modulo)}
        role="button"
        tabIndex={navegable ? 0 : -1}
        onKeyDown={(e) => { if (navegable && (e.key === "Enter" || e.key === " ")) onAbrir(modulo); }}
      >
        {/* Ventana con la miniatura del panel que se desliza al hover */}
        <div className="hc-window">
          <MiniaturaModulo modulo={modulo} />
          <span className={"hc-badge" + (navegable ? " hc-badge-listo" : "")}>
            {navegable ? "Disponible" : "En construcción"}
          </span>
        </div>
        <div className="hc-card-body">
          <div className="hc-card-nombre">{modulo.nombre}</div>
          <div className="hc-card-desc">{modulo.descripcion}</div>
          <div className="hc-card-foot">
            {navegable
              ? <span className="hc-card-entrar" style={{ color: modulo.color }}>Ver más ›</span>
              : <span className="hc-card-lock">próximamente</span>}
          </div>
        </div>
      </div>
    </div>
  );
}

function iniciales(contexto, usuario) {
  const base = usuario?.nombre || contexto || "?";
  return base.split(/\s+/).slice(0, 2).map((p) => p[0]).join("").toUpperCase();
}
