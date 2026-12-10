#!/usr/bin/env bash
# despliegue/remoto_cambio_nuevo.sh — corre DENTRO de srv2200047 (lo copia y corre cambio_definitivo.sh).
#
#   bash remoto_cambio_nuevo.sh prueba    ← conexión a Supabase y comparación de estructura (no cambia nada)
#   bash remoto_cambio_nuevo.sh cargar    ← copia TODOS los datos de core y geo de Supabase a la base local
#   bash remoto_cambio_nuevo.sh activar   ← llaves de monitoreo, timers de ingesta, redirección del dominio viejo
#
# «cargar» es solo de DATOS: la estructura local (tablas, funciones, permisos, dueños) no se toca, y se exige
# que las columnas de core y geo sean idénticas a las de Supabase antes de empezar. Pasos:
#   1) pg_dump --data-only de core y geo desde Supabase (conteos antes y después: si cambiaron, alguien
#      sigue escribiendo y se aborta)      2) respaldo completo de la base local
#   3) en UNA transacción: TRUNCATE de core y geo + carga + comparación de conteos tabla por tabla
#      contra Supabase; si una sola tabla no cuadra, ROLLBACK y la base queda como estaba.
# Supabase solo se lee. Las credenciales llegan en /run/inteli-cambio/ (las pone cambio_definitivo.sh)
# y nunca se imprimen.
set -euo pipefail
umask 077

P=/opt/inteli-datos
C="$P/releases/cambio"
S=/run/inteli-cambio
DOM="xn--campaa360-p6a.agoraabierta.com.mx"   # campaña360 (con ñ), en punycode
VIEJO_DOM="inteligenciaelectoral.agoraabierta.com.mx"
CADDY=escuchagam-caddy-1
TS="$(date +%Y%m%dT%H%M%S)"
rojo()  { printf '\033[0;31m%s\033[0m\n' "$*"; }
verde() { printf '\033[0;32m%s\033[0m\n' "$*"; }
azul()  { printf '\033[0;34m%s\033[0m\n' "$*"; }
morir() { rojo "  ✗ $*"; exit 1; }

cd "$P"
COMPOSE=(docker compose -f compose.yaml)
DBC="$("${COMPOSE[@]}" ps -q database)"; [[ -n "$DBC" ]] || morir "La base local no está corriendo."
IMG="$(docker inspect -f '{{.Image}}' "$DBC")"   # misma imagen (PostgreSQL 17) para hablar con Supabase
mkdir -p "$C"

# ── conexión a Supabase (la URL nunca se imprime) ──
preparar_supabase() {
  [[ -s "$S/supabase.url" ]] || morir "No llegó la conexión a Supabase."
  local u; u="$(head -1 "$S/supabase.url" | tr -d '\r')"; u="${u#\"}"; u="${u%\"}"; u="${u#\'}"; u="${u%\'}"
  u="${u%%\?*}"                   # quita parámetros (p. ej. pgbouncer=true, que libpq no acepta)
  u="${u/:6543\//:5432/}"         # pooler en modo sesión (pg_dump no funciona en modo transacción)
  printf 'SUPA=%s?sslmode=require\n' "$u" > "$S/pg.env"
  supa <<<"select 1" >/dev/null 2>"$S/error.txt" || {
    sed -E 's#postgres(ql)?://[^ ]*#<url>#g' "$S/error.txt" | tail -3
    morir "No me pude conectar a Supabase desde srv2200047. No se cambió nada."; }
}
supa() {   # supa < consulta.sql → resultado sin encabezados
  docker run --rm -i --env-file "$S/pg.env" --entrypoint sh "$IMG" -c 'psql "$SUPA" -X -q -v ON_ERROR_STOP=1 -tA'
}
loc() {    # loc < consulta.sql
  docker exec -i "$DBC" psql -U postgres -d inteli_datos -X -q -v ON_ERROR_STOP=1 -tA
}

Q_ESTRUCTURA="select md5(coalesce(string_agg(t, E'\n' order by t), '')) from (
  select c.table_schema||'.'||c.table_name||'.'||c.column_name||':'||c.data_type t
  from information_schema.columns c
  join information_schema.tables tb on tb.table_schema=c.table_schema and tb.table_name=c.table_name
  where c.table_schema in ('core','geo') and tb.table_type='BASE TABLE' and c.is_generated='NEVER') x;"
