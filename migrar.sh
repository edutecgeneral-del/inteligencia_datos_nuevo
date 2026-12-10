#!/usr/bin/env bash
#
# migrar.sh — Cambios de esquema/datos en la base de srv2200047 (PostgreSQL en Docker).
#
#   ./migrar.sh ruta/archivo.sql            ENSAYO: corre todo y hace ROLLBACK (no cambia nada)
#   ./migrar.sh ruta/archivo.sql --aplicar  respaldo completo de la base + una sola transacción
#
# Siempre primero el ensayo; si sale bien, el mismo archivo con --aplicar.
# Reglas del archivo: sin BEGIN/COMMIT propios (la transacción la pone este script).
# En el servidor queda todo en releases/migraciones/<fecha>_<nombre>/ (sql, log y antes.dump).
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")"
source despliegue/config.sh
rojo() { printf '\033[0;31m%s\033[0m\n' "$*"; }

SQL="${1:-}"; MODO=ensayo
[[ "${2:-}" == "--aplicar" ]] && MODO=aplicar
[[ -f "$SQL" ]] || { rojo "Uso: ./migrar.sh archivo.sql [--aplicar]"; exit 1; }

NOMBRE="$(basename "$SQL" .sql)"; NOMBRE="${NOMBRE//[^A-Za-z0-9_.-]/_}"
D="$DIR_REMOTO/releases/migraciones/$(date +%Y%m%dT%H%M%S)_${MODO}_$NOMBRE"
sshv "mkdir -p -m 700 '$D' && cat > '$D/migracion.sql' && echo '$NOMBRE' > '$D/nombre'" < "$SQL"
remoto despliegue/remoto_migrar.sh "$D" "$MODO"

if [[ $MODO == ensayo ]]; then
  echo; echo "Si el ensayo salió bien:  ./migrar.sh $(printf %q "$SQL") --aplicar"
fi
