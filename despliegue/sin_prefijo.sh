#!/usr/bin/env bash
#
# despliegue/sin_prefijo.sh — La app pasa a la raíz del dominio (sin /inteli_datos).
#
#   ./despliegue/sin_prefijo.sh
#
#   https://campaña360.agoraabierta.com.mx/          → la app
#   https://campaña360.agoraabierta.com.mx/dl30-8    → enlace de entrada del cliente
#   …/inteli_datos/…  (direcciones viejas)           → la misma ruta sin el prefijo (302)
#
# Instala despliegue/web.nginx.conf en el servidor. Va ANTES de desplegar el frontend nuevo: con el
# nginx nuevo, el frontend viejo sigue funcionando (sus /inteli_datos/assets/… se redirigen), y el
# frontend nuevo (base «/») ya encuentra sus archivos. Se puede repetir: si ya está, solo verifica.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source despliegue/config.sh
mkdir -p "$HOME/.ssh"
sshv "mkdir -p -m 700 $DIR_REMOTO/releases/herramientas && cat > $DIR_REMOTO/releases/herramientas/web.nginx.conf" < despliegue/web.nginx.conf
remoto despliegue/remoto_sin_prefijo.sh "$DIR_REMOTO/releases/herramientas/web.nginx.conf"
