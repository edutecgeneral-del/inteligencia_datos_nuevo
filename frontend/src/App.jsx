// App.jsx — Shell del rediseño GAM (sin sidebar).
//
// Orquesta dos cosas: la SESIÓN (login propio, cookie httpOnly) y la NAVEGACIÓN
// por estado (no hay react-router). El flujo es:
//
//   cargar → verifica /api/auth/me
//     sin sesión  → <Login>
//     con sesión  → <Home> (tarjetas de pilares desde core.pilares)
//                     ↳ clic en pilar implementado → su tablero
//
// Los pilares y su estado (navegable o no) vienen de la base vía /api/pilares:
// agregar un pilar nuevo no requiere tocar este archivo.
import { useState, useEffect } from "react";
import Login from "./Login";
import Home from "./Home";
import PanelSeguridad from "./PanelSeguridad";
import PanelProteccionCivil from "./PanelProteccionCivil";
import PanelServiciosUrbanos from "./PanelServiciosUrbanos";
import "./identidad.css";

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

// Mapea la clave del pilar (de la base) a su componente de tablero.
// Cuando un pilar nuevo tenga tablero, se agrega aquí su clave -> componente.
const TABLEROS = {
  seguridad:        PanelSeguridad,
  proteccion_civil: PanelProteccionCivil,
  servicios_urbanos: PanelServiciosUrbanos,
};

export default function App() {
  const [usuario, setUsuario] = useState(null);
  const [verificando, setVerificando] = useState(true);

  // Navegación: qué se está viendo. 'home' o la clave de un pilar.
  const [vista, setVista] = useState("home");
  const [pilarActivo, setPilarActivo] = useState(null); // objeto pilar completo

  // Al cargar, ¿hay sesión válida? (la cookie viaja sola con credentials:include)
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
    setPilarActivo(null);
  }

  function abrirPilar(pilar) {
    // Solo navegan los pilares con tablero implementado.
    if (!pilar?.navegable) return;
    setPilarActivo(pilar);
    setVista(pilar.clave);
  }

  function irHome() {
    setVista("home");
    setPilarActivo(null);
  }

  // ---- render ----

  if (verificando) {
    return <div className="app-cargando">Verificando sesión…</div>;
  }

  if (!usuario) {
    return <Login onLogin={setUsuario} />;
  }

  if (vista === "home") {
    return <Home usuario={usuario} onAbrirPilar={abrirPilar} onCerrarSesion={cerrarSesion} />;
  }

  // Vista de tablero: resuelve el componente por la clave del pilar activo.
  const Tablero = pilarActivo ? TABLEROS[pilarActivo.clave] : null;

  return (
    <div className="app-tablero">
      <TableroHeader
        pilar={pilarActivo}
        usuario={usuario}
        onInicio={irHome}
        onCerrarSesion={cerrarSesion}
      />
      <div className="app-tablero-cuerpo">
        {Tablero
          ? <Tablero municipioId={usuario.municipio_id} />
          : <div className="app-vacio">Este pilar aún no tiene tablero disponible.</div>}
      </div>
    </div>
  );
}

// Barra superior del tablero: migas de pan + usuario + cerrar sesión.
// Reemplaza al sidebar del shell anterior.
function TableroHeader({ pilar, usuario, onInicio, onCerrarSesion }) {
  return (
    <header className="app-topbar">
      <nav className="app-migas">
        <button className="app-miga-link" onClick={onInicio}>INICIO</button>
        <span className="app-miga-sep">/</span>
        <span className="app-miga-actual">{(pilar?.nombre || "").toUpperCase()}</span>
      </nav>
      <div className="app-topbar-derecha">
        <span className="app-usuario">{usuario?.nombre || usuario?.usuario}</span>
        <button className="app-cerrar" onClick={onCerrarSesion}>CERRAR SESIÓN</button>
      </div>
    </header>
  );
}
