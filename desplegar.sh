#!/usr/bin/env bash
#
# desplegar.sh — Publica el Tablero: tu WSL → GitHub → srv2200047.
#
#   ./desplegar.sh "lo que cambiaste"     commit local + push a GitHub + publicar en el servidor
#   ./desplegar.sh --deshacer             regresa al estado previo al último despliegue
#   ./desplegar.sh --estado               qué versión está corriendo y cuáles hay guardadas
#   ./desplegar.sh --respaldar-repo       copia TODO el historial de git también al servidor (opcional)
#
# Flujo:
#   1) En tu WSL: valida la rama y hace commit.
#   2) GitHub: git push a origin/dev y comprueba que GitHub quedó en ese mismo commit. Si el push
#      falla (sin red, o alguien subió cambios antes), se detiene: NO se publica nada.
#   3) Empaca SOLO backend/, frontend/ e ingesta/ de ese commit (sin node_modules ni archivos de Mac),
#      lo sube por SSH a /opt/inteli-datos/releases/<commit>/ y comprueba su huella.
#      (El servidor no necesita credenciales de GitHub: recibe exactamente el commit que ya está allá.)
#   4) En el servidor (despliegue/remoto_desplegar.sh): build del frontend en un contenedor de Node,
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
azul "▶ 1/4  Validando repo local…"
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

# ── 2) GitHub ──
azul "▶ 2/4  Subiendo a GitHub ($REMOTO_GIT/$RAMA)…"
if ! git push -q "$REMOTO_GIT" "$RAMA"; then
  rojo "  ✗ No se pudo subir a GitHub. No se publicó nada en el servidor."
  rojo "    Si dice «rejected»: alguien subió cambios antes →  git pull --rebase $REMOTO_GIT $RAMA  y vuelve a correr."
  exit 1
fi
EN_GITHUB="$(git ls-remote "$REMOTO_GIT" "refs/heads/$RAMA" | cut -f1)"
[[ "$EN_GITHUB" == "$COMMIT" ]] || { rojo "  ✗ GitHub quedó en ${EN_GITHUB:0:7}, no en $CORTO. No se publicó nada."; exit 1; }
verde "  ✓ GitHub en $CORTO"

PAQ="$(mktemp --suffix=.tar.gz)"; trap 'rm -f "$PAQ"' EXIT
git archive --format=tar.gz -o "$PAQ" "$COMMIT" backend frontend ingesta
SUMA="$(sha256sum "$PAQ" | cut -d' ' -f1)"

# ── 3) Subir al servidor ──
azul "▶ 3/4  Subiendo la versión ($(du -h "$PAQ" | cut -f1)) a $VPS…"
R="$DIR_REMOTO/releases/$COMMIT"
sshv "mkdir -p -m 700 '$R' && cat > '$R/fuente.tar.gz' && echo '$SUMA  $R/fuente.tar.gz' | sha256sum -c --quiet" < "$PAQ" \
  || { rojo "  ✗ La subida falló o llegó incompleta. No se tocó nada en el servidor."; exit 1; }
verde "  ✓ subida y huella OK"

# ── 4) Publicar en el servidor ──
azul "▶ 4/4  Publicando en el servidor…"
remoto despliegue/remoto_desplegar.sh desplegar "$COMMIT" "$CORTO" "$DOMINIO"

verde "✓ Listo: $CORTO en https://$DOMINIO_VISIBLE/  ·  recarga con Ctrl+Shift+R."
echo  "  Si algo no te gusta:  ./desplegar.sh --deshacer"
