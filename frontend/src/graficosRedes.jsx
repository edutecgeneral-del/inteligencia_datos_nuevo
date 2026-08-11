import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip,
  ResponsiveContainer,
} from "recharts";

/*
 * Gráficos del panel de Redes ("Radiografía Digital").
 * Todo agnóstico: reciben datos y colores del JSON de core.redes_config, nada
 * hardcodeado. Pensados para un tomador de decisiones (lectura de un vistazo).
 *
 * Colores de TONO (status del design system):
 *   positivo #0ca30c · neutral #b4b2a9 · negativo #d03b3b
 */

export const TONO = { positivo: "#0ca30c", neutral: "#b4b2a9", negativo: "#d03b3b" };

const MESES = ["ene","feb","mar","abr","may","jun","jul","ago","sep","oct","nov","dic"];
function fechaCorta(iso) {
  if (!iso) return "";
  const [a, m, d] = iso.split("-").map(Number);
  return `${d} ${MESES[m - 1]}`;
}

/* ============================================================
 * SemaforoTono — el elemento hero del tono.
 * 3 círculos verticales (verde/amarillo/rojo); el dominante se enciende con
 * halo, los otros quedan atenuados. Muestra una frase traducida a lenguaje
 * de decisor en vez de solo el %.
 * props: { pos, neu, neg }  (conteos)
 * ============================================================ */
export function SemaforoTono({ pos = 0, neu = 0, neg = 0 }) {
  const total = pos + neu + neg || 1;
  const share = { positivo: pos / total, neutral: neu / total, negativo: neg / total };
  // tono dominante
  const dom = Object.entries(share).sort((a, b) => b[1] - a[1])[0][0];

  const CIRC = [
    { clave: "positivo", color: TONO.positivo },
    { clave: "neutral",  color: TONO.neutral },
    { clave: "negativo", color: TONO.negativo },
  ];

  // frase de decisor
  const pct = Math.round(share[dom] * 100);
  const deCada10 = Math.round(share[dom] * 10);
  const FRASE = {
    positivo: `Conversación favorable: ${deCada10} de cada 10 menciones son positivas`,
    neutral:  `Conversación tibia: predomina el tono neutral (${pct}%)`,
    negativo: `Conversación adversa: ${deCada10} de cada 10 menciones son críticas`,
  };
  const ETIQUETA = { positivo: "Positivo", neutral: "Neutral", negativo: "Negativo" };
  const COLOR_TXT = { positivo: "#0a7a0a", neutral: "#5f5e5a", negativo: "#a32d2d" };

  return (
    <div className="rd-semaforo">
      <div className="rd-semaforo-luces" aria-hidden="true">
        {CIRC.map((c) => (
          <span
            key={c.clave}
            className={"rd-luz" + (c.clave === dom ? " on" : "")}
            style={{
              background: c.color,
              opacity: c.clave === dom ? 1 : 0.25,
              boxShadow: c.clave === dom ? `0 0 0 4px ${c.color}2e` : "none",
            }}
          />
        ))}
      </div>
      <div className="rd-semaforo-txt">
        <div className="rd-semaforo-tono" style={{ color: COLOR_TXT[dom] }}>{ETIQUETA[dom]}</div>
        <div className="rd-semaforo-frase">{FRASE[dom]}</div>
      </div>
    </div>
  );
}

/* ============================================================
 * BarrasDiariasTono — volumen diario apilado por tono.
 * props: { serie: [{fecha, positivo, neutral, negativo}] }
 * ============================================================ */
