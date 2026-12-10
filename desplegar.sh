#!/usr/bin/env bash
#
# desplegar.sh — Publica el Tablero en srv2200047 directo desde tu WSL (sin GitHub).
#
#   ./desplegar.sh "lo que cambiaste"     commit local + publicar
#   ./desplegar.sh --deshacer             regresa al estado previo al último despliegue
#   ./desplegar.sh --estado               qué versión está corriendo y cuáles hay guardadas
#   ./desplegar.sh --respaldar-repo       copia TODO el historial de git al servidor (hazlo cada semana)
#
# Flujo:
#   1) En tu WSL: valida la rama, hace commit (git queda como historial local) y empaca SOLO
#      backend/, frontend/ e ingesta/ de ese commit (sin node_modules ni archivos de Mac).
#   2) Lo sube por SSH a /opt/inteli-datos/releases/<commit>/ y comprueba su huella.
#   3) En el servidor (despliegue/remoto_desplegar.sh): build del frontend en un contenedor de Node,
#      imagen nueva del API (e ingesta si cambió), respaldo de lo actual, cambio, reinicio y
#      verificación de /api/version. Si la versión nueva no contesta bien, se deshace sola.
#
# La base de datos NO se toca aquí: los cambios de esquema van con ./migrar.sh.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
source despliegue/config.sh

rojo()  { printf '\033[0;31m%s\033[0m\n' "$*"; }
verde() { printf '\033[0;32m%s\033[0m\n' "$*"; }
azul()  { printf '\033[0;34m%s\033[0m\n' "$*"; }
mkdir -p "$HOME/.ssh"

case "${1:-}" in
  "" )
    rojo "Falta el mensaje de commit."; echo 'Uso: ./desplegar.sh "lo que cambiaste"   (o --deshacer · --estado · --respaldar-repo)'; exit 1 ;;
  --deshacer )
    azul "▶ Deshaciendo el último despliegue en $VPS…"
    remoto despliegue/remoto_desplegar.sh deshacer
    exit 0 ;;
  --estado )
    sshv "bash -s" <<REMOTO
echo "Corriendo: \$(cat $DIR_REMOTO/releases/ACTUAL 2>/dev/null || echo '¿?') · contesta: \$(curl -fsS -m 6 https://$DOMINIO/api-inteli/api/version 2>/dev/null || echo 'sin respuesta')"
echo "Versiones guardadas (la más reciente primero):"
ls -dt $DIR_REMOTO/releases/*/ 2>/dev/null | while read -r d; do
  e=""; [[ -f "\$d/.desplegado" ]] && e="desplegada"; [[ -f "\$d/.deshecho" ]] && e="deshecha"
  [[ -n "\$e" ]] && printf '  %-8s %-11s %s\n' "\$(cat "\$d/corto")" "\$e" "\$(stat -c %y "\$d" | cut -c1-16)"
done
true
REMOTO
    exit 0 ;;
  --respaldar-repo )
    B="$(mktemp --suffix=.bundle)"; trap 'rm -f "$B"' EXIT
    git bundle create "$B" --all >/dev/null 2>&1
    git bundle verify "$B" >/dev/null
    azul "▶ Subiendo historial completo ($(du -h "$B" | cut -f1))…"
    sshv "mkdir -p -m 700 $DIR_REMOTO/releases/repo && cat > $DIR_REMOTO/releases/repo/inteli_datos.bundle.nuevo && mv $DIR_REMOTO/releases/repo/inteli_datos.bundle.nuevo $DIR_REMOTO/releases/repo/inteli_datos.bundle" < "$B"
    verde "  ✓ En el servidor: $DIR_REMOTO/releases/repo/inteli_datos.bundle  (se recupera con: git clone inteli_datos.bundle)"
    exit 0 ;;
  --* )
    rojo "Opción desconocida: $1"; exit 1 ;;
esac
MSG="$1"

# ── 1) Lado WSL ──
azul "▶ 1/3  Validando repo local…"
RAMA_ACTUAL="$(git rev-parse --abbrev-ref HEAD)"
[[ "$RAMA_ACTUAL" == "$RAMA" ]] || { rojo "Estás en '$RAMA_ACTUAL', no en '$RAMA'."; exit 1; }
for f in backend/Dockerfile backend/package-lock.json frontend/package-lock.json frontend/.env.production despliegue/remoto_desplegar.sh; do
  [[ -f "$f" ]] || { rojo "Falta $f en el repo."; exit 1; }
done
if [[ -n "$(git status --porcelain)" ]]; then
  azul "  Cambios detectados → commit"
  git add -A
  git commit -q -m "$MSG"
else
  azul "  Sin cambios nuevos: se publica el último commit."
fi
COMMIT="$(git rev-parse HEAD)"; CORTO="$(git rev-parse --short=7 HEAD)"
echo "  · commit $CORTO — $(git log -1 --format=%s)"

PAQ="$(mktemp --suffix=.tar.gz)"; trap 'rm -f "$PAQ"' EXIT
git archive --format=tar.gz -o "$PAQ" "$COMMIT" backend frontend ingesta
SUMA="$(sha256sum "$PAQ" | cut -d' ' -f1)"

# ── 2) Subir ──
azul "▶ 2/3  Subiendo la versión ($(du -h "$PAQ" | cut -f1)) a $VPS…"
R="$DIR_REMOTO/releases/$COMMIT"
sshv "mkdir -p -m 700 '$R' && cat > '$R/fuente.tar.gz' && echo '$SUMA  $R/fuente.tar.gz' | sha256sum -c --quiet" < "$PAQ" \
  || { rojo "  ✗ La subida falló o llegó incompleta. No se tocó nada en el servidor."; exit 1; }
verde "  ✓ subida y huella OK"

# ── 3) Publicar en el servidor ──
azul "▶ 3/3  Publicando en el servidor…"
remoto despliegue/remoto_desplegar.sh desplegar "$COMMIT" "$CORTO" "$DOMINIO"

verde "✓ Listo: $CORTO en https://$DOMINIO_VISIBLE/inteli_datos/  ·  recarga con Ctrl+Shift+R."
echo  "  Si algo no te gusta:  ./desplegar.sh --deshacer"
