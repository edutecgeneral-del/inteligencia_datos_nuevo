#!/usr/bin/env bash
# despliegue/remoto_desplegar.sh — corre DENTRO de srv2200047 (desplegar.sh lo copia a releases/herramientas/ y lo corre).
#
#   bash remoto_desplegar.sh desplegar <commit> <corto> <dominio>     ← publica la versión ya subida
#   bash remoto_desplegar.sh deshacer                              ← regresa al estado previo al último despliegue
#
# Orden (nada vivo se toca hasta el paso 5):
#   1) desempaca la fuente    2) construye el frontend en un contenedor temporal de Node
#   3) construye la imagen del API (y las de ingesta si cambió ingesta/)
#   4) guarda el estado actual en releases/<commit>/antes/
#   5) cambia código, sitio e imagen y reinicia solo el API
#   6) verifica /api/version a través de nginx; si falla, deshace solo.
# No toca: secrets/, data/ (fotos y archivos), la base, compose.yaml, web.nginx.conf ni jobs/.
set -euo pipefail
umask 022

P=/opt/inteli-datos
REL="$P/releases"
API_IMG=inteli-datos-api
W_IMG=inteli-datos-worker
WD_IMG=inteli-datos-worker-daily
NODE_IMG=node:22-bookworm-slim

rojo()  { printf '\033[0;31m%s\033[0m\n' "$*"; }
verde() { printf '\033[0;32m%s\033[0m\n' "$*"; }
azul()  { printf '\033[0;34m%s\033[0m\n' "$*"; }
morir() { rojo "  ✗ $*"; exit 1; }

ACCION="${1:-}"

exec 8>/run/lock/inteli-datos-desplegar.lock
flock -n 8 || morir "Hay otro despliegue corriendo en el servidor. Espera a que termine."

cd "$P"
[[ -f compose.yaml && -d backend && -d www && -f secrets/backend.env ]] || morir "No encuentro el proyecto en $P."
for c in docker tar sha256sum flock find comm; do command -v "$c" >/dev/null || morir "Falta '$c' en el servidor."; done
COMPOSE=(docker compose -f compose.yaml)

