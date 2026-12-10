#!/usr/bin/env bash
# despliegue/remoto_sin_prefijo.sh — corre DENTRO de srv2200047 (sin_prefijo.sh lo copia y lo corre).
#
#   bash remoto_sin_prefijo.sh <web.nginx.conf nuevo>
#
# Instala el nginx del contenedor «web» que sirve la app en la raíz (/) y redirige /inteli_datos/… a /….
# Precauciones: respaldo; la configuración nueva se prueba con «nginx -t» en un contenedor temporal en
# la misma red (para que «api» resuelva) ANTES de escribirla; se escribe en el mismo inodo (el archivo
# está montado suelto); si la recarga o la verificación fallan, se restaura la anterior y se recarga.
# Si ya está instalada, solo verifica.
set -euo pipefail
umask 022

NUEVO="${1:?falta el archivo de configuración}"
P=/opt/inteli-datos
CONF="$P/web.nginx.conf"
TS="$(date +%Y%m%dT%H%M%S)"
rojo()  { printf '\033[0;31m%s\033[0m\n' "$*"; }
verde() { printf '\033[0;32m%s\033[0m\n' "$*"; }
azul()  { printf '\033[0;34m%s\033[0m\n' "$*"; }
morir() { rojo "  ✗ $*"; exit 1; }

cd "$P"
[[ -f "$NUEVO" && -f "$CONF" ]] || morir "Falta la configuración nueva o la actual."
WEB="$(docker compose -f compose.yaml ps -q web)"; [[ -n "$WEB" ]] || morir "El contenedor web no está corriendo."
IMG="$(docker inspect -f '{{.Config.Image}}' "$WEB")"
RED="$(docker inspect -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}} {{end}}' "$WEB" | tr ' ' '\n' | grep -m1 '_app$' || true)"
[[ -n "$RED" ]] || morir "No encuentro la red interna del proyecto."

IP="$(docker inspect -f "{{(index .NetworkSettings.Networks \"$RED\").IPAddress}}" "$WEB")"
[[ -n "$IP" ]] || morir "No encuentro la IP interna del contenedor web."
pedir() {   # pedir <ruta> → «código ubicación» (sin seguir redirecciones), directo al contenedor web
  curl -s -o /dev/null -m 8 -w '%{http_code} %header{location}' "http://$IP$1" || true
}
verificar() {
  local ok=si r
  r="$(pedir /)";                    [[ "$r" == "200 " ]]                 || { rojo "    / → $r"; ok=no; }
  r="$(pedir /dl30-8)";              [[ "$r" == "200 " ]]                 || { rojo "    /dl30-8 → $r"; ok=no; }
  r="$(pedir '/inteli_datos/dl30-8?x=1')"; [[ "$r" == "302 /dl30-8?x=1" ]] || { rojo "    /inteli_datos/dl30-8?x=1 → $r"; ok=no; }
  r="$(pedir /inteli_datos)";        [[ "$r" == "302 /" ]]                || { rojo "    /inteli_datos → $r"; ok=no; }
  docker exec "$WEB" wget -qO- -T 5 http://127.0.0.1/api-inteli/api/health 2>/dev/null | grep -q '"ok":true' \
                                                                          || { rojo "    /api-inteli/api/health no contesta"; ok=no; }
  [[ $ok == si ]]
}

if cmp -s "$NUEVO" "$CONF"; then
  azul "▶ nginx ya sirve la app en la raíz: solo verifico."
  verificar && verde "  ✓ todo contesta" || morir "La configuración está instalada pero algo no contesta (arriba)."
  exit 0
fi

azul "▶ Probando la configuración nueva (nginx -t en un contenedor temporal)…"
docker run --rm --network "$RED" -v "$NUEVO:/etc/nginx/conf.d/default.conf:ro" "$IMG" nginx -t >/tmp/nginx-t.log 2>&1 \
  || { cat /tmp/nginx-t.log; morir "La configuración no es válida. No se cambió nada."; }
verde "  ✓ válida"

azul "▶ Instalando y recargando nginx…"
cp -p "$CONF" "$P/web.nginx.conf.antes-sin-prefijo-$TS"
echo "  · respaldo: web.nginx.conf.antes-sin-prefijo-$TS"
cat "$NUEVO" > "$CONF"
if ! docker exec "$WEB" nginx -s reload >/tmp/nginx-reload.log 2>&1 || ! { sleep 2; verificar; }; then
  cat /tmp/nginx-reload.log 2>/dev/null || true
  cat "$P/web.nginx.conf.antes-sin-prefijo-$TS" > "$CONF"
  docker exec "$WEB" nginx -s reload >/dev/null 2>&1 || true; sleep 2
  morir "Algo falló: restauré la configuración anterior y recargué nginx."
fi
verde "  ✓ / sirve la app · /dl30-8 sirve la app · /inteli_datos/… → /… (302) · API OK"
