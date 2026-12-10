// App.jsx — Shell del rediseño GAM (sin sidebar).
//
// Orquesta la SESIÓN (login propio, cookie httpOnly) y la NAVEGACIÓN por estado
// (sin react-router). Tras autenticar, RUTEA POR TIPO DE USUARIO (usuario.sistema):
//
//   'gestion'  → <Home> (pilares de core.pilares) → tablero del pilar
//   'campanas' → <HomeCampanas> (módulos de core.modulos_electorales) → panel del módulo
//
// Además resuelve el CONTEXTO de roles (membresías: cliente, campaña, ámbito, perfil,
// permisos) desde /auth/me y /auth/login, y propaga a los paneles.
//
// Fase 1 (contexto de campaña):
//   · Entran al tablero de Campañas quienes tengan sistema 'campanas' o una membresía de
//     campaña con permiso de consulta (coordinador / admin de cliente), aunque su
//     usuarios.sistema diga 'gestion' (así quedan los coordinadores dados de alta).
//   · contexto.campanas (core.mis_campanas) trae las campañas que puede abrir; se elige una
//     (la última usada o la primera) y se fija en campanaActiva.js, que la manda al backend
//     en 'x-campana-id'. Si tiene varias, HomeCampanas muestra el selector.
//   · Los módulos ya migrados a campaña (MODULOS_POR_CAMPANA) reciben la campaña y se
//     remontan al cambiarla. Los demás siguen igual (por ámbito) hasta migrarse.
//
// Todo dinámico desde la base: pilares, módulos y su estado navegable vienen de
// endpoints; agregar uno no requiere tocar este archivo.
import { useState, useEffect } from "react";
import Login from "./Login";
import Home from "./Home";
import { useIdentidad, esMarcaCliente, enlaceDesdeURL } from "./useIdentidad.js";
import MarcaCliente from "./MarcaCliente.jsx";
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
import PanelCaptura from "./PanelCaptura.jsx";
import AppCaptura from "./AppCaptura.jsx";
import PanelAltas from "./PanelAltas.jsx";
import PanelAdministracion from "./PanelAdministracion.jsx";
import PanelConfiguracion from "./PanelConfiguracion.jsx";
import { campanasDelTablero, campanaInicial, fijarCampana } from "./campanaActiva.js";

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

// GESTIÓN: mapea la clave del pilar a su tablero.
const TABLEROS = {
  seguridad:         PanelSeguridad,
  proteccion_civil:  PanelProteccionCivil,
  servicios_urbanos: PanelServiciosUrbanos,
};

// Módulos que trabajan por CAMPAÑA ELEGIDA (fase 1). Reciben la campaña, mandan
// 'x-campana-id' en cada petición y se remontan al cambiarla.
// 'captura' también: dentro del tablero captura en la campaña elegida (la app de campo,
// que entra por código, sigue usando la membresía del capturista).
const MODULOS_POR_CAMPANA = new Set([
  "diagnostico", "estrategia", "territorio", "digital", "mediatico",
  "control_legal", "agenda", "altas", "captura", "configuracion",
]);

// CAMPAÑAS: mapea la clave del módulo a su panel.
// Se agrega aquí cada módulo del tablero electoral conforme se construye.
const PANELES_CAMPANAS = {
  diagnostico: PanelDiagnostico,
  estrategia:  PanelEstrategia,
  mediatico:   PanelMediatico,
  control_legal: PanelControlLegal,
  agenda:      PanelAgenda,
  digital: PanelDigital,
  territorio: PanelGeoportal,
  captura: PanelCaptura,
   altas: PanelAltas,
  configuracion: PanelConfiguracion,     // fase 5f: solo se lista a quien administra la campaña
  administracion: PanelAdministracion,   // fase 5: solo superusuario (el módulo solo se lista para él)
};

// ¿La URL es la app de captura de campo? (ruta /campo o ?campo). Se evalúa una vez.
const RUTA_CAMPO = typeof window !== "undefined" &&
  (window.location.pathname.replace(/\/+$/, "").endsWith("/campo") ||
   new URLSearchParams(window.location.search).has("campo"));

export default function App() {
  // Camino paralelo: los capturistas entran por código, no por el login normal.
  // Son dos componentes para que cada uno llame siempre los mismos hooks.
  return RUTA_CAMPO ? <AppCaptura /> : <AppPlataforma />;
}