# ── utilidades ─────────────────────────────────────────────────────────
version_nginx() {   # commit que contesta el API pasando por nginx (lo mismo que ve el navegador)
  local web; web="$("${COMPOSE[@]}" ps -q web 2>/dev/null || true)"
  [[ -n "$web" ]] || return 0
  docker exec "$web" wget -qO- -T 3 http://127.0.0.1/api-inteli/api/version 2>/dev/null \
    | sed -n 's/.*"commit":"\([^"]*\)".*/\1/p' || true
}
salud_nginx() {
  local web; web="$("${COMPOSE[@]}" ps -q web 2>/dev/null || true)"
  [[ -n "$web" ]] || return 1
  docker exec "$web" wget -qO- -T 5 http://127.0.0.1/api-inteli/api/health 2>/dev/null | grep -q '"ok":true'
}
esperar_version() {  # $1 = commit esperado
  local v=""
  for _ in $(seq 1 40); do
    v="$(version_nginx)"
    [[ "$v" == "$1" ]] && salud_nginx && return 0
    sleep 1
  done
  rojo "    contesta: ${v:-sin respuesta} · esperado: $1"
  return 1
}
fijar_var() {   # fijar_var archivo CLAVE valor  (cambia o agrega la línea CLAVE=valor)
  local f="$1" k="$2" v="$3"
  if grep -qE "^[[:space:]]*${k}[[:space:]]*=" "$f"; then
    sed -i -E "s|^[[:space:]]*${k}[[:space:]]*=.*|${k}=${v}|" "$f"
  else
    printf '%s=%s\n' "$k" "$v" >> "$f"
  fi
}
huella_ingesta() {   # $1 = raíz con ingesta/ — mismos archivos que entran a las imágenes de ingesta
  ( cd "$1" && find ingesta -maxdepth 1 -type f \( -name '*.py' -o -name correr_ingesta.sh \) -print0 2>/dev/null
    cd "$1" && find ingesta/monitoreo -maxdepth 1 -type f \( -name '*.py' -o -name requirements.txt \) -print0 2>/dev/null ) \
    | sort -z | ( cd "$1" && xargs -0 -r sha256sum ) | sha256sum | cut -c1-16
}
espejo() {   # espejo ORIGEN DESTINO [nombres a conservar…] — como «rsync -a --delete --exclude …»
  # Copia ORIGEN encima de DESTINO y luego borra en DESTINO lo que ya no existe en ORIGEN.
  # Lo que coincide con los nombres a conservar (p. ej. node_modules, .env) nunca se borra.
  local src="$1" dst="$2"; shift 2
  local -a filtro=() p
  for p in "$@"; do filtro+=(-name "$p" -o); done
  (( ${#filtro[@]} )) && filtro=( \( "${filtro[@]:0:${#filtro[@]}-1}" \) -prune -o )
  mkdir -p "$dst"
  cp -a "$src/." "$dst/"
  comm -13 <(cd "$src" && find . -mindepth 1 "${filtro[@]}" -print | LC_ALL=C sort) \
           <(cd "$dst" && find . -mindepth 1 "${filtro[@]}" -print | LC_ALL=C sort) \
    | LC_ALL=C sort -r | while IFS= read -r x; do rm -rf -- "${dst:?}/$x"; done
}
sincronizar_codigo() {   # $1 = raíz origen con backend/ frontend/ ingesta/
  local o="$1"
  espejo "$o/backend"  "$P/backend"  node_modules .env '*.env' archivos_privados
  espejo "$o/frontend" "$P/frontend" node_modules dist .env.local
  espejo "$o/ingesta"  "$P/ingesta"  .env '*.env' venv .venv __pycache__ '*.log' orquestador.lock
}
publicar_sitio() {  # $1 = carpeta con el build (index.html + assets/)
  [[ -f "$1/index.html" ]] || morir "El build no trae index.html."
  # www está montado en nginx: se actualiza su CONTENIDO (primero lo nuevo, luego se borra lo viejo).
  espejo "$1" "$P/www"
  find "$P/www" -type d -exec chmod 755 {} + ; find "$P/www" -type f -exec chmod 644 {} +
}
reiniciar_api() {
  "${COMPOSE[@]}" up -d --no-build --no-deps api >/dev/null
  # nginx resuelve «api» al arrancar: se recarga para que apunte al contenedor nuevo.
  local web; web="$("${COMPOSE[@]}" ps -q web 2>/dev/null || true)"
  [[ -n "$web" ]] && docker exec "$web" nginx -s reload >/dev/null 2>&1 || true
}

# ── DESHACER ───────────────────────────────────────────────────────────
deshacer() {
  local d
  d="$(ls -dt "$REL"/*/ 2>/dev/null | while read -r x; do [[ -f "$x/.desplegado" ]] && { echo "${x%/}"; break; }; done)"
  [[ -n "$d" && -d "$d/antes" ]] || morir "No hay un despliegue propio que deshacer."
  local corto previo; corto="$(cat "$d/corto")"; previo="$(cat "$d/antes/commit" 2>/dev/null || echo desconocido)"
  azul "▶ Deshaciendo $corto → regresa a ${previo}"

  local tmp; tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' RETURN
  tar -xzf "$d/antes/codigo.tar.gz" -C "$tmp"
  sincronizar_codigo "$tmp"
  publicar_sitio "$tmp/www"
  cp -p "$d/antes/env" "$P/.env"
  docker tag "$API_IMG:antes-$corto" "$API_IMG:latest"
  reiniciar_api
  if [[ "$previo" != desconocido ]] && ! esperar_version "$previo"; then
    morir "Restauré los archivos pero el API no contesta con $previo. Revisa: docker compose -f $P/compose.yaml logs --tail 60 api"
  fi
  mv "$d/.desplegado" "$d/.deshecho"
  echo "$previo" > "$REL/ACTUAL"
  verde "  ✓ Deshecho. Está corriendo ${previo}."
}

# ── DESPLEGAR ──────────────────────────────────────────────────────────
desplegar() {
  local COMMIT="$1" CORTO="$2" DOMINIO="$3"
  [[ "$COMMIT" =~ ^[0-9a-f]{40}$ && "$CORTO" =~ ^[0-9a-f]{7,12}$ ]] || morir "Commit inválido."
  local R="$REL/$COMMIT" F
  F="$R/fuente"
  [[ -f "$R/fuente.tar.gz" ]] || morir "No llegó el paquete de la versión."
  [[ -f "$R/.desplegado" ]] && azul "  (esta versión ya se había desplegado; se vuelve a publicar)"
  echo "$CORTO" > "$R/corto"
  exec > >(tee -a "$R/despliegue.log") 2>&1
  echo "──── $(date -Is) · desplegar $CORTO"

  azul "▶ 1/6  Desempacando la fuente…"
  rm -rf "$F"; mkdir -p "$F"
  tar -xzf "$R/fuente.tar.gz" -C "$F"
  [[ -f "$F/backend/package.json" && -f "$F/backend/Dockerfile" && -f "$F/frontend/package.json" ]] \
    || morir "La fuente no trae backend/Dockerfile o los package.json."

  azul "▶ 2/6  Construyendo el frontend (contenedor temporal $NODE_IMG)…"
  if ! grep -qx 'VITE_API_URL=/api-inteli' "$F/frontend/.env.production" 2>/dev/null; then
    echo "    · .env.production ausente o distinto → VITE_API_URL=/api-inteli"
    echo 'VITE_API_URL=/api-inteli' > "$F/frontend/.env.production"
  fi
  if ! docker run --rm -e CI=1 -v "$F/frontend:/app" -w /app "$NODE_IMG" \
        sh -c 'npm ci --no-audit --no-fund && npm run build' > "$R/frontend-build.log" 2>&1; then
    tail -25 "$R/frontend-build.log"; morir "Falló el build del frontend (log: $R/frontend-build.log). No se tocó nada."
  fi
  rm -rf "$F/frontend/node_modules"
  if grep -rqs "localhost:3001" "$F/frontend/dist/"; then
    morir "El build quedó con 'localhost:3001'. No se publicó nada."
  fi
  grep -rqs "/api-inteli" "$F/frontend/dist/" || rojo "    ⚠ No encontré '/api-inteli' en el bundle; revisa antes de confiarte."
  verde "    ✓ frontend OK"

  azul "▶ 3/6  Construyendo la imagen del API ($API_IMG:$CORTO)…"
  if ! docker build --pull=false --build-arg "INTELI_RELEASE_COMMIT=$CORTO" -t "$API_IMG:$CORTO" "$F/backend" \
        > "$R/api-build.log" 2>&1; then
    tail -25 "$R/api-build.log"; morir "Falló la imagen del API (log: $R/api-build.log). No se tocó nada."
  fi
  verde "    ✓ imagen del API lista"

  local H_NUEVA H_ACTUAL WORKER=no
  H_NUEVA="$(huella_ingesta "$F")"; H_ACTUAL="$(huella_ingesta "$P")"
  if [[ "$H_NUEVA" != "$H_ACTUAL" ]]; then
    WORKER=si
    azul "    · ingesta/ cambió → imágenes de ingesta $CORTO (la de monitoreo tarda varios minutos)…"
    local CTX="$R/contexto-ingesta"
    rm -rf "$CTX"; mkdir -p "$CTX"
    cp -a "$F/ingesta" "$CTX/ingesta"; cp -a "$P/jobs" "$CTX/jobs"
    cp "$P/jobs/Dockerfile.dockerignore" "$CTX/.dockerignore"
    if ! { docker build -f "$CTX/jobs/Dockerfile" --target daily -t "$WD_IMG:$CORTO" "$CTX" \
           && docker build -f "$CTX/jobs/Dockerfile" --target monitoring -t "$W_IMG:$CORTO" "$CTX"; } \
           > "$R/ingesta-build.log" 2>&1; then
      tail -25 "$R/ingesta-build.log"; morir "Falló la imagen de ingesta (log: $R/ingesta-build.log). No se tocó nada."
    fi
    rm -rf "$CTX"
    verde "    ✓ imágenes de ingesta listas"
  else
    echo "    · ingesta/ sin cambios: se conservan sus imágenes"
  fi

  azul "▶ 4/6  Guardando el estado actual (para deshacer)…"
  rm -rf "$R/antes"; mkdir -p "$R/antes"
  local PREVIO; PREVIO="$(version_nginx)"; echo "${PREVIO:-desconocido}" > "$R/antes/commit"
  tar -czf "$R/antes/codigo.tar.gz" -C "$P" --exclude node_modules --exclude '._*' backend frontend ingesta www
  cp -p "$P/.env" "$R/antes/env"
  docker tag "$API_IMG:latest" "$API_IMG:antes-$CORTO"
  echo "    · versión previa: ${PREVIO:-desconocida}"

  azul "▶ 5/6  Publicando…"
  sincronizar_codigo "$F"
  publicar_sitio "$F/frontend/dist"
  if [[ $WORKER == si ]]; then
    fijar_var "$P/.env" INTELI_WORKER_IMAGE "$W_IMG:$CORTO"
    fijar_var "$P/.env" INTELI_WORKER_DAILY_IMAGE "$WD_IMG:$CORTO"
  fi
  docker tag "$API_IMG:$CORTO" "$API_IMG:latest"
  reiniciar_api

  azul "▶ 6/6  Verificando (API a través de nginx)…"
  if ! esperar_version "$CORTO"; then
    rojo "  ✗ El API nuevo no contestó bien. Regresando a la versión previa…"
    "${COMPOSE[@]}" logs --tail 40 api || true
    touch "$R/.desplegado"
    deshacer
    exit 1
  fi
  verde "  ✓ $CORTO contesta en /api-inteli/api/version y /api/health"

  local EXT
  EXT="$(curl -fsS -m 8 "https://$DOMINIO/api-inteli/api/version" 2>/dev/null | sed -n 's/.*"commit":"\([^"]*\)".*/\1/p' || true)"
  if [[ "$EXT" == "$CORTO" ]]; then
    verde "  ✓ https://$DOMINIO también contesta $CORTO"
  else
    echo "  · https://$DOMINIO contesta: ${EXT:-sin respuesta} (normal si el dominio aún no está en Caddy)"
  fi

  rm -f "$R/.deshecho"; touch "$R/.desplegado"
  echo "$CORTO" > "$REL/ACTUAL"
  rm -rf "$F/frontend/dist"   # el sitio ya está en www/ y respaldado en la siguiente versión

  # Limpieza: solo versiones propias (las que tienen .desplegado o .deshecho), conservando las más recientes.
  local N="${CONSERVAR_VERSIONES:-5}" i=0 x c
  while read -r x; do
    x="${x%/}"; [[ -f "$x/.desplegado" || -f "$x/.deshecho" ]] || continue
    i=$((i+1)); (( i <= N )) && continue
    c="$(cat "$x/corto" 2>/dev/null || true)"
    if [[ -n "$c" && "$c" != "$CORTO" ]]; then
      docker rmi "$API_IMG:$c" "$API_IMG:antes-$c" "$W_IMG:$c" "$WD_IMG:$c" >/dev/null 2>&1 || true
    fi
    rm -rf -- "$x"
  done < <(ls -dt "$REL"/*/ 2>/dev/null)
}

case "$ACCION" in
  desplegar) shift; desplegar "$@" ;;
  deshacer)  deshacer ;;
  *) morir "Uso: remoto_desplegar.sh desplegar <commit> <corto> <dominio> | deshacer" ;;
esac
