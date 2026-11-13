import { useState, useEffect } from "react";
import "./EditorTarjeta.css";

import { opcionesCampana } from "./campanaActiva.js";
/*
 * EditorTarjeta — panel de detalle editable (documento §1.2).
 * Se abre al pulsar "Editar" en una tarjeta. Formulario GENÉRICO: se arma
 * leyendo tarjeta.campos (esquema desde la base), no hay un form por tarjeta.
 *
 * Tipos de campo soportados: texto, textarea, lema (con contador de palabras),
 * lista (una por línea), color, opcion (select). Guarda vía PUT /api/estrategia/:clave,
 * que registra la versión en el historial.
 *
 * Panel de evidencia del Diagnóstico (40%) y el historial visual: Capa 3.
 */

const API = import.meta.env.VITE_API_URL || "http://localhost:3001";

export default function EditorTarjeta({ tarjeta, municipioId, onCerrar, onGuardado }) {
  const campos = tarjeta.campos || [];
  const [valores, setValores] = useState({});
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  // Inicializa el formulario con el contenido existente de la tarjeta.
  // Robusto ante valores que son objetos o listas de objetos (los deja como
  // "complejos", no los rompe en [object Object]).
  useEffect(() => {
    const inicial = {};
    for (const campo of campos) {
      const v = tarjeta.contenido?.[campo.clave];
      if (campo.tipo === "lista") {
        if (Array.isArray(v)) {
          // Lista de textos → una por línea. Lista de objetos → no editable aquí.
          inicial[campo.clave] = v.every((x) => typeof x === "string")
            ? v.join("\n")
            : v;                       // se conserva tal cual; se marca complejo abajo
        } else {
          inicial[campo.clave] = v || "";
        }
      } else {
        // Un objeto/arreglo en un campo simple no es editable como texto.
        inicial[campo.clave] = (v != null && typeof v === "object") ? v : (v ?? "");
      }
    }
    setValores(inicial);
  }, [tarjeta]);

  // ¿El valor de un campo es "complejo" (objeto o lista de objetos)?
  // Esos campos tienen editor especializado (pendiente); el genérico no los toca.
  function esComplejo(valor) {
    if (Array.isArray(valor)) return valor.some((x) => x != null && typeof x === "object");
    return valor != null && typeof valor === "object";
  }

  function setCampo(clave, valor) {
    setValores((prev) => ({ ...prev, [clave]: valor }));
  }

  // Arma el contenido jsonb a partir de los valores del formulario.
  // Un campo con solo espacios cuenta como vacío (se hace trim antes de decidir).
  // Los campos complejos (objetos / listas de objetos) se preservan tal cual —
  // no se aplanan ni se pierden; se editan en su vista especializada.
  function construirContenido() {
    const out = {};
    // 1) Conserva claves del contenido original que el editor genérico no toca:
    //    _semilla y cualquier dato que no esté en el esquema de campos.
    const clavesEsquema = new Set(campos.map((c) => c.clave));
    for (const [k, v] of Object.entries(tarjeta.contenido || {})) {
      if (k === "_semilla" || !clavesEsquema.has(k)) out[k] = v;
    }
    // 2) Aplica los campos del formulario.
    for (const campo of campos) {
      const bruto = valores[campo.clave];
      if (bruto == null) continue;
      if (esComplejo(bruto)) {
        // Campo complejo: se preserva su valor original sin modificar.
        out[campo.clave] = bruto;
      } else if (campo.tipo === "lista") {
        const items = String(bruto).split("\n").map((s) => s.trim()).filter(Boolean);
        if (items.length) out[campo.clave] = items;
      } else {
        const v = String(bruto).trim();
        if (v !== "") out[campo.clave] = v;
      }
    }
    return out;
  }

  async function guardar() {
    setGuardando(true); setError(null);
    try {
      const r = await fetch(`${API}/api/estrategia/${tarjeta.clave}`, opcionesCampana({
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ municipio: municipioId, contenido: construirContenido() }),
      }));
      const d = await r.json();
      if (!r.ok || !d.ok) throw new Error(d.error || `HTTP ${r.status}`);
      onGuardado();
    } catch (e) {
      setError(e.message);
      setGuardando(false);
    }
  }

  return (
    <div className="ed-overlay" onClick={onCerrar}>
      <div className="ed-panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Editar ${tarjeta.nombre}`}>
        {/* Encabezado */}
        <div className="ed-head">
          <div>
            <div className="ed-eyebrow">EDITAR TARJETA</div>
            <h2 className="ed-titulo">{tarjeta.nombre}</h2>
          </div>
          <button className="ed-cerrar" onClick={onCerrar} aria-label="Cerrar">✕</button>
        </div>

        <p className="ed-desc">{tarjeta.descripcion}</p>

        {/* Formulario genérico (60% en el diseño; aquí ocupa el panel hasta que
            la Capa 3 agregue el panel de evidencia al 40%). */}
        <div className="ed-form">
          {campos.length === 0 && (
            <div className="ed-sin-campos">Esta tarjeta aún no tiene campos configurados.</div>
          )}
          {campos.map((campo) => (
            <CampoEditor
              key={campo.clave}
              campo={campo}
              valor={valores[campo.clave] ?? ""}
              complejo={esComplejo(valores[campo.clave])}
              onChange={(v) => setCampo(campo.clave, v)}
            />
          ))}
        </div>

        {error && <div className="ed-error">No se pudo guardar: {error}</div>}

        {/* Pie */}
        <div className="ed-pie">
          <button className="ed-btn-cancelar" onClick={onCerrar} disabled={guardando}>Cancelar</button>
          <button className="ed-btn-guardar" onClick={guardar} disabled={guardando}>
            {guardando ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </div>
    </div>
  );
}

