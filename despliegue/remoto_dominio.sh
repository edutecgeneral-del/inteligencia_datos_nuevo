#!/usr/bin/env bash
# despliegue/remoto_dominio.sh — corre DENTRO de srv2200047 (dominio_campana360.sh lo copia a releases/herramientas/ y lo corre).
#
#   bash remoto_dominio.sh <dominio> <dominio_ene>
#
# Da de alta en el Caddy compartido (contenedor escuchagam-caddy-1) dos sitios nuevos:
#   <dominio>      → la app (inteli-datos-web:80)
#   <dominio_ene>  → redirección permanente a https://<dominio>{ruta}
# y fija CORS_ORIGIN del API en https://<dominio>.
#
# Precauciones: no modifica ningún sitio existente (solo agrega al final); valida la configuración
# candidata con «caddy validate» ANTES de escribirla; escribe el archivo en su mismo inodo (el
# Caddyfile está montado como archivo suelto); si la recarga falla, restaura el respaldo y recarga.
# Si los sitios ya existen, no cambia nada y solo verifica.
set -euo pipefail
umask 077

DOM="${1:?falta dominio}"; ENE="${2:?falta dominio con ñ}"
P=/opt/inteli-datos
CADDY=escuchagam-caddy-1
TS="$(date +%Y%m%dT%H%M%S)"
rojo()  { printf '\033[0;31m%s\033[0m\n' "$*"; }
verde() { printf '\033[0;32m%s\033[0m\n' "$*"; }
azul()  { printf '\033[0;34m%s\033[0m\n' "$*"; }
morir() { rojo "  ✗ $*"; exit 1; }

docker inspect "$CADDY" >/dev/null 2>&1 || morir "No encuentro el contenedor $CADDY."
CF="$(docker inspect "$CADDY" --format '{{range .Mounts}}{{if eq .Destination "/etc/caddy/Caddyfile"}}{{.Source}}{{end}}{{end}}')"
[[ -n "$CF" && -f "$CF" ]] || morir "No encuentro el Caddyfile montado en $CADDY."
echo "  · Caddyfile: $CF"
caddy_() { docker exec "$CADDY" caddy "$@"; }

ya_dom=no; ya_ene=no
grep -qE "^[[:space:]]*${DOM//./\\.}[[:space:]]*\{" "$CF" && ya_dom=si
grep -qE "^[[:space:]]*${ENE//./\\.}[[:space:]]*\{" "$CF" && ya_ene=si

if [[ $ya_dom == si && $ya_ene == si ]]; then
  azul "▶ Los dos sitios ya están en Caddy: solo verifico."
else
  RESP="$P/import/Caddyfile.antes-campana360-$TS"
  cp -p "$CF" "$RESP"
  echo "  · respaldo: $RESP"

  CAND="$(mktemp)"; trap 'rm -f "$CAND"' EXIT
  cat "$CF" > "$CAND"
  if [[ $ya_dom == no ]]; then
    printf '\n# Tablero de Campañas (inteli-datos) · dominio principal\n%s {\n\treverse_proxy inteli-datos-web:80\n}\n' "$DOM" >> "$CAND"
  fi
  if [[ $ya_ene == no ]]; then
    printf '\n# Tablero de Campañas · campaña360 (con ñ): siempre al dominio principal\n%s {\n\tredir https://%s{uri} permanent\n}\n' "$ENE" "$DOM" >> "$CAND"
  fi
  echo "  · se agrega al final:"; diff "$CF" "$CAND" | sed 's/^/      /' || true

  azul "▶ Validando la configuración candidata dentro de Caddy…"
  docker exec -i "$CADDY" sh -c 'cat > /tmp/Caddyfile.candidato' < "$CAND"
  caddy_ validate --config /tmp/Caddyfile.candidato --adapter caddyfile >/tmp/caddy-validate.log 2>&1 \
    || { cat /tmp/caddy-validate.log; morir "La configuración no es válida. No se cambió nada."; }
  verde "  ✓ válida"

  azul "▶ Escribiendo y recargando Caddy…"
  cat "$CAND" > "$CF"     # mismo inodo: el contenedor ve el cambio
  docker exec "$CADDY" grep -q "$DOM" /etc/caddy/Caddyfile \
    || { cat "$RESP" > "$CF"; morir "Caddy no ve el archivo nuevo (montaje). Restauré el original."; }
  if ! caddy_ reload --config /etc/caddy/Caddyfile --adapter caddyfile >/tmp/caddy-reload.log 2>&1; then
    cat /tmp/caddy-reload.log
    cat "$RESP" > "$CF"
    caddy_ reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || true
    morir "Falló la recarga. Restauré el Caddyfile original y lo recargué."
  fi
  verde "  ✓ Caddy recargado"
fi

azul "▶ Esperando el certificado y la respuesta de https://$DOM …"
V=""
for _ in $(seq 1 45); do
  V="$(curl -fsS -m 6 "https://$DOM/api-inteli/api/version" 2>/dev/null | sed -n 's/.*"commit":"\([^"]*\)".*/\1/p' || true)"
  [[ -n "$V" ]] && break; sleep 2
done
[[ -n "$V" ]] && verde "  ✓ https://$DOM responde (commit $V)" \
  || rojo "  ⚠ https://$DOM aún no responde. Revisa: docker logs --tail 40 $CADDY"

L="$(curl -sS -m 10 -o /dev/null -w '%{http_code} %{redirect_url}' "https://$ENE/inteli_datos/prueba" 2>/dev/null || true)"
if [[ "$L" == "301 https://$DOM/inteli_datos/prueba" ]]; then
  verde "  ✓ https://$ENE redirige a https://$DOM (conserva la ruta)"
else
  rojo "  ⚠ $ENE contesta: ${L:-sin respuesta} (esperado 301 → https://$DOM/…). Puede tardar el certificado."
fi

azul "▶ Los demás sitios de Caddy siguen contestando:"
grep -oE '^[a-z0-9][a-z0-9.-]+\.[a-z]{2,}[[:space:]]*\{' "$CF" | sed -E 's/[[:space:]]*\{//' | sort -u | while read -r h; do
  printf '    %-45s %s\n' "$h" "$(curl -s -o /dev/null -m 8 -w '%{http_code}' "https://$h/" || true)"
done

azul "▶ CORS del API → https://$DOM"
BE="$P/secrets/backend.env"
if grep -qx "CORS_ORIGIN=https://$DOM" "$BE"; then
  echo "  · ya estaba"
else
  cp -p "$BE" "$P/secrets/backend.env.antes-campana360-$TS"
  if grep -q '^CORS_ORIGIN=' "$BE"; then sed -i "s|^CORS_ORIGIN=.*|CORS_ORIGIN=https://$DOM|" "$BE"; else echo "CORS_ORIGIN=https://$DOM" >> "$BE"; fi
  (cd "$P" && docker compose -f compose.yaml up -d --no-build --no-deps api >/dev/null)
  WEB="$(cd "$P" && docker compose -f compose.yaml ps -q web)"
  docker exec "$WEB" nginx -s reload >/dev/null 2>&1 || true
  sleep 3
  verde "  ✓ CORS_ORIGIN=https://$DOM (respaldo: secrets/backend.env.antes-campana360-$TS)"
fi
verde "✓ Listo."
