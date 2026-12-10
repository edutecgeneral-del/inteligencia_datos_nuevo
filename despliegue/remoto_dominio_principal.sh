#!/usr/bin/env bash
# despliegue/remoto_dominio_principal.sh — corre DENTRO de srv2200047 (dominio_principal.sh lo copia y lo corre).
#
#   bash remoto_dominio_principal.sh <principal> <alterno>
#     principal: xn--campaa360-p6a.agoraabierta.com.mx  (campaña360, con ñ: aquí vive la app)
#     alterno:   campana360.agoraabierta.com.mx         (sin ñ: redirige al principal, conservando la ruta)
#
# Invierte los dos bloques del Caddy compartido que dejó dominio_campana360.sh, y además:
#   · inteligenciaelectoral.agoraabierta.com.mx pasa a redirigir directo al principal
#   · CORS_ORIGIN del API = https://<principal>
# Redirecciones TEMPORALES (302): el navegador no las guarda, así que un cambio futuro no deja
# enlaces atrapados (lo que pasó con la 301 de campaña360 → campana360).
# Mismas precauciones que antes: respaldo, «caddy validate» antes de escribir, escritura en el mismo
# inodo y, si la recarga falla, se restaura el original. Si ya estaba hecho, solo verifica.
set -euo pipefail
umask 077

PRIN="${1:?falta el dominio principal}"; ALT="${2:?falta el dominio alterno}"
P=/opt/inteli-datos
CADDY=escuchagam-caddy-1
VIEJO_DOM="inteligenciaelectoral.agoraabierta.com.mx"
TS="$(date +%Y%m%dT%H%M%S)"
rojo()  { printf '\033[0;31m%s\033[0m\n' "$*"; }
verde() { printf '\033[0;32m%s\033[0m\n' "$*"; }
azul()  { printf '\033[0;34m%s\033[0m\n' "$*"; }
morir() { rojo "  ✗ $*"; exit 1; }

CF="$(docker inspect "$CADDY" --format '{{range .Mounts}}{{if eq .Destination "/etc/caddy/Caddyfile"}}{{.Source}}{{end}}{{end}}')"
[[ -n "$CF" && -f "$CF" ]] || morir "No encuentro el Caddyfile montado en $CADDY."
echo "  · Caddyfile: $CF"

bloque() { awk -v h="$1" '$0 ~ "^"h"[[:space:]]*\\{" {f=1} f {print} f && /^}/ {exit}' "$2"; }
listo() {   # ¿el archivo ya tiene la configuración final?
  local f="$1"
  bloque "$PRIN" "$f" | grep -q 'reverse_proxy[[:space:]]\+inteli-datos-web:80' \
  && bloque "$ALT" "$f" | grep -q "redir https://$PRIN{uri} 302" \
  && ! grep -q "redir https://$ALT" "$f"
}

if listo "$CF"; then
  azul "▶ Caddy ya tiene $PRIN como principal: solo verifico."
