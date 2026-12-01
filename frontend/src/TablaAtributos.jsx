// TablaAtributos.jsx — VENTANA FLOTANTE de atributos de la capa dominante (respeta filtros).
// Movible (arrastrando la barra), minimizable, cerrable, con descarga CSV (UTF-8 + BOM).
// Flota sobre el mapa: no altera el layout ni los paneles laterales.
import { useMemo, useRef, useState, useCallback, useEffect } from "react";

const OCULTAS = new Set(["uts", "zonas", "color", "seccion_id", "ut_id", "id",
  "brecha_min", "brecha_max", "geom",
  "efectivo_cat", "efectivo", "es_contacto", "filas", "sin_datos", "abiertas"]);

const ETIQUETAS = {
  seccion: "Sección", casilla: "Casilla", capturista: "Brigadista", estatus: "Estatus",
  clase: "Clase", valido: "Válido", lista_nominal: "Lista nominal", participacion: "Participación",
  brecha_participacion: "Brecha", margen: "Margen", clasificacion: "Tipo de votante",
  distrito_f: "Distrito federal", distrito_l: "Distrito local", nombre: "Nombre",
  familia: "Familia", tipo: "Tipo", ubicacion: "Ubicación", domicilio: "Domicilio",
  actividad: "Actividad", actividad_nombre: "Actividad", cantidad: "Cantidad", fecha: "Fecha",
  lider_brigada: "Líder de brigada", colonia: "Colonia", ut_nombres: "Colonia(s)",
  audiencia_edad: "Audiencia", padron: "Padrón", urna: "Urna", n_fotos: "Fotos",
  vocero: "Vocero", motivo_na: "Motivo (no abrió)", motivo_na_otro: "Motivo (otro)",
  duracion_ideal: "Duración ideal", tiempo: "Tiempo diálogo (min)", conoce: "Conoce candidato",
  opinion: "Opinión", grupo_etario: "Grupo etario", es_contacto: "Es contacto",
  brigadista: "Brigadista", coordinador: "Coordinador", num_brigada: "N° brigada",
  resultado: "Resultado", abrio: "Abrió", efectivo: "Efectivo",
  n: "Respuestas", promedio: "Promedio", valor: "Valor", dominante: "Más frecuente", pocos_datos: "Pocos datos",
  respuestas_abiertas: "Respuestas abiertas",
};
const etiqueta = (k) => ETIQUETAS[k] || (k.charAt(0).toUpperCase() + k.slice(1).replace(/_/g, " "));

// Valores con clave interna que se muestran legibles (no como "no_sabe" o "bodega_o_comercio").
const VALORES = {
  opinion: {
    positiva: "Positiva", regular: "Regular", negativa: "Negativa", no_sabe: "No sabe",
  },
  motivo_na: {
    domicilio_habitado_sin_respuesta: "Domicilio habitado, sin respuesta",
    bodega_o_comercio: "Es bodega o comercio",
    acceso_restringido: "Acceso restringido",
    abandonada_deshabitada: "Casa abandonada / deshabitada",
    punto_rojo_inseguridad: "Punto rojo / inseguridad",
    otro: "Otro",
  },
  resultado: {
    no_abrio: "No abrió", rechazado: "Rechazó", cancelado: "Cancelado", efectivo: "Efectivo",
  },
  grupo_etario: { jovenes: "Jóvenes", adultos: "Adultos", mayores: "Mayores" },
};