Q_CONTEOS="select table_schema||'.'||table_name||' '||(xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', table_schema, table_name), false, true, '')))[1]::text
  from information_schema.tables where table_schema in ('core','geo') and table_type='BASE TABLE' order by 1;"
Q_TABLAS="select string_agg(format('%I.%I', n.nspname, c.relname), ', ' order by n.nspname, c.relname)
  from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname in ('core','geo') and c.relkind in ('r','p') and not c.relispartition;"

comparar_estructura() {
  local a b
  a="$(supa <<<"$Q_ESTRUCTURA")"; b="$(loc <<<"$Q_ESTRUCTURA")"
  [[ -n "$a" && "$a" == "$b" ]] || morir "Las columnas de core/geo NO son idénticas entre Supabase ($a) y la base local ($b). No se carga nada."
  verde "  ✓ estructura idéntica (core y geo) · huella $a"
}

prueba() {
  preparar_supabase
  azul "▶ Prueba: conexión a Supabase desde srv2200047…"
  echo "  · Supabase: $(supa <<<"select version()" | cut -c1-40)"
  echo "  · local:    $(loc <<<"select version()" | cut -c1-40)"
  comparar_estructura
  supa <<<"$Q_CONTEOS" > "$C/conteos_supabase_prueba.txt"; loc <<<"$Q_CONTEOS" > "$C/conteos_local_prueba.txt"
  echo "  · filas: Supabase $(awk '{s+=$2} END{print s}' "$C/conteos_supabase_prueba.txt") · local $(awk '{s+=$2} END{print s}' "$C/conteos_local_prueba.txt")"
  echo "  · tablas con distinto número de filas (se igualarán al cargar):"
  join "$C/conteos_supabase_prueba.txt" "$C/conteos_local_prueba.txt" | awk '$2!=$3{printf "      %-40s Supabase %s · local %s\n",$1,$2,$3}' | head -30
  verde "  ✓ Prueba completa. No se cambió nada."
}