function AppPlataforma() {
  const [usuario, setUsuario] = useState(null);
  const [contexto, setContexto] = useState(null); // membresías/roles del usuario (o null)
  const [verificando, setVerificando] = useState(true);
  const [campana, setCampana] = useState(null);    // campaña elegida (de contexto.campanas)
  // Enlace de entrada del cliente (/inteli_datos/dl30-8): { cliente_id, ambito_id } para elegir su campaña.
  const [delEnlace, setDelEnlace] = useState(null);

  // Navegación por estado. 'home' o la clave de un pilar/módulo.
  const [vista, setVista] = useState("home");
  const [activo, setActivo] = useState(null); // pilar o módulo completo

  // Campañas con acceso al tablero. Tablero de Campañas: por sistema o por membresía con
  // consulta. El acceso 'total' del admin global no cuenta aquí, para que un admin de
  // Gestión siga entrando a Gestión.
  const campanas = campanasDelTablero(contexto);
  const esCampanas = !!usuario && (usuario.sistema === "campanas" || campanas.some((c) => c.alcance !== "total"));

  // Identidad gráfica: en Campañas, la del cliente de la CAMPAÑA ELEGIDA (así el
  // superusuario ve la marca del cliente que abre); sin campaña, la del usuario logueado.
  // Sin sesión, el hook cae a URL/default (lo resuelve el Login).
  const { identidad } = useIdentidad(
    !usuario ? undefined : esCampanas && campana ? { campanaId: campana.id } : { sesion: true });

  // Pestaña del navegador con el nombre visible del cliente.
  useEffect(() => {
    if (!esCampanas) return;
    const nombre = esMarcaCliente(identidad) ? identidad?.nombre_display : null;
    document.title = nombre ? `${nombre} · Tablero Electoral` : "Tablero Electoral";
  }, [esCampanas, identidad]);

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

  // Si se entró por el enlace de un cliente, se resuelve una vez a qué cliente y ámbito apunta.
  useEffect(() => {
    const enlace = enlaceDesdeURL();
    if (!enlace) return;
    fetch(`${API}/api/identidad?enlace=${encodeURIComponent(enlace)}`, { credentials: "include" })
      .then((r) => r.json())
      .then((d) => {
        const ide = d?.identidad;
        if (d?.ok && ide?.enlace && ide.cliente_id) setDelEnlace({ cliente_id: ide.cliente_id, ambito_id: ide.ambito_id });
      })
      .catch(() => { /* sin enlace: se elige la campaña como siempre */ });
  }, []);

  // Elección de la campaña inicial al cambiar la sesión (o al resolverse el enlace del cliente).
  useEffect(() => {
    const c = campanaInicial(campanasDelTablero(contexto), delEnlace);
    fijarCampana(c);
    setCampana(c);
  }, [contexto, delEnlace]);

  function cambiarCampana(id) {
    const c = campanas.find((x) => x.id === Number(id));
    if (!c) return;
    fijarCampana(c);
    setCampana(c);
  }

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
    fijarCampana(null);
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

  // Home según el sistema del usuario.
  if (vista === "home") {
    return esCampanas
      ? <HomeCampanas usuario={usuario} contexto={contexto} onAbrirModulo={abrir} onCerrarSesion={cerrarSesion}
          campanas={campanas} campana={campana} onCambiarCampana={cambiarCampana} identidad={identidad} />
      : <Home usuario={usuario} onAbrirPilar={abrir} onCerrarSesion={cerrarSesion} />;
  }

  // Vista de detalle: resuelve el componente por la clave, según el sistema.
  const Detalle = activo
    ? (esCampanas ? PANELES_CAMPANAS[activo.clave] : TABLEROS[activo.clave])
    : null;

  const porCampana = esCampanas && MODULOS_POR_CAMPANA.has(activo?.clave);

  const etiquetaVacia = esCampanas
    ? "Este módulo aún no tiene panel disponible."
    : "Este pilar aún no tiene tablero disponible.";

  return (
    <div className="app-tablero">
      <TableroHeader
        item={activo}
        usuario={usuario}
        identidad={esCampanas ? identidad : null}
        campana={porCampana ? campana : null}
        onInicio={irHome}
        onCerrarSesion={cerrarSesion}
      />
      <div className="app-tablero-cuerpo">
        {!Detalle
          ? <div className="app-vacio">{etiquetaVacia}</div>
          : porCampana && !campana
            ? <div className="app-vacio">Tu usuario no tiene una campaña con acceso a este módulo.</div>
            : porCampana
              ? <Detalle key={campana.id} campana={campana} campanaId={campana.id} ambitoId={campana.ambito.id}
                         municipioId={campana.ambito.id} usuario={usuario} contexto={contexto} />
              : <Detalle municipioId={usuario.municipio_id} usuario={usuario} contexto={contexto} />}
      </div>
    </div>
  );
}

// Barra superior del tablero: marca del cliente (logo y nombre visible, de Administración →
// Identidad gráfica) + migas de pan + aviso de campaña archivada + usuario + cerrar sesión.
function TableroHeader({ item, usuario, identidad, campana, onInicio, onCerrarSesion }) {
  return (
    <header className="app-topbar">
      <div className="app-topbar-izq">
        <MarcaCliente identidad={identidad} clase="app-marca" />
        <nav className="app-migas">
          <button className="app-miga-link" onClick={onInicio}>INICIO</button>
          <span className="app-miga-sep">/</span>
          <span className="app-miga-actual">{(item?.nombre || "").toUpperCase()}</span>
          {campana && <span className="app-miga-campana">· {campana.nombre}</span>}
          {campana?.solo_lectura && (
            <span className="app-solo-lectura" title="La campaña está archivada: se puede consultar, pero nadie captura ni edita.">
              Archivada · solo lectura
            </span>
          )}
        </nav>
      </div>
      <div className="app-topbar-derecha">
        <span className="app-usuario">{usuario?.nombre || usuario?.usuario}</span>
        <button className="app-cerrar" onClick={onCerrarSesion}>CERRAR SESIÓN</button>
      </div>
    </header>
  );
}
