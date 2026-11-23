// CargaMasivaCSV.jsx — subir CSV de capturistas, ver errores por fila, descargar accesos (código para capturistas; usuario y contraseña para coordinadores y administradores).
// Modo estricto: si hay errores, no se da de alta nada; se listan todos para corregir.
import { useState } from "react";

const API = (import.meta.env.VITE_API_URL || "http://localhost:3001") + "/api";

export default function CargaMasivaCSV({ campanaId, onAltas }) {
  const [texto, setTexto] = useState("");
  const [nombreArchivo, setNombreArchivo] = useState("");
  const [procesando, setProcesando] = useState(false);
  const [errores, setErrores] = useState(null);
  const [validacion, setValidacion] = useState(null); // { total, resumen } tras validar OK
  const [resultado, setResultado] = useState(null);    // tras dar de alta
  const cabecera = campanaId != null ? { "x-campana-id": String(campanaId) } : {};

  const leerArchivo = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    setNombreArchivo(f.name);
    setErrores(null); setResultado(null); setValidacion(null); // nuevo archivo → re-validar
    const fr = new FileReader();
    fr.onload = () => {
      const bytes = new Uint8Array(fr.result);
      let txt = new TextDecoder("utf-8").decode(bytes);
      if (txt.includes("\uFFFD")) {
        try { txt = new TextDecoder("windows-1252").decode(bytes); } catch {}
      }
      setTexto(txt);
    };
    fr.readAsArrayBuffer(f);
  };

  // Paso 1: validar sin dar de alta.
  const validar = async () => {
    if (!texto.trim() || procesando) return;
    setProcesando(true); setErrores(null); setValidacion(null); setResultado(null);
    try {
      const r = await fetch(`${API}/alta-csv`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", ...cabecera },
        body: JSON.stringify({ csv: texto, solo_validar: true }),
      });
      const d = await r.json();
      if (d.ok && d.validado) setValidacion(d);
      else if (d.errores) setErrores(d.errores);
      else setErrores([d.error || "Error al validar"]);
    } catch {
      setErrores(["No se pudo conectar con el servidor"]);
    } finally {
      setProcesando(false);
    }
  };

  // Paso 2: dar de alta (solo tras validar OK).
  const darDeAlta = async () => {
    if (!validacion || procesando) return;
    setProcesando(true); setErrores(null);
    try {
      const r = await fetch(`${API}/alta-csv`, {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json", ...cabecera },
        body: JSON.stringify({ csv: texto }),
      });
      const d = await r.json();
      if (d.ok) { setResultado(d); setValidacion(null); onAltas?.(); }
      else if (d.errores) { setErrores(d.errores); setValidacion(null); }
      else setErrores([d.error || "Error al dar de alta"]);
    } catch {
      setErrores(["No se pudo conectar con el servidor"]);
    } finally {
      setProcesando(false);
    }
  };

  const descargarCodigos = () => {
    const blob = new Blob(["\uFEFF" + resultado.csv_codigos], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "accesos-altas.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  const plantilla = () => {
    // Columnas del modelo: Rol en vez de Perfil. BOM (\uFEFF) para que Excel
    // reconozca UTF-8 y muestre bien los acentos.
    const cols = "\uFEFF" +
      "Nombre,Apellido paterno,Apellido materno,Teléfono,Correo,Rol,Secciones,Coordinador,Casillas\n" +
      "María,García,Ruiz,5511111111,,capturista,\"349-352\",,\n" +
      "Juan,Hernández,López,5522222222,juan@ejemplo.mx,capturista,\"349,360-365\",,\n" +
      "Luisa,Pérez,Soto,5544444444,,capturista,,,349-B\n" +
      "Pedro,Ramírez,,5555555555,,capturista,,,\"349-B; 349-C1; 350\"\n" +
      "Ana,Martínez,,5533333333,,coordinador,,,\n";
    const blob = new Blob([cols], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "plantilla-capturistas.csv"; a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="csv">
      <div className="csv-intro">
        <p>Sube un archivo CSV con tus capturistas. El sistema valida todo antes de dar de alta:
          si hay errores, te los muestra para corregir y no registra nada hasta que el archivo esté limpio.</p>
        <p className="csv-intro-nota">Columna <b>Casillas</b> (opcional, solo capturistas): las que representa el día
          de la jornada. Una casilla (ej. <code>349-B</code>) = representante de casilla; varias
          (ej. <code>349-B; 349-C1</code>) o una sección completa (<code>350</code>) = representante general.</p>
        <button className="csv-plantilla" onClick={plantilla}>↓ Descargar plantilla</button>
      </div>

      <label className="csv-drop">
        <input type="file" accept=".csv,text/csv" onChange={leerArchivo} hidden />
        <span className="csv-drop-icono">📄</span>
        <span className="csv-drop-texto">{nombreArchivo || "Elegir archivo CSV…"}</span>
      </label>

      {texto && !resultado && (
        <div className="csv-botones">
          <button className="csv-validar" onClick={validar} disabled={procesando}>
            {procesando && !validacion ? "Validando…" : "1. Validar archivo"}
          </button>
          <button className="csv-procesar" onClick={darDeAlta} disabled={!validacion || procesando}>
            {procesando && validacion ? "Dando de alta…" : "2. Dar de alta"}
          </button>
        </div>
      )}

      {validacion && (
        <div className="csv-validado">
          <b>✓ Archivo válido</b> — {validacion.total} registros listos
          {validacion.resumen?.length > 0 && (
            <span className="csv-validado-det">
              {" "}({validacion.resumen.map((r) => `${r.n} ${r.rol}`).join(", ")})
            </span>
          )}
          {(validacion.representantes?.casilla > 0 || validacion.representantes?.general > 0) && (
            <span className="csv-validado-det">
              {" "}· representantes: {validacion.representantes.casilla} de casilla, {validacion.representantes.general} generales
            </span>
          )}
          . Ahora puedes dar de alta.
        </div>
      )}

      {errores && (
        <div className="csv-errores">
          <div className="csv-errores-tit">Se encontraron {errores.length} problema(s). No se dio de alta a nadie:</div>
          <ul>{errores.map((e, i) => <li key={i}>{e}</li>)}</ul>
          <div className="csv-errores-pie">Corrige el archivo y vuelve a subirlo.</div>
        </div>
      )}

      {resultado && (
        <div className="csv-exito">
          <div className="csv-exito-check">✓</div>
          <div className="csv-exito-tit">{resultado.total} persona{resultado.total === 1 ? "" : "s"} dada{resultado.total === 1 ? "" : "s"} de alta</div>
          <p>
            Descarga el archivo con los accesos para repartirlos: los <b>capturistas</b> entran a la app de campo con su <b>código</b>;
            {" "}los <b>coordinadores y administradores</b> entran al tablero con <b>usuario y contraseña</b>.
          </p>
          {resultado.capturistas?.some((x) => x.password) && (
            <p className="csv-exito-aviso">Las contraseñas solo se muestran ahora. Si se pierden, genera una nueva en Directorio → Editar.</p>
          )}
          <button className="csv-descargar" onClick={descargarCodigos}>↓ Descargar accesos</button>
        </div>
      )}
    </div>
  );
}
