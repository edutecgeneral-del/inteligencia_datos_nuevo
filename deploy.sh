#!/usr/bin/env bash
#
# deploy.sh — Publica el Tablero (Inteligencia de datos) en el VPS.
#
#   Uso:   ./deploy.sh "mensaje de commit"
#
#   Flujo:
#     1) En tu WSL: valida rama dev, commitea y pushea a GitHub (origin/dev).
#     2) Por SSH en el VPS: git pull, build del frontend, publica el dist en
#        /var/www/inteli_datos (con respaldo), y reinicia el backend en pm2.
#
#   La base de datos vive en Supabase (nube): este script NO toca esquema ni datos,
#   sólo mueve código de front y back.
#
#   Guardas de seguridad (evitan la regresión de VITE_API_URL -> localhost:3001):
#     · Antes del build, asegura frontend/.env.production = /api-inteli.
#     · Después del build, aborta ANTES de publicar si el bundle quedó con localhost:3001.
#
set -euo pipefail

# ─────────────────────────── Configuración ───────────────────────────
VPS="root@srv1581940.hstgr.cloud"   # <-- si usas IP/alias distinto, cámbialo aquí
RAMA="dev"
REPO_VPS="/root/inteligencia_datos"
WEBROOT="/var/www/inteli_datos"     # donde nginx sirve /inteli_datos
PM2_APP="inteli-backend"
API_URL_ESPERADO="/api-inteli"      # valor correcto de VITE_API_URL en producción
# ──────────────────────────────────────────────────────────────────────

rojo()  { printf '\033[0;31m%s\033[0m\n' "$*"; }
verde() { printf '\033[0;32m%s\033[0m\n' "$*"; }
azul()  { printf '\033[0;34m%s\033[0m\n' "$*"; }

# ── 0) Argumentos ──
if [[ $# -lt 1 || -z "${1// }" ]]; then
  rojo "Falta el mensaje de commit."
  echo  "Uso: ./deploy.sh \"lo que cambiaste\""
  exit 1
fi
MSG="$1"

# ── 1) Lado WSL: rama correcta y push ──
azul "▶ 1/4  Validando repo local…"
RAMA_ACTUAL="$(git rev-parse --abbrev-ref HEAD)"
if [[ "$RAMA_ACTUAL" != "$RAMA" ]]; then
  rojo "Estás en '$RAMA_ACTUAL', no en '$RAMA'. Cambia de rama o ajusta el script."
  exit 1
fi

if [[ -n "$(git status --porcelain)" ]]; then
  azul "  Cambios detectados → commit"
  git add -A
  git commit -m "$MSG"
else
  azul "  No hay cambios locales para commitear (sólo se hará pull en el VPS)."
fi

azul "▶ 2/4  Empujando a GitHub (origin/$RAMA)…"
git push origin "$RAMA"
verde "  ✓ push OK"

# ── 2) Lado VPS: pull + build + publicar + restart ──
azul "▶ 3/4  Desplegando en el VPS…"

ssh "$VPS" REPO="$REPO_VPS" WEBROOT="$WEBROOT" RAMA="$RAMA" PM2_APP="$PM2_APP" API_URL_ESPERADO="$API_URL_ESPERADO" 'bash -s' <<'REMOTO'
set -euo pipefail
rojo()  { printf '\033[0;31m%s\033[0m\n' "$*"; }
verde() { printf '\033[0;32m%s\033[0m\n' "$*"; }

cd "$REPO"

# Guardar cualquier cambio local del VPS para que el pull no falle ni se pierda nada
if [[ -n "$(git status --porcelain)" ]]; then
  echo "  · Guardando cambios locales del VPS (git stash)…"
  git stash push -u -m "deploy-autostash $(date +%F_%T)" || true
fi

echo "  · git pull origin $RAMA"
git pull --ff-only origin "$RAMA"

# El .env del backend NO se toca (está en .gitignore). Verificamos que exista.
if [[ ! -f "$REPO/backend/.env" ]]; then
  rojo "  ✗ Falta backend/.env en el VPS — abortando antes de reiniciar."
  exit 1
fi

# Backend: instalar sólo si cambió el lock
echo "  · Backend: dependencias"
cd "$REPO/backend"
if ! git diff --quiet HEAD@{1} HEAD -- package-lock.json 2>/dev/null; then
  npm ci --omit=dev
else
  echo "    (sin cambios en package-lock.json)"
fi

# Frontend: build
echo "  · Frontend: build"
cd "$REPO/frontend"

# ── GUARDA 1: VITE_API_URL correcto ANTES de construir ──
# Si .env.production falta o no apunta a $API_URL_ESPERADO, lo fijamos.
# (Esto evita que el bundle caiga al fallback http://localhost:3001.)
if [[ ! -f .env.production ]] || ! grep -q "^VITE_API_URL=${API_URL_ESPERADO}\$" .env.production; then
  echo "    · .env.production ausente o incorrecto → fijando VITE_API_URL=${API_URL_ESPERADO}"
  echo "VITE_API_URL=${API_URL_ESPERADO}" > .env.production
fi

npm ci
npm run build

# ── GUARDA 2: verificar el bundle ANTES de publicar ──
# Si se coló 'localhost:3001' en el dist, abortamos SIN tocar el webroot.
if grep -rqs "localhost:3001" dist/ 2>/dev/null; then
  rojo "  ✗ El build quedó con 'localhost:3001' en el bundle — abortando ANTES de publicar."
  rojo "    (el webroot NO se tocó; revisa frontend/.env.production y vuelve a desplegar)"
  exit 1
fi
if ! grep -rqs "${API_URL_ESPERADO}" dist/ 2>/dev/null; then
  rojo "  ⚠ No encontré '${API_URL_ESPERADO}' en el bundle — revisa el build antes de confiarte."
fi
verde "    ✓ bundle OK (${API_URL_ESPERADO}, sin localhost)"

# Publicar el dist en el webroot de nginx, con respaldo de la versión anterior
echo "  · Publicando en $WEBROOT"
TS="$(date +%Y%m%d-%H%M%S)"
if [[ -d "$WEBROOT" ]]; then
  cp -a "$WEBROOT" "${WEBROOT}.bak-${TS}"
  # conservar sólo los 3 respaldos más recientes
  ls -dt "${WEBROOT}.bak-"* 2>/dev/null | tail -n +4 | xargs -r rm -rf
fi
mkdir -p "$WEBROOT"
# rsync con --delete dentro del webroot: deja el dir igual al dist nuevo
rsync -a --delete "$REPO/frontend/dist/" "$WEBROOT/"
chown -R www-data:www-data "$WEBROOT" 2>/dev/null || true

# Reiniciar backend
echo "  · Reiniciando pm2: $PM2_APP"
pm2 restart "$PM2_APP" --update-env
pm2 save >/dev/null 2>&1 || true

# Verificación: el backend responde local
sleep 1
if curl -fsS -o /dev/null "http://localhost:3001/" 2>/dev/null \
   || curl -fsS -o /dev/null "http://localhost:3001/api/geoportal/seccion-base" 2>/dev/null; then
  verde "  ✓ Backend responde"
else
  rojo  "  ⚠ El backend no respondió al chequeo (revisa: pm2 logs $PM2_APP). El frontend ya quedó publicado."
fi

verde "  ✓ Deploy en el VPS completado"
REMOTO

verde "▶ 4/4  ✓ Listo. Recarga con Ctrl+Shift+R."
echo   "   Si algo salió mal, en el VPS hay respaldo: ${WEBROOT}.bak-*"
