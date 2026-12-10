#!/usr/bin/env bash
# despliegue/remoto_migrar.sh — corre DENTRO de srv2200047 (migrar.sh lo copia a releases/herramientas/ y lo corre).
#
#   bash remoto_migrar.sh <carpeta con migracion.sql> ensayo    ← corre todo y hace ROLLBACK (no cambia nada)
#   bash remoto_migrar.sh <carpeta con migracion.sql> aplicar   ← respaldo completo de la base + una sola transacción
#
# Precauciones:
#   · El archivo no puede traer BEGIN/COMMIT/ROLLBACK propios: la transacción la pone este script.
#   · ON_ERROR_STOP: al primer error se aborta la transacción entera (no queda nada a medias).
#   · Antes de aplicar: pg_dump completo en <carpeta>/antes.dump (se restaura con pg_restore).
#   · Registro en releases/migraciones/registro.tsv; si el mismo archivo (misma huella) ya se aplicó, no se repite.
set -euo pipefail
umask 077

P=/opt/inteli-datos
REG="$P/releases/migraciones/registro.tsv"
rojo()  { printf '\033[0;31m%s\033[0m\n' "$*"; }
verde() { printf '\033[0;32m%s\033[0m\n' "$*"; }
azul()  { printf '\033[0;34m%s\033[0m\n' "$*"; }
morir() { rojo "  ✗ $*"; exit 1; }

D="${1:-}"; MODO="${2:-}"
[[ -d "$D" && -f "$D/migracion.sql" && "$D" == "$P/releases/migraciones/"* ]] || morir "Carpeta de migración inválida."
[[ "$MODO" == ensayo || "$MODO" == aplicar ]] || morir "Modo inválido (ensayo|aplicar)."
SQL="$D/migracion.sql"; NOMBRE="$(cat "$D/nombre")"

exec 8>/run/lock/inteli-datos-desplegar.lock
flock -n 8 || morir "Hay un despliegue o migración corriendo. Espera a que termine."

cd "$P"
DB="$(docker compose -f compose.yaml ps -q database)"
[[ -n "$DB" ]] || morir "El contenedor de la base no está corriendo."
psql_db() { docker exec -i "$DB" psql -X -q -U postgres -d inteli_datos -v ON_ERROR_STOP=1 "$@"; }

if grep -Eiq '^[[:space:]]*(begin|commit|rollback)[[:space:]]*(transaction|work)?[[:space:]]*;' "$SQL"; then
  morir "El archivo trae su propio BEGIN/COMMIT/ROLLBACK. Quítalos: la transacción la controla migrar.sh."
fi

HUELLA="$(sha256sum "$SQL" | cut -c1-16)"
touch "$REG"
if awk -F'\t' -v h="$HUELLA" '$3==h && $4=="aplicada"' "$REG" | grep -q .; then
  morir "Este archivo (huella $HUELLA) ya se aplicó: $(awk -F'\t' -v h="$HUELLA" '$3==h && $4=="aplicada"{print $1}' "$REG" | tail -1)."
fi

if [[ "$MODO" == aplicar ]] && ! awk -F'\t' -v h="$HUELLA" '$3==h && $4=="ensayo-ok"' "$REG" | grep -q .; then
  morir "Primero el ensayo: ./migrar.sh <archivo.sql>  (sin --aplicar). Este archivo exacto aún no tiene un ensayo correcto."
fi

azul "▶ $NOMBRE · huella $HUELLA · modo $MODO"
echo "  · base: $(psql_db -tAc "select current_database()||' · '||version()" | cut -c1-60)"

if [[ "$MODO" == aplicar ]]; then
  azul "▶ Respaldo completo de la base antes de aplicar…"
  docker exec "$DB" pg_dump -U postgres -d inteli_datos -Fc > "$D/antes.dump"
  [[ -s "$D/antes.dump" && "$(head -c5 "$D/antes.dump")" == PGDMP ]] || morir "El respaldo salió vacío o dañado. No se aplicó nada."
  verde "  ✓ respaldo: $D/antes.dump ($(du -h "$D/antes.dump" | cut -f1))"
  FIN="COMMIT;"
else
  FIN="ROLLBACK;"
fi

SALIDA="$D/$MODO.log"
if { echo "BEGIN;"; cat "$SQL"; echo; echo "$FIN"; } | psql_db > "$SALIDA" 2>&1; then
  printf '%s\t%s\t%s\t%s\n' "$(date -Is)" "$NOMBRE" "$HUELLA" "$( [[ $MODO == aplicar ]] && echo aplicada || echo ensayo-ok )" >> "$REG"
  cat "$SALIDA"
  if [[ "$MODO" == aplicar ]]; then
    verde "  ✓ Aplicada en una sola transacción."
    echo  "    Si hubiera que regresar TODA la base al momento previo (borra lo capturado después):"
    echo  "    cd $P && docker compose -f compose.yaml exec -T database pg_restore -U postgres -d inteli_datos --clean --if-exists < $D/antes.dump"
  else
    verde "  ✓ Ensayo correcto: corrió completo y se hizo ROLLBACK (la base no cambió)."
  fi
else
  printf '%s\t%s\t%s\t%s\n' "$(date -Is)" "$NOMBRE" "$HUELLA" "fallo-$MODO" >> "$REG"
  cat "$SALIDA"
  morir "Falló: se abortó la transacción completa, la base quedó igual que antes."
fi
