// App.jsx — Shell del rediseño GAM (sin sidebar).
//
// Orquesta la SESIÓN (login propio, cookie httpOnly) y la NAVEGACIÓN por estado
// (sin react-router). Tras autenticar, RUTEA POR TIPO DE USUARIO (usuario.sistema):
//
//   'gestion'  → <Home> (pilares de core.pilares) → tablero del pilar
//   'campanas' → <HomeCampanas> (módulos de core.modulos_electorales) → panel del módulo
//
// Además resuelve el CONTEXTO de roles (membresías: cliente, campaña, ámbito, perfil,
// permisos) desde /auth/me y /auth/login. Hoy se propaga a los paneles; el enrutamiento
// por rol y el selector de campaña se activan cuando existan las pantallas de captura y
// usuarios con membresías. Mientras tanto, el ruteo por 'sistema' sigue igual (compat).
//
// Todo dinámico desde la base: pilares, módulos y su estado navegable vienen de
// endpoints; agregar uno no requiere tocar este archivo.
import { useState, useEffect } from "react";
import Login from "./Login";
import Home from "./Home";
import { useIdentidad } from "./useIdentidad.js";
import HomeCampanas from "./HomeCampanas";
import PanelSeguridad from "./PanelSeguridad";
import PanelProteccionCivil from "./PanelProteccionCivil";
import PanelServiciosUrbanos from "./PanelServiciosUrbanos";
import "./identidad.css";
import PanelDiagnostico from "./PanelDiagnostico";
import PanelEstrategia from "./PanelEstrategia";
import PanelDigital from "./PanelDigital"
import PanelMediatico from "./PanelMediatico.jsx";
import PanelControlLegal from "./PanelControlLegal.jsx";
import PanelAgenda from "./PanelAgenda.jsx";
import PanelGeoportal from "./PanelGeoportal.jsx";
import PanelTerritorio from "./PanelTerritorio.jsx";
import PanelCaptura from "./PanelCaptura.jsx";
import AppCaptura from "./AppCaptura.jsx";
import PanelAltas from "./PanelAltas.jsx";

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

// GESTIÓN: mapea la clave del pilar a su tablero.
const TABLEROS = {
  seguridad:         PanelSeguridad,
  proteccion_civil:  PanelProteccionCivil,
  servicios_urbanos: PanelServiciosUrbanos,
};

// CAMPAÑAS: mapea la clave del módulo a su panel.
// Se agrega aquí cada módulo del tablero electoral conforme se construye.
const PANELES_CAMPANAS = {
  diagnostico: PanelDiagnostico,
  estrategia:  PanelEstrategia,
  mediatico:   PanelMediatico,
  control_legal: PanelControlLegal,
  agenda:      PanelAgenda,
  digital: PanelDigital,
  // territorio: PanelTerritorio,
  territorio: PanelGeoportal,
  captura: PanelCaptura,
   altas: PanelAltas,
};

// ¿La URL es la app de captura de campo? (ruta /campo o ?campo). Se evalúa una vez.
const RUTA_CAMPO = typeof window !== "undefined" &&
  (window.location.pathname.replace(/\/+$/, "").endsWith("/campo") ||
   new URLSearchParams(window.location.search).has("campo"));

export default function App() {
  // Camino paralelo: los capturistas entran por código, no por el login normal.
  if (RUTA_CAMPO) return <AppCaptura />;

  const [usuario, setUsuario] = useState(null);
  const [contexto, setContexto] = useState(null); // membresías/roles del usuario (o null)
  const [verificando, setVerificando] = useState(true);

  // Navegación por estado. 'home' o la clave de un pilar/módulo.
  const [vista, setVista] = useState("home");
  const [activo, setActivo] = useState(null); // pilar o módulo completo

  // Identidad gráfica: mientras hay sesión, se resuelve por el usuario logueado
  // (su cliente) para mantener la marca (p. ej. Morena) en todo el sistema, sin
  // depender del ?cliente= de la URL. Sin sesión, el hook cae a URL/default.
  useIdentidad(usuario ? { sesion: true } : undefined);

  useEffect(() => {
    fetch(`${API}/api/auth/me`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        if (d.ok) { setUsuario(d.usuario); setContexto(d.contexto ?? null); }
        else { setUsuario(null); setContexto(null); }
      })
      .catch(() => { setUsuario(null); setContexto(null); })
      .finally(() => setVerificando(false));
  }, []);

  function alIniciarSesion(u, ctx) {
    setUsuario(u);
    setContexto(ctx ?? null);
  }

  async function cerrarSesion() {
    try {
      await fetch(`${API}/api/auth/logout`, { method: "POST", credentials: "include" });
    } catch { /* aunque falle la red, limpiamos el estado local */ }
    setUsuario(null);
    setContexto(null);
    setVista("home");
    setActivo(null);
  }

  function abrir(item) {
    // Solo navegan los que tienen panel/tablero implementado (navegable).
    if (!item?.navegable) return;
    setActivo(item);
    setVista(item.clave);
  }

  function irHome() {
    setVista("home");
    setActivo(null);
  }

  // ---- render ----

  if (verificando) {
    return <div className="app-cargando">Verificando sesión…</div>;
  }

  if (!usuario) {
    return <Login onLogin={alIniciarSesion} />;
  }

  const esCampanas = usuario.sistema === "campanas";

  // Home según el sistema del usuario.
  if (vista === "home") {
    return esCampanas
      ? <HomeCampanas usuario={usuario} contexto={contexto} onAbrirModulo={abrir} onCerrarSesion={cerrarSesion} />
      : <Home usuario={usuario} onAbrirPilar={abrir} onCerrarSesion={cerrarSesion} />;
  }

  // Vista de detalle: resuelve el componente por la clave, según el sistema.
  const Detalle = activo
    ? (esCampanas ? PANELES_CAMPANAS[activo.clave] : TABLEROS[activo.clave])
    : null;

  const etiquetaVacia = esCampanas
    ? "Este módulo aún no tiene panel disponible."
    : "Este pilar aún no tiene tablero disponible.";

  return (
    <div className="app-tablero">
      <TableroHeader
        item={activo}
        usuario={usuario}
        onInicio={irHome}
        onCerrarSesion={cerrarSesion}
      />
      <div className="app-tablero-cuerpo">
        {Detalle
          ? <Detalle municipioId={usuario.municipio_id} usuario={usuario} contexto={contexto} />
          : <div className="app-vacio">{etiquetaVacia}</div>}
      </div>
    </div>
  );
}

// Barra superior del tablero: migas de pan + usuario + cerrar sesión.
function TableroHeader({ item, usuario, onInicio, onCerrarSesion }) {
  return (
    <header className="app-topbar">
      <nav className="app-migas">
        <button className="app-miga-link" onClick={onInicio}>INICIO</button>
        <span className="app-miga-sep">/</span>
        <span className="app-miga-actual">{(item?.nombre || "").toUpperCase()}</span>
      </nav>
      <div className="app-topbar-derecha">
        <span className="app-usuario">{usuario?.nombre || usuario?.usuario}</span>
        <button className="app-cerrar" onClick={onCerrarSesion}>CERRAR SESIÓN</button>
      </div>
    </header>
  );
}
