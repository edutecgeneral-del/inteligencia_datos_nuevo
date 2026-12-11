# shellcheck shell=bash
# shellcheck disable=SC2034  # variables que usan los scripts que hacen «source» de este archivo
# despliegue/config.sh — datos del servidor de producción (srv2200047 · Hostinger).
# Lo leen desplegar.sh, migrar.sh y los scripts de despliegue/. Sin secretos.
VPS="root@srv2200047.hstgr.cloud"
DIR_REMOTO="/opt/inteli-datos"                # proyecto Docker «inteli-datos»
# Dominio principal: campaña360 (con ñ). En DNS, Caddy y curl va en su forma ASCII (punycode);
# el navegador lo muestra como campaña360. La versión sin ñ redirige a esta.
DOMINIO="xn--campaa360-p6a.agoraabierta.com.mx"
DOMINIO_VISIBLE="campaña360.agoraabierta.com.mx"
DOMINIO_ALTERNO="campana360.agoraabierta.com.mx"     # sin ñ → redirige al principal
RAMA="dev"
REMOTO_GIT="origin"                           # GitHub: edutecgeneral-del/inteligencia_datos_nuevo

# Servidor viejo (srv1581940): solo para el cambio definitivo y su reversa.
VPS_VIEJO="root@srv1581940.hstgr.cloud"
CONSERVAR_VERSIONES=5                         # versiones propias que se guardan en el servidor

# Una sola conexión SSH por corrida (si tu llave pide contraseña, la pide una vez).
SSH_OPTS=(-o ControlMaster=auto -o "ControlPath=$HOME/.ssh/cm-inteli-%r@%h:%p" -o ControlPersist=120 -o ServerAliveInterval=30)

sshv() { ssh "${SSH_OPTS[@]}" "$VPS" "$@"; }
sshviejo() { ssh "${SSH_OPTS[@]}" "$VPS_VIEJO" "$@"; }

# remoto <script local> [args…] — copia el script a releases/herramientas/ y lo corre allá.
# (Se sube como archivo en vez de «bash -s» para que ningún comando del script se coma su propio texto.)
remoto() { _remoto sshv "$@"; }
remotoviejo() { _remoto sshviejo "$@"; }
_remoto() {
  local con="$1" s="$2"; shift 2
  local d="$DIR_REMOTO/releases/herramientas" n; n="$(basename "$s")"
  [[ $con == sshviejo ]] && d="/root/inteli-cambio"
  "$con" "mkdir -p -m 700 '$d' && cat > '$d/$n'" < "$s"
  local args=""; for a in "$@"; do args+=" $(printf '%q' "$a")"; done
  "$con" "CONSERVAR_VERSIONES=${CONSERVAR_VERSIONES:-5} bash '$d/$n'$args" < /dev/null
}
