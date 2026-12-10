# shellcheck shell=bash
# shellcheck disable=SC2034  # variables que usan los scripts que hacen «source» de este archivo
# despliegue/config.sh — datos del servidor de producción (srv2200047 · Hostinger).
# Lo leen desplegar.sh, migrar.sh y despliegue/dominio_campana360.sh. Sin secretos.
VPS="root@srv2200047.hstgr.cloud"
DIR_REMOTO="/opt/inteli-datos"                # proyecto Docker «inteli-datos»
DOMINIO="campana360.agoraabierta.com.mx"      # dominio principal
DOMINIO_ENE="xn--campaa360-p6a.agoraabierta.com.mx"   # campaña360 (con ñ) → redirige al principal
RAMA="dev"
CONSERVAR_VERSIONES=5                         # versiones propias que se guardan en el servidor

# Una sola conexión SSH por corrida (si tu llave pide contraseña, la pide una vez).
SSH_OPTS=(-o ControlMaster=auto -o "ControlPath=$HOME/.ssh/cm-inteli-%r@%h:%p" -o ControlPersist=120 -o ServerAliveInterval=30)

sshv() { ssh "${SSH_OPTS[@]}" "$VPS" "$@"; }

# remoto <script local> [args…] — copia el script a releases/herramientas/ y lo corre allá.
# (Se sube como archivo en vez de «bash -s» para que ningún comando del script se coma su propio texto.)
remoto() {
  local s="$1"; shift
  local d="$DIR_REMOTO/releases/herramientas" n; n="$(basename "$s")"
  sshv "mkdir -p -m 700 '$d' && cat > '$d/$n'" < "$s"
  local args=""; for a in "$@"; do args+=" $(printf '%q' "$a")"; done
  sshv "CONSERVAR_VERSIONES=${CONSERVAR_VERSIONES:-5} bash '$d/$n'$args" < /dev/null
}
