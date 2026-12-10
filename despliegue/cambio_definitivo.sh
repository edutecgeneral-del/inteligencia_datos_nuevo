#!/usr/bin/env bash
#
# despliegue/cambio_definitivo.sh — Pasa la operación del Tablero de Supabase + srv1581940 a srv2200047.
#
#   ./despliegue/cambio_definitivo.sh --prueba          solo revisa (conexión, estructura, conteos). No cambia nada.
#   ./despliegue/cambio_definitivo.sh                   el cambio completo (pide escribir CAMBIO para seguir)
#   ./despliegue/cambio_definitivo.sh --revertir-viejo  regresa el servidor viejo a como estaba (crones, pm2, sitio)
#
# El cambio completo:
#   1) PRUEBA      conexión a Supabase desde srv2200047 y columnas de core/geo idénticas
#   2) CONGELAR    servidor viejo: comenta sus crones de ingesta, detiene inteli-backend (pm2) y su
#                  /inteli_datos redirige a campaña360. Supabase queda intacto como archivo histórico.
#   3) CARGAR      srv2200047: copia TODOS los datos de core y geo de Supabase a la base local en una
#                  sola transacción, verificada tabla por tabla (si no cuadra, ROLLBACK). Respaldo antes.
#   4) ACTIVAR     srv2200047: llaves de monitoreo, timers de ingesta encendidos, Gestión con ventana de
#                  72 h, e inteligenciaelectoral.agoraabierta.com.mx redirige a campaña360.
#
# Las contraseñas (Supabase, SocialVault, Brandwatch) pasan de un servidor al otro por SSH a través de
# tu WSL sin mostrarse ni guardarse aquí; en srv2200047 viven en /run (memoria) y se borran al terminar.
# Se puede repetir: lo que ya está hecho se detecta y se salta (la carga se vuelve a hacer completa).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."
source despliegue/config.sh

rojo()  { printf '\033[0;31m%s\033[0m\n' "$*"; }
verde() { printf '\033[0;32m%s\033[0m\n' "$*"; }
azul()  { printf '\033[0;34m%s\033[0m\n' "$*"; }
mkdir -p "$HOME/.ssh"

if [[ "${1:-}" == "--revertir-viejo" ]]; then
  remotoviejo despliegue/remoto_cambio_viejo.sh revertir
  exit 0
fi
[[ -z "${1:-}" || "${1:-}" == "--prueba" ]] || { rojo "Opción desconocida: $1"; exit 1; }

# ── credenciales: del servidor viejo a /run/inteli-cambio en srv2200047 (sin mostrarlas) ──
limpiar() { sshv "rm -rf /run/inteli-cambio" >/dev/null 2>&1 || true; }
trap limpiar EXIT

azul "▶ Leyendo credenciales en el servidor viejo (no se muestran)…"
URL="$(sshviejo "grep -m1 -E '^DATABASE_URL=' /root/inteligencia_datos/backend/.env | cut -d= -f2-" | tr -d '\r' || true)"
URL="${URL#\"}"; URL="${URL%\"}"; URL="${URL#\'}"; URL="${URL%\'}"
[[ "$URL" == postgres* ]] || { rojo "  ✗ No encontré DATABASE_URL en /root/inteligencia_datos/backend/.env del servidor viejo."; exit 1; }
MONI="$(sshviejo "grep -E '^(SOCIALVAULT_API_KEY|SOCIAVAULT_API_KEY|BRANDWATCH_[A-Z_]+)=' /root/inteligencia_datos/ingesta/monitoreo/.env 2>/dev/null" | tr -d '\r' \
        | awk -F= '{k=$1; v[k]=$0} END{for (k in v) print v[k]}' || true)"
sshv "umask 077; mkdir -p /run/inteli-cambio && cat > /run/inteli-cambio/supabase.url" <<< "$URL"
sshv "umask 077; cat > /run/inteli-cambio/monitoreo.env" <<< "$MONI"
unset URL MONI
echo "  · listas en srv2200047 (/run/inteli-cambio, se borran al terminar)"

remoto despliegue/remoto_cambio_nuevo.sh prueba
if [[ "${1:-}" == "--prueba" ]]; then
  verde "✓ Prueba terminada. Si todo salió en verde:  ./despliegue/cambio_definitivo.sh"
  exit 0
fi

echo
rojo "Esto congela el servidor viejo y REEMPLAZA los datos de srv2200047 con los de Supabase."
read -r -p "Escribe CAMBIO para continuar: " RESP
[[ "$RESP" == "CAMBIO" ]] || { echo "Cancelado. No se cambió nada."; exit 1; }

remotoviejo despliegue/remoto_cambio_viejo.sh congelar
if ! remoto despliegue/remoto_cambio_nuevo.sh cargar; then
  rojo "La carga no se completó; srv2200047 quedó como estaba y el servidor viejo sigue congelado."
  rojo "Puedes repetir:  ./despliegue/cambio_definitivo.sh     o regresar el viejo:  ./despliegue/cambio_definitivo.sh --revertir-viejo"
  exit 1
fi
remoto despliegue/remoto_cambio_nuevo.sh activar

echo
verde "✓ Cambio definitivo hecho. El Tablero opera en https://$DOMINIO_VISIBLE/inteli_datos/ con su propia base."
echo  "  · Supabase quedó intacto (solo lectura de hoy en adelante; no se borra nada)."
echo  "  · Cambios de base desde ahora:  ./migrar.sh archivo.sql   (ensayo)  →  --aplicar"