cargar() {
  preparar_supabase
  azul "▶ 1/5  Comprobando estructura…"
  comparar_estructura

  azul "▶ 2/5  Copiando los datos de Supabase (core y geo)…"
  local D="supabase_datos_$TS.dump"
  supa <<<"$Q_CONTEOS" > "$C/conteos_supabase_antes.txt"
  docker run --rm --env-file "$S/pg.env" -v "$C:/c" --entrypoint sh "$IMG" \
    -c "pg_dump \"\$SUPA\" --data-only -n core -n geo -Fc -f /c/$D" \
    || morir "Falló pg_dump desde Supabase. No se cambió nada."
  supa <<<"$Q_CONTEOS" > "$C/conteos_supabase.txt"
  cmp -s "$C/conteos_supabase_antes.txt" "$C/conteos_supabase.txt" \
    || morir "Supabase cambió mientras se copiaba (alguien sigue escribiendo). No se cambió nada; congela y repite."
  [[ "$(head -c5 "$C/$D")" == PGDMP ]] || morir "La copia salió dañada. No se cambió nada."
  verde "  ✓ $D ($(du -h "$C/$D" | cut -f1)) · $(awk '{s+=$2} END{print s}' "$C/conteos_supabase.txt") filas en $(wc -l < "$C/conteos_supabase.txt") tablas"

  azul "▶ 3/5  Respaldo completo de la base local…"
  docker exec "$DBC" pg_dump -U postgres -d inteli_datos -Fc > "$C/local_antes_$TS.dump"
  [[ "$(head -c5 "$C/local_antes_$TS.dump")" == PGDMP ]] || morir "El respaldo local salió dañado. No se cambió nada."
  verde "  ✓ releases/cambio/local_antes_$TS.dump ($(du -h "$C/local_antes_$TS.dump" | cut -f1))"

  azul "▶ 4/5  Cargando en una sola transacción (API detenido, ingesta en pausa)…"
  exec 9>/run/lock/inteli-datos-worker.lock
  flock -w 900 9 || morir "Hay una ingesta corriendo desde hace más de 15 min. No se cambió nada."
  "${COMPOSE[@]}" stop api >/dev/null 2>&1
  trap '"${COMPOSE[@]}" up -d --no-build --no-deps api >/dev/null 2>&1 || true' EXIT
  local TABLAS; TABLAS="$(loc <<<"$Q_TABLAS")"
  if ! {
      echo "BEGIN;"
      echo "TRUNCATE $TABLAS;"
      docker run --rm -v "$C:/c" --entrypoint pg_restore "$IMG" --data-only --disable-triggers -f - "/c/$D"
      echo "CREATE TEMP TABLE _esperado(t text, n bigint) ON COMMIT DROP;"
      awk '{printf "INSERT INTO _esperado VALUES (%c%s%c, %s);\n", 39, $1, 39, $2}' "$C/conteos_supabase.txt"
      cat <<'SQL'
DO $$
DECLARE r record; m bigint; malas text := ''; faltan int;
BEGIN
  SELECT count(*) INTO faltan FROM information_schema.tables t
   WHERE t.table_schema IN ('core','geo') AND t.table_type='BASE TABLE'
     AND NOT EXISTS (SELECT 1 FROM _esperado e WHERE e.t = t.table_schema||'.'||t.table_name);
  IF faltan > 0 THEN RAISE EXCEPTION 'hay % tablas locales que no están en Supabase', faltan; END IF;
  FOR r IN SELECT * FROM _esperado LOOP
    EXECUTE format('SELECT count(*) FROM %s', r.t) INTO m;
    IF m <> r.n THEN malas := malas || r.t || ' local ' || m || ' / Supabase ' || r.n || '; '; END IF;
  END LOOP;
  IF malas <> '' THEN RAISE EXCEPTION 'conteos distintos: %', malas; END IF;
  RAISE NOTICE 'conteos idénticos en % tablas', (SELECT count(*) FROM _esperado);
END $$;
COMMIT;
SQL
    } | docker exec -i "$DBC" psql -U postgres -d inteli_datos -X -q -v ON_ERROR_STOP=1 > "$C/carga_$TS.log" 2>&1; then
    tail -15 "$C/carga_$TS.log"
    morir "La carga falló: se hizo ROLLBACK y la base local quedó como estaba (log: releases/cambio/carga_$TS.log)."
  fi
  loc <<<"ANALYZE;" >/dev/null
  verde "  ✓ Datos cargados y verificados tabla por tabla"

  azul "▶ 5/5  Arrancando el API…"
  "${COMPOSE[@]}" up -d --no-build --no-deps api >/dev/null 2>&1; trap - EXIT
  local web; web="$("${COMPOSE[@]}" ps -q web)"; docker exec "$web" nginx -s reload >/dev/null 2>&1 || true
  local ok=no
  for _ in $(seq 1 30); do
    docker exec "$web" wget -qO- -T 5 http://127.0.0.1/api-inteli/api/health 2>/dev/null | grep -q '"ok":true' && { ok=si; break; }
    sleep 1
  done
  [[ $ok == si ]] && verde "  ✓ API en línea con los datos de producción" || rojo "  ⚠ El API no contesta /api/health: docker compose -f $P/compose.yaml logs --tail 60 api"
  echo "  · Regresar la base local a como estaba: cd $P && docker compose -f compose.yaml exec -T database pg_restore -U postgres -d inteli_datos --clean --if-exists < $C/local_antes_$TS.dump"
}