export function BarrasDiariasTono({ serie = [] }) {
  const data = (serie || []).map((d) => ({
    fecha: d.fecha,
    positivo: Number(d.positivo || 0),
    neutral: Number(d.neutral || 0),
    negativo: Number(d.negativo || 0),
  }));
  return (
    <div className="rd-grafico">
      <ResponsiveContainer width="100%" height={220}>
        <BarChart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 4 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke="var(--rd-grid)" strokeWidth={0.5} />
          <XAxis
            dataKey="fecha"
            tickFormatter={fechaCorta}
            tick={{ fontSize: 11, fill: "var(--rd-ink-mute)" }}
            tickLine={false}
            axisLine={{ stroke: "var(--rd-axis)" }}
            minTickGap={28}
          />
          <YAxis
            allowDecimals={false}
            tick={{ fontSize: 11, fill: "var(--rd-ink-mute)" }}
            tickLine={false}
            axisLine={false}
            width={28}
          />
          <Tooltip
            labelFormatter={fechaCorta}
            contentStyle={{ fontSize: 12, borderRadius: 8, border: "0.5px solid var(--rd-border)" }}
          />
          <Bar dataKey="negativo" stackId="t" fill={TONO.negativo} name="Negativo" radius={[0,0,0,0]} maxBarSize={22} />
          <Bar dataKey="neutral"  stackId="t" fill={TONO.neutral}  name="Neutral"  maxBarSize={22} />
          <Bar dataKey="positivo" stackId="t" fill={TONO.positivo} name="Positivo" radius={[2,2,0,0]} maxBarSize={22} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/* ============================================================
 * BarrasTemas — temas del debate por SCORE MEDIÁTICO (engagement).
 * Cada barra lleva el color del tema (del catálogo) y una franja de tono
 * (cuántas de sus menciones son negativas) para leer riesgo de un vistazo.
 * props: { temas: [{nombre, color, score, menciones, negativas, positivas, neutrales}] }
 * ============================================================ */
export function BarrasTemas({ temas = [] }) {
  const max = Math.max(1, ...temas.map((t) => Number(t.score)));
  return (
    <div className="rd-temas">
      {temas.map((t, k) => {
        const score = Number(t.score);
        const ancho = Math.round((score / max) * 100);
        const men = Number(t.menciones || 0);
        const neg = Number(t.negativas || 0);
        const pctNeg = men ? Math.round((neg / men) * 100) : 0;
        return (
          <div className="rd-tema-fila" key={k}>
            <div className="rd-tema-lbl" title={t.nombre}>
              <span className="rd-tema-punto" style={{ background: t.color || "var(--rd-acento)" }} />
              {t.nombre}
            </div>
            <div className="rd-tema-track">
              <div className="rd-tema-fill" style={{ width: `${ancho}%`, background: t.color || "var(--rd-acento)" }} />
            </div>
            <div className="rd-tema-meta">
              <span className="rd-tema-score">{score.toLocaleString("es-MX")}</span>
              <span className="rd-tema-neg" title="Proporción de menciones negativas">
                {pctNeg}% <i className="rd-flecha-neg">crítico</i>
              </span>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ============================================================
 * ListaCuentas — cuentas impulsoras por engagement + alcance.
 * props: { cuentas: [{autor, plataforma, followers, menciones, engagement}] }
 * ============================================================ */
export function ListaCuentas({ cuentas = [] }) {
  const fmt = (n) => Number(n || 0).toLocaleString("es-MX");
  const alcance = (n) => {
    const v = Number(n || 0);
    if (v >= 1e6) return (v / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    if (v >= 1e3) return (v / 1e3).toFixed(1).replace(/\.0$/, "") + "k";
    return String(v);
  };
  return (
    <div className="rd-cuentas">
      {cuentas.map((c, k) => (
        <div className="rd-cuenta-fila" key={k}>
          <div className="rd-cuenta-rank">{k + 1}</div>
          <div className="rd-cuenta-id">
            <div className="rd-cuenta-autor">@{c.autor}</div>
            <div className="rd-cuenta-plat">{c.plataforma} · {alcance(c.followers)} seguidores</div>
          </div>
          <div className="rd-cuenta-nums">
            <div className="rd-cuenta-eng">{fmt(c.engagement)}</div>
            <div className="rd-cuenta-eng-lbl">engagement · {fmt(c.menciones)} menc.</div>
          </div>
        </div>
      ))}
    </div>
  );
}
