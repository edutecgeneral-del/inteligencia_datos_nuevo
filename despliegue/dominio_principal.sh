#!/usr/bin/env bash
#
# despliegue/dominio_principal.sh — Deja campaña360 (con ñ) como dominio principal del Tablero.
#
#   ./despliegue/dominio_principal.sh
#
#   https://campaña360.agoraabierta.com.mx          → la app (en la barra se queda con ñ)
#   https://campana360.agoraabierta.com.mx          → redirige a campaña360, conservando la ruta
#   https://inteligenciaelectoral.agoraabierta.com.mx → redirige a campaña360
#   servidor viejo (/inteli_datos)                  → su página de mudanza apunta a campaña360
#   CORS del API                                    → https://campaña360… (en punycode)
#
# Redirecciones temporales (302), para que ningún navegador las guarde. Se puede repetir: si ya está,
# solo verifica. Detalle y precauciones en despliegue/remoto_dominio_principal.sh.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source despliegue/config.sh
azul()  { printf '\033[0;34m%s\033[0m\n' "$*"; }
verde() { printf '\033[0;32m%s\033[0m\n' "$*"; }
mkdir -p "$HOME/.ssh"

remoto despliegue/remoto_dominio_principal.sh "$DOMINIO" "$DOMINIO_ALTERNO"

azul "▶ Servidor viejo: su página de mudanza apunta a $DOMINIO_VISIBLE…"
sshviejo "f=/var/www/inteli_datos/index.html
if [ -f /var/www/inteli_datos/.redireccion-campana360 ] && grep -q '$DOMINIO_ALTERNO' \"\$f\"; then
  cp -p \"\$f\" /root/inteli-cambio/index.html.antes-dominio-principal
  sed -i -e 's#>https://$DOMINIO_ALTERNO/#>https://$DOMINIO_VISIBLE/#g' -e 's#https://$DOMINIO_ALTERNO#https://$DOMINIO#g' \"\$f\"
  echo '  · actualizada'
else
  echo '  · sin cambios (ya apuntaba o no está la página de mudanza)'
fi" < /dev/null

verde "✓ Dominio principal: https://$DOMINIO_VISIBLE/inteli_datos/"
