/*
 * IconoModulo — ícono SVG temático, ANIMADO y con ASPECTO 3D por módulo.
 * Profundidad lograda con: degradados (volumen), sombras (drop-shadow),
 * y highlights (brillo de luz). Toma el color de identidad del cliente
 * (var --ident-primario / --ident-acento), así que se ve 3D Y respeta la marca.
 * Peso casi cero (SVG + CSS). Sin licencias de terceros.
 *
 * Cada ícono usa un <defs> con gradientes que referencian los colores de marca
 * vía currentColor / variables. Las animaciones viven en HomeCampanas.css (.im-*).
 */

const P = "var(--ident-primario, #56132C)";   // color principal (vino)
const A = "var(--ident-acento, #9B7427)";      // acento (dorado)

// Defs reutilizables: gradientes y filtros de profundidad. Se montan una vez por ícono.
function Defs({ id }) {
  return (
    <defs>
      {/* Gradiente del color principal (da volumen: claro arriba, oscuro abajo) */}
      <linearGradient id={`gP-${id}`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={P} stopOpacity="0.95" />
        <stop offset="100%" stopColor={P} stopOpacity="0.65" />
      </linearGradient>
      {/* Gradiente del acento */}
      <linearGradient id={`gA-${id}`} x1="0" y1="0" x2="0" y2="1">
        <stop offset="0%" stopColor={A} stopOpacity="1" />
        <stop offset="100%" stopColor={A} stopOpacity="0.7" />
      </linearGradient>
      {/* Sombra suave (profundidad) */}
      <filter id={`sh-${id}`} x="-40%" y="-40%" width="180%" height="180%">
        <feDropShadow dx="0" dy="2" stdDeviation="2.5" floodColor={P} floodOpacity="0.30" />
      </filter>
      {/* Brillo highlight (luz superior) */}
      <radialGradient id={`hl-${id}`} cx="35%" cy="28%" r="65%">
        <stop offset="0%" stopColor="#fff" stopOpacity="0.55" />
        <stop offset="45%" stopColor="#fff" stopOpacity="0" />
      </radialGradient>
    </defs>
  );
}

function Base({ id, children }) {
  return (
    <svg className="im-svg" viewBox="0 0 64 64" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
      <Defs id={id} />
      <g filter={`url(#sh-${id})`}>{children}</g>
    </svg>
  );
}

const ICONOS = {
  // Diagnóstico — radar 3D con disco y barrido
  diagnostico: (id) => (
    <Base id={id}>
      <circle cx="32" cy="32" r="22" fill={`url(#gP-${id})`} opacity="0.15" />
      <circle cx="32" cy="32" r="22" stroke={P} strokeWidth="2" opacity="0.35" fill="none" />
      <circle cx="32" cy="32" r="13" stroke={P} strokeWidth="1.5" opacity="0.3" fill="none" />
      <g className="im-radar" style={{ transformOrigin: "32px 32px" }}>
        <path d="M32 32 L32 10 A22 22 0 0 1 52 22 Z" fill={`url(#gA-${id})`} opacity="0.55" />
      </g>
      <circle cx="32" cy="32" r="4" fill={`url(#gA-${id})`} />
      <circle cx="32" cy="32" r="22" fill={`url(#hl-${id})`} />
    </Base>
  ),
  // Estrategia — nodos esféricos conectados
  estrategia: (id) => (
    <Base id={id}>
      <line x1="18" y1="20" x2="46" y2="44" stroke={P} strokeWidth="2" opacity="0.3" />
      <line x1="46" y1="20" x2="18" y2="44" stroke={P} strokeWidth="2" opacity="0.3" />
      <circle className="im-nodo im-n1" cx="18" cy="20" r="6" fill={`url(#gA-${id})`} />
      <circle className="im-nodo im-n2" cx="46" cy="20" r="6" fill={`url(#gP-${id})`} />
      <circle className="im-nodo im-n3" cx="18" cy="44" r="6" fill={`url(#gP-${id})`} />
      <circle className="im-nodo im-n4" cx="46" cy="44" r="6" fill={`url(#gA-${id})`} />
      <circle cx="16" cy="18" r="2" fill="#fff" opacity="0.6" />
      <circle cx="44" cy="18" r="2" fill="#fff" opacity="0.5" />
    </Base>
  ),
  // Territorio — mapa con pin 3D
  territorio: (id) => (
    <Base id={id}>
      <path d="M12 18 L26 14 L38 18 L52 14 L52 46 L38 50 L26 46 L12 50 Z" fill={`url(#gP-${id})`} opacity="0.12" />
      <path d="M12 18 L26 14 L38 18 L52 14 L52 46 L38 50 L26 46 L12 50 Z" stroke={P} strokeWidth="2" opacity="0.35" fill="none" />
      <g className="im-pin">
        <path d="M38 22 a7 7 0 0 1 7 7 c0 5-7 12-7 12 s-7-7-7-12 a7 7 0 0 1 7-7 Z" fill={`url(#gA-${id})`} />
        <circle cx="38" cy="29" r="2.6" fill="#fff" />
        <ellipse cx="36" cy="26" rx="2" ry="1.4" fill="#fff" opacity="0.5" />
      </g>
    </Base>
  ),
  // Mediático — antena con ondas
  mediatico: (id) => (
    <Base id={id}>
      <circle cx="32" cy="40" r="5" fill={`url(#gA-${id})`} />
      <circle cx="30" cy="38" r="1.6" fill="#fff" opacity="0.6" />
      <path className="im-onda im-o1" d="M23 31 a13 13 0 0 1 18 0" stroke={P} strokeWidth="2.5" opacity="0.7" fill="none" strokeLinecap="round" />
      <path className="im-onda im-o2" d="M18 25 a20 20 0 0 1 28 0" stroke={P} strokeWidth="2.5" opacity="0.45" fill="none" strokeLinecap="round" />
      <path className="im-onda im-o3" d="M13 19 a27 27 0 0 1 38 0" stroke={P} strokeWidth="2.5" opacity="0.28" fill="none" strokeLinecap="round" />
    </Base>
  ),
  // Digital — burbujas 3D que flotan
  digital: (id) => (
    <Base id={id}>
      <path d="M14 52 h36" stroke={P} strokeWidth="2" opacity="0.25" strokeLinecap="round" />
      <circle className="im-burbuja im-b1" cx="20" cy="42" r="6" fill={`url(#gA-${id})`} />
      <circle className="im-burbuja im-b2" cx="33" cy="38" r="8" fill={`url(#gP-${id})`} />
      <circle className="im-burbuja im-b3" cx="46" cy="44" r="5" fill={`url(#gA-${id})`} />
      <circle cx="31" cy="35" r="2.4" fill="#fff" opacity="0.5" />
      <circle cx="18.5" cy="40" r="1.6" fill="#fff" opacity="0.5" />
    </Base>
  ),
  // Control legal — balanza 3D
  control_legal: (id) => (
    <Base id={id}>
      <line x1="32" y1="15" x2="32" y2="48" stroke={P} strokeWidth="2.5" opacity="0.5" strokeLinecap="round" />
      <path d="M22 48 h20" stroke={P} strokeWidth="2.5" opacity="0.5" strokeLinecap="round" />
      <g className="im-balanza" style={{ transformOrigin: "32px 18px" }}>
        <line x1="16" y1="18" x2="48" y2="18" stroke={P} strokeWidth="2.5" strokeLinecap="round" />
        <path d="M11 18 L21 18 L16 30 Z" fill={`url(#gA-${id})`} />
        <path d="M43 18 L53 18 L48 30 Z" fill={`url(#gA-${id})`} />
      </g>
      <circle cx="32" cy="15" r="3.5" fill={`url(#gP-${id})`} />
      <circle cx="31" cy="14" r="1.2" fill="#fff" opacity="0.6" />
    </Base>
  ),
  // Agenda — calendario 3D
  agenda: (id) => (
    <Base id={id}>
      <rect x="14" y="18" width="36" height="32" rx="5" fill={`url(#gP-${id})`} opacity="0.12" />
      <rect x="14" y="18" width="36" height="32" rx="5" stroke={P} strokeWidth="2" opacity="0.4" fill="none" />
      <path d="M14 27 h36" stroke={P} strokeWidth="2" opacity="0.4" />
      <line x1="23" y1="14" x2="23" y2="22" stroke={P} strokeWidth="2.5" strokeLinecap="round" />
      <line x1="41" y1="14" x2="41" y2="22" stroke={P} strokeWidth="2.5" strokeLinecap="round" />
      <rect className="im-dia" x="30" y="33" width="10" height="10" rx="2.5" fill={`url(#gA-${id})`} />
    </Base>
  ),
  // Captura — GPS 3D pulsante
  captura: (id) => (
    <Base id={id}>
      <circle className="im-gps-eco" cx="32" cy="28" r="11" fill={`url(#gA-${id})`} opacity="0.3" style={{ transformOrigin: "32px 28px" }} />
      <path d="M32 16 a10 10 0 0 1 10 10 c0 7-10 18-10 18 s-10-11-10-18 a10 10 0 0 1 10-10 Z" fill={`url(#gP-${id})`} />
      <circle cx="32" cy="26" r="4" fill="#fff" />
      <circle cx="32" cy="26" r="2" fill={`url(#gA-${id})`} />
      <ellipse cx="29" cy="22" rx="2.4" ry="1.6" fill="#fff" opacity="0.4" />
    </Base>
  ),
  // Altas — usuario 3D con +
  altas: (id) => (
    <Base id={id}>
      <circle cx="26" cy="24" r="9" fill={`url(#gP-${id})`} />
      <path d="M11 48 a15 15 0 0 1 30 0 Z" fill={`url(#gP-${id})`} opacity="0.85" />
      <ellipse cx="23" cy="21" rx="3" ry="2" fill="#fff" opacity="0.4" />
      <g className="im-mas" style={{ transformOrigin: "48px 22px" }}>
        <circle cx="48" cy="22" r="9" fill={`url(#gA-${id})`} />
        <line x1="48" y1="17" x2="48" y2="27" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="43" y1="22" x2="53" y2="22" stroke="#fff" strokeWidth="2.5" strokeLinecap="round" />
      </g>
    </Base>
  ),
};

const GENERICO = (id) => (
  <Base id={id}>
    <rect x="16" y="16" width="32" height="32" rx="7" fill={`url(#gP-${id})`} opacity="0.9" />
    <circle className="im-gps-eco" cx="32" cy="32" r="7" fill={`url(#gA-${id})`} style={{ transformOrigin: "32px 32px" }} />
  </Base>
);

export default function IconoModulo({ clave }) {
  const id = clave || "gen";
  const fn = ICONOS[clave] || GENERICO;
  return fn(id);
}
