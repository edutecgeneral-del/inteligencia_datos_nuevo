#!/usr/bin/env bash
# despliegue/remoto_cambio_viejo.sh — corre DENTRO de srv1581940 (el servidor viejo).
#
#   bash remoto_cambio_viejo.sh congelar    ← deja de escribir en Supabase y manda a la gente a campaña360
#   bash remoto_cambio_viejo.sh revertir    ← deja todo como estaba antes de congelar
#
# Congelar (solo toca lo del Tablero; gam-ci, disomi, caem, Aristóteles y lo demás no se tocan):
#   1) comenta en el crontab de root las dos líneas de /root/inteligencia_datos/ingesta (ingesta y monitoreo)
#   2) aparta /etc/cron.d/inteli_privados
#   3) espera a que termine un orquestador de monitoreo que esté corriendo
#   4) detiene el proceso pm2 «inteli-backend» (deja de escribir en Supabase)
#   5) cambia /var/www/inteli_datos por una página que redirige a https://campaña360…/inteli_datos/
# Todo lo que cambia queda respaldado en /root/inteli-cambio/antes/. Supabase NO se toca.
set -euo pipefail
umask 077

DOM="xn--campaa360-p6a.agoraabierta.com.mx"   # campaña360 (con ñ), en punycode
B=/root/inteli-cambio/antes
WEB=/var/www/inteli_datos
MARCA='#CAMBIO-CAMPANA360# '
rojo()  { printf '\033[0;31m%s\033[0m\n' "$*"; }
verde() { printf '\033[0;32m%s\033[0m\n' "$*"; }
azul()  { printf '\033[0;34m%s\033[0m\n' "$*"; }
morir() { rojo "  ✗ $*"; exit 1; }

congelar() {
  mkdir -p "$B"
  azul "▶ Servidor viejo: congelando el Tablero…"

  if crontab -l 2>/dev/null | grep -q "^$MARCA"; then
    echo "  · crontab: ya estaba congelado"
  else
    crontab -l > "$B/crontab" 2>/dev/null || true
    sed -E "/^[^#].*\/root\/inteligencia_datos\/ingesta/ s/^/$MARCA/" "$B/crontab" | crontab -
    echo "  · crontab: $(crontab -l | grep -c "^$MARCA") línea(s) comentadas (respaldo: $B/crontab)"
  fi

  if [[ -f /etc/cron.d/inteli_privados ]]; then
    mv /etc/cron.d/inteli_privados "$B/cron.d_inteli_privados"
    echo "  · /etc/cron.d/inteli_privados apartado"
  fi

  local i=0
  # procesos reales de la ingesta: «python orquestador.py» (monitoreo) y «bash ./correr_ingesta.sh N» (Gestión)
  while pgrep -f 'python[0-9.]* [^ ]*orquestador\.py' >/dev/null || pgrep -f 'bash [^ ]*correr_ingesta\.sh' >/dev/null; do
    (( i == 0 )) && echo "  · hay una ingesta corriendo; espero a que termine (máx. 20 min)…"
    (( ++i > 120 )) && morir "La ingesta sigue corriendo después de 20 min. Vuelve a intentar más tarde (el crontab ya quedó congelado)."
    sleep 10
  done
  echo "  · sin ingestas corriendo"

  if pm2 describe inteli-backend >/dev/null 2>&1; then
    if pm2 describe inteli-backend 2>/dev/null | grep -qiE 'status[^a-z]+online'; then touch "$B/pm2_estaba_online"; fi
    pm2 stop inteli-backend >/dev/null && pm2 save >/dev/null 2>&1 || true
    echo "  · pm2 inteli-backend detenido"
  fi

  if [[ -d "$WEB" && ! -f "$WEB/.redireccion-campana360" ]]; then
    rm -rf "$B/inteli_datos_www"; cp -a "$WEB" "$B/inteli_datos_www"
    find "$WEB" -mindepth 1 -delete
    cat > "$WEB/index.html" <<HTML
<!doctype html>
<html lang="es"><head><meta charset="utf-8"><title>El Tablero se mudó</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<script>location.replace("https://$DOM" + location.pathname + location.search + location.hash);</script>
</head><body style="font-family:system-ui,sans-serif;padding:2rem">
<p>El Tablero ahora está en <a href="https://$DOM/inteli_datos/">https://$DOM/inteli_datos/</a>.</p>
</body></html>
HTML
    touch "$WEB/.redireccion-campana360"
    chmod 755 "$WEB"; chmod 644 "$WEB/index.html"
    chown -R www-data:www-data "$WEB" 2>/dev/null || true
    echo "  · /inteli_datos ahora redirige a https://$DOM (sitio anterior en $B/inteli_datos_www)"
  fi
  verde "  ✓ Servidor viejo congelado. Supabase queda como archivo histórico, sin cambios."
}

revertir() {
  [[ -d "$B" ]] || morir "No hay respaldo en $B: no hay nada que revertir."
  azul "▶ Servidor viejo: regresando al estado previo al cambio…"
  if [[ -f "$B/crontab" ]]; then crontab "$B/crontab"; echo "  · crontab restaurado"; fi
  if [[ -f "$B/cron.d_inteli_privados" ]]; then mv "$B/cron.d_inteli_privados" /etc/cron.d/inteli_privados; echo "  · /etc/cron.d/inteli_privados restaurado"; fi
  if [[ -d "$B/inteli_datos_www" ]]; then
    find "$WEB" -mindepth 1 -delete; cp -a "$B/inteli_datos_www/." "$WEB/"
    echo "  · /var/www/inteli_datos restaurado"
  fi
  if [[ -f "$B/pm2_estaba_online" ]]; then pm2 start inteli-backend >/dev/null && pm2 save >/dev/null 2>&1 || true; echo "  · pm2 inteli-backend arrancado"; fi
  mv "$B" "$B.revertido-$(date +%Y%m%dT%H%M%S)"
  verde "  ✓ Servidor viejo como antes del cambio."
}

case "${1:-}" in
  congelar) congelar ;;
  revertir) revertir ;;
  *) morir "Uso: remoto_cambio_viejo.sh congelar|revertir" ;;
esac