else
  RESP="$P/import/Caddyfile.antes-dominio-principal-$TS"
  cp -p "$CF" "$RESP"; echo "  · respaldo: $RESP"
  CAND="$(mktemp)"; trap 'rm -f "$CAND"' EXIT
  PRIN="$PRIN" ALT="$ALT" perl -0pe '
    my ($p, $a) = ($ENV{PRIN}, $ENV{ALT});
    # 1) con ñ: de «redirige al sin ñ» a «sirve la app»
    s/^(\Q$p\E\s*\{)\s*redir\s+https:\/\/\Q$a\E\{uri\}\s+\w+\s*\}/$1\n\treverse_proxy inteli-datos-web:80\n}/m;
    # 2) toda redirección que apuntaba al sin ñ (p. ej. inteligenciaelectoral) ahora va al principal
    s/redir\s+https:\/\/\Q$a\E\{uri\}(\s+\w+)?/redir https:\/\/$p\{uri} 302/g;
    # 3) sin ñ: de «sirve la app» a «redirige al principal»
    s/^(\Q$a\E\s*\{)\s*reverse_proxy\s+inteli-datos-web:80\s*\}/$1\n\tredir https:\/\/$p\{uri} 302\n}/m;
    # comentarios
    s/^# Tablero de Campañas \(inteli-datos\) · dominio principal$/# Tablero de Campañas · campana360 (sin ñ): redirige al dominio principal/m;
    s/^# Tablero de Campañas · campaña360 \(con ñ\): siempre al dominio principal$/# Tablero de Campañas (inteli-datos) · dominio principal: campaña360 (con ñ)/m;
  ' "$CF" > "$CAND"
  listo "$CAND" || { diff "$CF" "$CAND" | sed 's/^/      /' || true; morir "No reconocí los bloques de Caddy como los dejó dominio_campana360.sh. No se cambió nada."; }
  echo "  · cambios:"; diff "$CF" "$CAND" | sed 's/^/      /' || true

  azul "▶ Validando dentro de Caddy…"
  docker exec -i "$CADDY" sh -c 'cat > /tmp/Caddyfile.candidato' < "$CAND"
  docker exec "$CADDY" caddy validate --config /tmp/Caddyfile.candidato --adapter caddyfile >/tmp/caddy-validate.log 2>&1 \
    || { cat /tmp/caddy-validate.log; morir "La configuración no es válida. No se cambió nada."; }
  verde "  ✓ válida"

  azul "▶ Escribiendo y recargando Caddy…"
  cat "$CAND" > "$CF"
  if ! docker exec "$CADDY" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/tmp/caddy-reload.log 2>&1; then
    cat /tmp/caddy-reload.log
    cat "$RESP" > "$CF"
    docker exec "$CADDY" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || true
    morir "Falló la recarga. Restauré el Caddyfile original y lo recargué."
  fi
  verde "  ✓ Caddy recargado"
fi

azul "▶ CORS del API → https://$PRIN"
BE="$P/secrets/backend.env"
if grep -qx "CORS_ORIGIN=https://$PRIN" "$BE"; then
  echo "  · ya estaba"
else
  cp -p "$BE" "$P/secrets/backend.env.antes-dominio-principal-$TS"
  if grep -q '^CORS_ORIGIN=' "$BE"; then sed -i "s|^CORS_ORIGIN=.*|CORS_ORIGIN=https://$PRIN|" "$BE"; else echo "CORS_ORIGIN=https://$PRIN" >> "$BE"; fi
  (cd "$P" && docker compose -f compose.yaml up -d --no-build --no-deps api >/dev/null 2>&1)
  WEB="$(cd "$P" && docker compose -f compose.yaml ps -q web)"
  docker exec "$WEB" nginx -s reload >/dev/null 2>&1 || true
  sleep 3
  verde "  ✓ CORS_ORIGIN=https://$PRIN"
fi

azul "▶ Verificando…"
V=""
for _ in $(seq 1 30); do
  V="$(curl -fsS -m 6 "https://$PRIN/api-inteli/api/version" 2>/dev/null | sed -n 's/.*"commit":"\([^"]*\)".*/\1/p' || true)"
  [[ -n "$V" ]] && break; sleep 2
done
[[ -n "$V" ]] && verde "  ✓ https://$PRIN (campaña360) sirve la app · commit $V" || rojo "  ⚠ https://$PRIN no responde todavía"
for h in "$ALT" "$VIEJO_DOM"; do
  L="$(curl -sS -m 10 -o /dev/null -w '%{http_code} %{redirect_url}' "https://$h/inteli_datos/prueba" 2>/dev/null || true)"
  if [[ "$L" == "302 https://$PRIN/inteli_datos/prueba" ]]; then verde "  ✓ $h → https://$PRIN (302, conserva la ruta)"
  else rojo "  ⚠ $h contesta: ${L:-sin respuesta} (esperado 302 → https://$PRIN/…)"; fi
done
verde "✓ Listo."