// celda con traducción de valores por columna.
function celda(v, col) {
  if (v == null || v === "") return "—";
  if (col && VALORES[col] && VALORES[col][v] != null) return VALORES[col][v];
  if (typeof v === "boolean") return v ? "Sí" : "No";
  if (typeof v === "number") return Number.isInteger(v) ? v.toLocaleString("es-MX") : v.toFixed(1);
  return String(v);
}
function csvVal(v, col) {
  if (v == null) return "";
  let s;
  if (col && VALORES[col] && VALORES[col][v] != null) s = VALORES[col][v];
  else s = typeof v === "boolean" ? (v ? "Sí" : "No") : String(v);
  if (/[",\n;]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}

export default function TablaAtributos({ capa, filas = [], onCerrar }) {
  const [min, setMin] = useState(false);
  const [pos, setPos] = useState({ x: 120, y: 90 });
  const [tam, setTam] = useState({ w: Math.min(720, Math.round(window.innerWidth * 0.78)), h: Math.round(window.innerHeight * 0.55) });
  const arrastre = useRef(null);
  const resize = useRef(null);

  const columnas = useMemo(() => {
    if (!filas.length) return [];
    const claves = [];
    for (const k of Object.keys(filas[0])) {
      if (OCULTAS.has(k)) continue;
      if (filas.some((f) => f[k] != null && f[k] !== "")) claves.push(k);
    }
    return claves;
  }, [filas]);

  const onDown = useCallback((e) => {
    arrastre.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y };
    e.preventDefault();
  }, [pos]);
  useEffect(() => {
    const mv = (e) => {
      if (arrastre.current) {
        const nx = Math.max(0, Math.min(window.innerWidth - 260, e.clientX - arrastre.current.dx));
        const ny = Math.max(0, Math.min(window.innerHeight - 80, e.clientY - arrastre.current.dy));
        setPos({ x: nx, y: ny });
      } else if (resize.current) {
        const nw = Math.max(320, Math.min(window.innerWidth - pos.x - 8, resize.current.w + (e.clientX - resize.current.x)));
        const nh = Math.max(160, Math.min(window.innerHeight - pos.y - 8, resize.current.h + (e.clientY - resize.current.y)));
        setTam({ w: nw, h: nh });
      }
    };
    const up = () => { arrastre.current = null; resize.current = null; };
    window.addEventListener("mousemove", mv);
    window.addEventListener("mouseup", up);
    return () => { window.removeEventListener("mousemove", mv); window.removeEventListener("mouseup", up); };
  }, [pos]);

  const onResizeDown = useCallback((e) => {
    resize.current = { x: e.clientX, y: e.clientY, w: tam.w, h: tam.h };
    e.preventDefault(); e.stopPropagation();
  }, [tam]);

  // Expandir a casi toda la ventana / restaurar.
  const [expandida, setExpandida] = useState(false);
  const toggleExpandir = () => {
    if (expandida) { setExpandida(false); }
    else {
      setExpandida(true);
      setPos({ x: 20, y: 20 });
      setTam({ w: window.innerWidth - 40, h: window.innerHeight - 40 });
    }
  };

  const descargarCSV = () => {
    const head = columnas.map((c) => csvVal(etiqueta(c))).join(",");
    const cuerpo = filas.map((f) => columnas.map((c) => csvVal(f[c], c)).join(",")).join("\r\n");
    const blob = new Blob(["\uFEFF" + head + "\r\n" + cuerpo], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = `${(capa?.id || "capa")}_datos.csv`; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className={"tabla-win" + (min ? " min" : "")}
      style={{ left: pos.x, top: pos.y, width: min ? undefined : tam.w, height: min ? undefined : tam.h }}>
      <div className="tabla-barra" onMouseDown={onDown}>
        <div className="tabla-titulo">
          <span className="tabla-grip">⠿</span>
          <b>{capa?.nombre || "Tabla de datos"}</b>
          <span className="tabla-n">{filas.length.toLocaleString("es-MX")} registros</span>
        </div>
        <div className="tabla-acciones">
          <button className="tabla-btn" onClick={descargarCSV} disabled={!filas.length} title="Descargar CSV">⬇ CSV</button>
          <button className="tabla-ico" onClick={toggleExpandir} title={expandida ? "Restaurar" : "Expandir"}>▢</button>
          <button className="tabla-ico" onClick={() => setMin((v) => !v)} title={min ? "Restaurar" : "Minimizar"}>{min ? "▣" : "—"}</button>
          <button className="tabla-ico" onClick={onCerrar} title="Cerrar">✕</button>
        </div>
      </div>

      {!min && (
        <div className="tabla-scroll">
          {filas.length === 0 ? (
            <div className="tabla-vacio">No hay registros con los filtros actuales.</div>
          ) : (
            <table className="tabla-datos">
              <thead><tr>{columnas.map((c) => <th key={c}>{etiqueta(c)}</th>)}</tr></thead>
              <tbody>
                {filas.map((f, i) => (
                  <tr key={i}>{columnas.map((c) => <td key={c}>{celda(f[c], c)}</td>)}</tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {!min && <div className="tabla-resize" onMouseDown={onResizeDown} title="Arrastra para redimensionar" />}
    </div>
  );
}
