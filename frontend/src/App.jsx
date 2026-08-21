// App.jsx — Shell del rediseño GAM (sin sidebar).
//
// Orquesta la SESIÓN (login propio, cookie httpOnly) y la NAVEGACIÓN por estado
// (sin react-router). Tras autenticar, RUTEA POR TIPO DE USUARIO (usuario.sistema):
//
//   'gestion'  → <Home> (pilares de core.pilares) → tablero del pilar
//   'campanas' → <HomeCampanas> (módulos de core.modulos_electorales) → panel del módulo
//
// Todo dinámico desde la base: pilares, módulos y su estado navegable vienen de
// endpoints; agregar uno no requiere tocar este archivo.
import { useState, useEffect } from "react";
import Login from "./Login";
import Home from "./Home";
import HomeCampanas from "./HomeCampanas";
import PanelSeguridad from "./PanelSeguridad";
import PanelProteccionCivil from "./PanelProteccionCivil";
import PanelServiciosUrbanos from "./PanelServiciosUrbanos";
import "./identidad.css";
import PanelDiagnostico from "./PanelDiagnostico";
import PanelEstrategia from "./PanelEstrategia";
import PanelDigital from "./PanelDigital"
import PanelGeoportal from "./PanelGeoportal.jsx";
import PanelTerritorio from "./PanelTerritorio.jsx";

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
  digital: PanelDigital,
  // territorio: PanelTerritorio,
  territorio: PanelGeoportal,
};

export default function App() {
  const [usuario, setUsuario] = useState(null);
  const [verificando, setVerificando] = useState(true);

  // Navegación por estado. 'home' o la clave de un pilar/módulo.
  const [vista, setVista] = useState("home");
  const [activo, setActivo] = useState(null); // pilar o módulo completo

  useEffect(() => {
    fetch(`${API}/api/auth/me`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => setUsuario(d.ok ? d.usuario : null))
      .catch(() => setUsuario(null))
      .finally(() => setVerificando(false));
  }, []);

  async function cerrarSesion() {
    try {
      await fetch(`${API}/api/auth/logout`, { method: "POST", credentials: "include" });
    } catch { /* aunque falle la red, limpiamos el estado local */ }
    setUsuario(null);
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
    return <Login onLogin={setUsuario} />;
  }

  const esCampanas = usuario.sistema === "campanas";

  // Home según el sistema del usuario.
  if (vista === "home") {
    return esCampanas
      ? <HomeCampanas usuario={usuario} onAbrirModulo={abrir} onCerrarSesion={cerrarSesion} />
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
          ? <Detalle municipioId={usuario.municipio_id} usuario={usuario} />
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