activar() {
  azul "▶ 1/4  Llaves del monitoreo (SocialVault/Brandwatch) en secrets/worker.env…"
  local W="$P/secrets/worker.env" k v n=0
  if [[ -s "$S/monitoreo.env" ]]; then
    cp -p "$W" "$P/secrets/worker.env.antes-cambio-$TS"
    while IFS= read -r linea; do
      k="${linea%%=*}"; v="${linea#*=}"
      [[ "$k" =~ ^(SOCIALVAULT_API_KEY|SOCIAVAULT_API_KEY|BRANDWATCH_[A-Z_]+)$ && -n "$v" ]] || continue
      grep -v -E "^${k}=" "$W" > "$W.tmp" || true
      printf '%s=%s\n' "$k" "$v" >> "$W.tmp"; cat "$W.tmp" > "$W"; rm -f "$W.tmp"; n=$((n+1))
    done < "$S/monitoreo.env"
    echo "  · $n llave(s) copiadas (valores no se muestran; respaldo: secrets/worker.env.antes-cambio-$TS)"
  else
    rojo "  ⚠ No llegaron llaves de monitoreo: el monitoreo no podrá correr hasta agregarlas a $W"
  fi

  azul "▶ 2/4  Revisión previa de las imágenes de ingesta…"
  "$P/jobs/run-worker" preflight && "$P/jobs/run-worker" preflight-daily \
    && verde "  ✓ preflight OK" || morir "El preflight falló. No se activaron los timers."

  azul "▶ 3/4  Activando la ingesta en este servidor…"
  systemctl enable --now inteli-datos-ingesta.timer inteli-datos-monitoreo.timer >/dev/null 2>&1
  systemctl is-enabled inteli-datos-ingesta.timer inteli-datos-monitoreo.timer | paste -sd' ' | sed 's/^/  · timers: /'
  echo "  · Gestión (Google News, RSS, Sitemap) con ventana de 72 h para recuperar lo de los últimos días…"
  ( exec 9>/run/lock/inteli-datos-worker.lock; flock -w 900 9
    docker compose -f compose.yaml -f jobs/compose.worker.yaml run --rm --no-deps -T worker-daily ingesta 72 ) \
    > "$C/ingesta72_$TS.log" 2>&1 && verde "  ✓ ingesta de 72 h completa" \
    || rojo "  ⚠ La ingesta de 72 h tuvo errores: releases/cambio/ingesta72_$TS.log (los timers siguen activos)"
  echo "  · El monitoreo (Onclusive y redes) corre solo con su timer y retoma desde su última fecha."

  azul "▶ 4/4  $VIEJO_DOM → https://$DOM (redirección temporal)…"
  local CF; CF="$(docker inspect "$CADDY" --format '{{range .Mounts}}{{if eq .Destination "/etc/caddy/Caddyfile"}}{{.Source}}{{end}}{{end}}')"
  if grep -qE "^${VIEJO_DOM//./\\.}[[:space:]]*\{[[:space:]]*$" "$CF" \
     && ! awk "/^${VIEJO_DOM//./\\.}/,/^}/" "$CF" | grep -q redir; then
    cp -p "$CF" "$P/import/Caddyfile.antes-cambio-$TS"
    local CAND; CAND="$(mktemp)"
    perl -0pe "s/^(\Q$VIEJO_DOM\E\s*\{)\s*reverse_proxy\s+inteli-datos-web:80\s*\}/\$1\n\tredir https:\/\/$DOM{uri} 302\n}/m" "$CF" > "$CAND"
    if cmp -s "$CF" "$CAND"; then
      rojo "  ⚠ No reconocí el bloque de $VIEJO_DOM; lo dejo como está (sigue sirviendo la app)."
    else
      docker exec -i "$CADDY" sh -c 'cat > /tmp/Caddyfile.candidato' < "$CAND"
      if docker exec "$CADDY" caddy validate --config /tmp/Caddyfile.candidato --adapter caddyfile >/dev/null 2>&1; then
        cat "$CAND" > "$CF"
        if docker exec "$CADDY" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1; then
          verde "  ✓ $VIEJO_DOM redirige a https://$DOM (respaldo: import/Caddyfile.antes-cambio-$TS)"
        else
          cat "$P/import/Caddyfile.antes-cambio-$TS" > "$CF"
          docker exec "$CADDY" caddy reload --config /etc/caddy/Caddyfile --adapter caddyfile >/dev/null 2>&1 || true
          rojo "  ⚠ Caddy no aceptó la recarga; dejé el Caddyfile como estaba."
        fi
      else
        rojo "  ⚠ La configuración candidata no validó; no cambié Caddy."
      fi
    fi
    rm -f "$CAND"
  else
    echo "  · ya redirige (o no está en Caddy): sin cambios"
  fi
  verde "✓ Activado."
}

case "${1:-}" in
  prueba)  prueba ;;
  cargar)  cargar ;;
  activar) activar ;;
  *) morir "Uso: remoto_cambio_nuevo.sh prueba|cargar|activar" ;;
esac
