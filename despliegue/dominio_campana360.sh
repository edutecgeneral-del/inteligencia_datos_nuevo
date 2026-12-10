#!/usr/bin/env bash
#
# despliegue/dominio_campana360.sh — Alta (una sola vez) del dominio principal en el Caddy de srv2200047.
#
#   ./despliegue/dominio_campana360.sh
#
#   campana360.agoraabierta.com.mx        → la app
#   xn--campaa360-p6a.agoraabierta.com.mx → (campaña360, con ñ) redirige siempre al principal
#   CORS del API                          → https://campana360.agoraabierta.com.mx
#
# No modifica ningún otro sitio de Caddy; valida antes de escribir, respalda y, si la recarga
# falla, deja el original. Si ya está dado de alta, solo verifica. Ver despliegue/remoto_dominio.sh.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source despliegue/config.sh
remoto despliegue/remoto_dominio.sh "$DOMINIO" "$DOMINIO_ENE"
