// GraficaCategorias — gráfica de barras horizontales por categoría, reutilizable.
// La alimenta el conteo que emite el mapa (ya filtrado). Cualquier capa con `categoria`
// en su descriptor puede graficarse: se usan sus mismos colores y etiquetas.
//
// props:
//   titulo     — encabezado (nombre de la capa)
//   unidad     — qué cuenta ('secciones', 'casillas', 'votantes'…)
//   conteos    — { valorCategoria: nº }  (del mapa)
//   categoria  — { valores[], etiqueta(v), color(v) }  (del descriptor de la capa)

const nf = (v) => Number(v || 0).toLocaleString('es-MX');

export default function GraficaCategorias({ titulo, unidad = 'elementos', conteos = {}, categoria }) {
  if (!categoria) return null;
  const total = categoria.valores.reduce((a, v) => a + (conteos[v] || 0), 0);

  return (
    <div className="gc">
      <div className="gc-h">{titulo}</div>
      <div className="gc-total">Total: <b>{nf(total)}</b> {unidad}</div>
      <div className="gc-filas">
        {categoria.valores.map((v) => {
          const n = conteos[v] || 0;
          const pct = total > 0 ? Math.round((100 * n) / total) : 0;
          const col = categoria.color ? categoria.color(v) : '#888';
          return (
            <div className="gc-fila" key={v}>
              <div className="gc-lbl">
                <span className="gc-sw" style={{ background: col }} />
                {categoria.etiqueta ? categoria.etiqueta(v) : v}
              </div>
              <div className="gc-bar-track">
                <div className="gc-bar" style={{ width: `${pct}%`, background: col }} />
              </div>
              <div className="gc-val"><b>{nf(n)}</b><span>{pct}%</span></div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
