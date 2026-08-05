import { useState, useEffect, useMemo } from "react";
import "./Home.css";

/*
 * Home — catálogo de pilares (estética "datos abiertos" del rediseño).
 * Los pilares vienen de /api/pilares (core.pilares): agregar un pilar en la base
 * añade una tarjeta sin tocar código. La rejilla es de 3 columnas y crece sola.
 *
 * - Pilar navegable (estado='implementado') → tarjeta activa, entra a su tablero.
 * - Pilar no navegable → tarjeta atenuada, "próximamente".
 * - Buscador + filtro por estado, en el cliente.
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";
const BASE = import.meta.env.BASE_URL;

const FILTROS = [
  { clave: "todos", label: "Todos" },
  { clave: "disponibles", label: "Disponibles" },
  { clave: "proximos", label: "Próximamente" },
];

export default function Home({ usuario, onAbrirPilar, onCerrarSesion }) {
  const [pilares, setPilares] = useState([]);
  const [estado, setEstado] = useState("cargando"); // cargando | ok | error
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState("todos");

  useEffect(() => {
    let vivo = true;
    fetch(`${API}/api/pilares`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (!vivo) return;
        if (d.ok) { setPilares(d.pilares); setEstado("ok"); }
        else setEstado("error");
      })
      .catch(() => vivo && setEstado("error"));
    return () => { vivo = false; };
  }, []);

  const filtrados = useMemo(() => {
    const q = busqueda.trim().toLowerCase();
    return pilares.filter((p) => {
      const coincideTexto = !q || p.nombre.toLowerCase().includes(q);
      const coincideFiltro =
        filtro === "todos" ||
        (filtro === "disponibles" && p.navegable) ||
        (filtro === "proximos" && !p.navegable);
      return coincideTexto && coincideFiltro;
    });
  }, [pilares, busqueda, filtro]);

  const disponibles = pilares.filter((p) => p.navegable).length;

  function limpiarTodo() { setBusqueda(""); setFiltro("todos"); }

  return (
    <div className="home-root">
      {/* ===== Header ===== */}
      <header className="home-header">
        <div className="home-eyebrow">DATOS ABIERTOS</div>
        <div className="home-header-derecha">
          <span className="home-usuario">{usuario?.nombre || usuario?.usuario}</span>
          <button className="home-cerrar" onClick={onCerrarSesion}>CERRAR SESIÓN</button>
          <img className="home-marca" src={`${BASE}marca/gam-marca-horizontal.png`} alt="Alcaldía Gustavo A. Madero" />
        </div>
      </header>

      <main className="home-main">
        {/* ===== Título editorial ===== */}
        <div className="home-titulo-bloque">
          <h1 className="home-titulo">Pilares de monitoreo estratégico.</h1>
          <p className="home-sub">Elige un pilar para explorar su tablero de análisis territorial.</p>
        </div>

        {/* ===== Barra: buscador + filtros + conteo ===== */}
        <div className="home-barra">
          <input
            className="home-buscar"
            type="text"
            placeholder="Buscar pilar…"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
          />
          <div className="home-filtros">
            {FILTROS.map((f) => (
              <button
                key={f.clave}
                className={"home-filtro" + (filtro === f.clave ? " activo" : "")}
                onClick={() => setFiltro(f.clave)}
              >
                {f.label}
              </button>
            ))}
          </div>
          <span className="home-conteo">
            {pilares.length} PILAR{pilares.length !== 1 ? "ES" : ""} · {disponibles} DISPONIBLE{disponibles !== 1 ? "S" : ""}
          </span>
        </div>

        {/* ===== Rejilla ===== */}
        {estado === "cargando" && <div className="home-estado">Cargando pilares…</div>}
        {estado === "error" && <div className="home-estado home-estado-error">No se pudieron cargar los pilares.</div>}

        {estado === "ok" && (
          filtrados.length === 0 ? (
            <div className="home-vacio">
              <div className="home-vacio-titulo">Sin resultados</div>
              <p>Ningún pilar coincide con la búsqueda o los filtros activos.</p>
              <button className="home-vacio-btn" onClick={limpiarTodo}>Quitar búsqueda y filtros</button>
            </div>
          ) : (
            <div className="home-grid3">
              {filtrados.map((p) => (
                <TarjetaPilar key={p.id} pilar={p} onAbrir={onAbrirPilar} />
              ))}
            </div>
          )
        )}
      </main>
    </div>
  );
}

function TarjetaPilar({ pilar, onAbrir }) {
  const navegable = pilar.navegable;
  return (
    <div
      className={"home-card" + (navegable ? "" : " home-card-inactiva")}
      onClick={() => navegable && onAbrir(pilar)}
      role="button"
      tabIndex={navegable ? 0 : -1}
      onKeyDown={(e) => { if (navegable && (e.key === "Enter" || e.key === " ")) onAbrir(pilar); }}
    >
      {/* Zona visual: textura diagonal con el color del pilar */}
      <div
        className="home-card-visual"
        style={{
          backgroundColor: `${pilar.color}0D`,
          backgroundImage: `repeating-linear-gradient(45deg, ${pilar.color}14 0px, ${pilar.color}14 10px, transparent 10px, transparent 20px)`,
        }}
      >
        <span className="home-card-marca" style={{ background: pilar.color }} />
        <span className="home-card-estrella" title={navegable ? "Disponible" : "Próximamente"}>
          {navegable ? "★" : "☆"}
        </span>
      </div>
      {/* Pie: nombre + estado */}
      <div className="home-card-pie">
        <span className="home-card-nombre">{pilar.nombre}</span>
        {navegable
          ? <span className="home-card-entrar" style={{ color: pilar.color }}>Entrar →</span>
          : <span className="home-card-proximo">próximamente</span>}
      </div>
    </div>
  );
}