function CampoEditor({ campo, valor, complejo, onChange }) {
  const { tipo, etiqueta, ayuda, opciones, max_palabras } = campo;

  // Campo con datos estructurados (objetos): no se edita con el form genérico.
  // Se muestra un aviso; su edición vendrá en la vista especializada (Grupo B).
  if (complejo) {
    const n = Array.isArray(valor) ? valor.length : null;
    return (
      <div className="ed-campo">
        <label className="ed-label">{etiqueta}</label>
        <div className="ed-complejo">
          {n != null ? `${n} elemento${n !== 1 ? "s" : ""} definido${n !== 1 ? "s" : ""}.` : "Contenido estructurado."}{" "}
          Se edita en su vista especializada.
        </div>
      </div>
    );
  }

  const palabras = tipo === "lema" ? String(valor).trim().split(/\s+/).filter(Boolean).length : 0;
  const excede = max_palabras && palabras > max_palabras;

  return (
    <div className="ed-campo">
      <label className="ed-label">
        {etiqueta}
        {tipo === "lema" && (
          <span className={"ed-contador " + (excede ? "ed-contador-mal" : "")}>
            {palabras}/{max_palabras} palabras
          </span>
        )}
      </label>

      {tipo === "textarea" && (
        <textarea className="ed-textarea" rows={3} value={valor} onChange={(e) => onChange(e.target.value)} placeholder={ayuda || ""} />
      )}
      {tipo === "lema" && (
        <input className={"ed-input ed-input-lema " + (excede ? "ed-input-mal" : "")} value={valor} onChange={(e) => onChange(e.target.value)} placeholder={ayuda || ""} />
      )}
      {tipo === "texto" && (
        <input className="ed-input" value={valor} onChange={(e) => onChange(e.target.value)} placeholder={ayuda || ""} />
      )}
      {tipo === "lista" && (
        <textarea className="ed-textarea" rows={4} value={valor} onChange={(e) => onChange(e.target.value)} placeholder={ayuda || "Una por línea"} />
      )}
      {tipo === "color" && (
        <div className="ed-color-fila">
          <input type="color" className="ed-color" value={valor || "#9D1C2E"} onChange={(e) => onChange(e.target.value)} />
          <input className="ed-input ed-color-hex" value={valor} onChange={(e) => onChange(e.target.value)} placeholder="#RRGGBB" />
        </div>
      )}
      {tipo === "opcion" && (
        <select className="ed-select" value={valor} onChange={(e) => onChange(e.target.value)}>
          <option value="">— Selecciona —</option>
          {(opciones || []).map((op) => <option key={op} value={op}>{op}</option>)}
        </select>
      )}

      {ayuda && tipo !== "lema" && <div className="ed-ayuda">{ayuda}</div>}
    </div>
  );
}
