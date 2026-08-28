// GraficaExtremos.jsx — panel derecho para capas de secciones/colonias.
// Arriba: cifras fijas del ámbito (declaradas por la capa). Abajo: las N unidades con mayor
// y menor valor de una métrica (top/bottom), que escala bien aunque haya cientos de unidades.
// Se alimenta de los features que el mapa ya cargó y filtró (respeta filtros).

const nf = (v) => (v == null ? "—" : Number(v).toLocaleString("es-MX"));
const pf = (v) => (v == null ? "—" : `${Number(v).toFixed(1)}%`);

// Barra divergente para brecha (centrada en 0); barra simple para valores positivos.
function Barra({ valor, max, color, divergente }) {
  if (divergente) {
    const w = max ? (50 * Math.abs(valor)) / max : 0;
    const pos = valor >= 0;
    return (
      <div className="ge-bar-track ge-div">
        <div className="ge-bar-cero" />
        <div className="ge-bar" style={{
          width: `${w}%`, background: color,
          marginLeft: pos ? "50%" : `${50 - w}%`,
        }} />
      </div>
    );
  }
  const w = max ? (100 * valor) / max : 0;
  return (
    <div className="ge-bar-track">
      <div className="ge-bar" style={{ width: `${w}%`, background: color }} />
    </div>
  );
}

export default function GraficaExtremos({
  titulo, unidadNombre = "unidad", cifras = [], filas = [],
  campoValor, formato = "num", etiquetaValor, divergente = false, n = 10,
  colorPos = "#2e9e5b", colorNeg = "#d1434a",
}) {
  const fmt = formato === "pct" ? pf : nf;

  // Ordena por la métrica; toma top N y bottom N (sin traslape si hay pocas).
  const validas = filas.filter((f) => f[campoValor] != null)
    .sort((a, b) => b[campoValor] - a[campoValor]);
  const total = validas.length;
  const top = validas.slice(0, n);
  const bottom = total > n ? validas.slice(-n).reverse() : [];
  const maxAbs = validas.length
    ? Math.max(...validas.map((f) => Math.abs(f[campoValor]))) : 0;

  const Grupo = ({ etiqueta, items }) => (
    <div className="ge-grupo">
      <div className="ge-grupo-h">{etiqueta}</div>
      {items.map((f, i) => {
        const v = f[campoValor];
        const color = divergente ? (v >= 0 ? colorPos : colorNeg) : colorPos;
        return (
          <div className="ge-fila" key={f.__id ?? i}>
            <span className="ge-nom" title={f.__nombre}>{f.__nombre}</span>
            <Barra valor={v} max={maxAbs} color={color} divergente={divergente} />
            <b className="ge-val">{fmt(v)}</b>
          </div>
        );
      })}
    </div>
  );

  return (
    <div className="ge">
      <div className="ge-h">{titulo}</div>

      {/* Cifras fijas del ámbito */}
      <div className="ge-cifras">
        {cifras.map((c, i) => (
          <div className="ge-cifra" key={i}>
            <div className="ge-cifra-n">{c.valor}</div>
            <div className="ge-cifra-l">{c.etiqueta}</div>
          </div>
        ))}
      </div>

      {/* Top / bottom */}
      {total === 0 && <div className="ge-vacio">Sin datos para mostrar.</div>}
      {total > 0 && (
        <div className="ge-listas">
          {etiquetaValor && <div className="ge-metrica">{etiquetaValor}</div>}
          <Grupo etiqueta={`Mayor (${Math.min(n, top.length)})`} items={top} />
          {bottom.length > 0 && <Grupo etiqueta={`Menor (${bottom.length})`} items={bottom} />}
          {total <= n && (
            <div className="ge-nota">Se muestran las {total} {unidadNombre}s del ámbito.</div>
          )}
        </div>
      )}
    </div>
  );
}
