// Decodifica punycode (RFC 3492) por etiqueta: «xn--campaa360-p6a» → «campaña360».
function decodificarEtiqueta(entrada) {
  const base = 36, tMin = 1, tMax = 26, skew = 38, damp = 700;
  let n = 128, i = 0, bias = 72;
  const salida = [];
  const corte = entrada.lastIndexOf("-");
  for (let j = 0; j < Math.max(corte, 0); j++) salida.push(entrada.charCodeAt(j));
  const adaptar = (delta, num, primera) => {
    delta = primera ? Math.floor(delta / damp) : delta >> 1;
    delta += Math.floor(delta / num);
    let k = 0;
    while (delta > ((base - tMin) * tMax) >> 1) { delta = Math.floor(delta / (base - tMin)); k += base; }
    return k + Math.floor(((base - tMin + 1) * delta) / (delta + skew));
  };
  for (let pos = corte > 0 ? corte + 1 : 0; pos < entrada.length;) {
    const previo = i;
    for (let w = 1, k = base; ; k += base) {
      if (pos >= entrada.length) throw new Error("punycode inválido");
      const c = entrada.charCodeAt(pos++);
      const digito = c - 48 < 10 ? c - 22 : c - 65 < 26 ? c - 65 : c - 97 < 26 ? c - 97 : base;
      if (digito >= base) throw new Error("punycode inválido");
      i += digito * w;
      const t = k <= bias ? tMin : k >= bias + tMax ? tMax : k - bias;
      if (digito < t) break;
      w *= base - t;
    }
    const total = salida.length + 1;
    bias = adaptar(i - previo, total, previo === 0);
    n += Math.floor(i / total);
    i %= total;
    salida.splice(i++, 0, n);
  }
  return String.fromCodePoint(...salida);
}

/** Dominio legible: «xn--campaa360-p6a.agoraabierta.com.mx» → «campaña360.agoraabierta.com.mx». */
export function dominioLegible(host) {
  try {
    return host.split(".").map((e) => (/^xn--/i.test(e) ? decodificarEtiqueta(e.slice(4).toLowerCase()) : e)).join(".");
  } catch { return host; }
}
