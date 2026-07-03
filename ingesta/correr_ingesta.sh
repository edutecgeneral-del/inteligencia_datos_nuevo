#!/usr/bin/env bash
# =====================================================================
# correr_ingesta.sh — Orquestador de ingesta (GAM Centro de Inteligencia)
# =====================================================================
# Corre en secuencia las fuentes GRATIS: Google News + RSS + Sitemap.
# Log unificado con timestamps. Si una fuente falla, registra y CONTINÚA
# con las demás (una fuente rota no detiene la corrida).
#
# SociaVault (de pago) NO se incluye aquí: va aparte por su control de
# créditos (ver el bloque comentado al final).
#
# Uso:
#   ./correr_ingesta.sh                 # ventana por defecto (6 h)
#   ./correr_ingesta.sh 12              # ventana de 12 h
#   MUNICIPIO=1 ./correr_ingesta.sh 6   # otro municipio (default 1 = GAM)
#
# Requiere: .env con DATABASE_URL en la misma carpeta, o la variable exportada.
# =====================================================================
set -o pipefail
cd "$(dirname "$0")" || exit 1

# --- Config ---
VENTANA="${1:-6}"                 # horas hacia atrás
MUNICIPIO="${MUNICIPIO:-1}"       # municipio_id (1 = GAM)
LOG="ingesta.log"

# --- Cargar DATABASE_URL desde .env si existe ---
if [ -f .env ]; then
  set -a; . ./.env; set +a
fi
if [ -z "${DATABASE_URL:-}" ]; then
  echo "ERROR: falta DATABASE_URL (créalo en .env o expórtalo)." >&2
  exit 1
fi

# --- Elegir intérprete (venv si existe) ---
if [ -x "./.venv/bin/python" ]; then PY="./.venv/bin/python"; else PY="python3"; fi

ts() { date '+%Y-%m-%d %H:%M:%S'; }

correr() {
  local nombre="$1"; shift
  echo "[$(ts)] >>> $nombre" | tee -a "$LOG"
  if "$PY" "$@" >> "$LOG" 2>&1; then
    echo "[$(ts)] OK    $nombre" | tee -a "$LOG"
  else
    echo "[$(ts)] FALLO $nombre (continúo con las demás)" | tee -a "$LOG"
  fi
}

echo "==================== INGESTA $(ts) | municipio=$MUNICIPIO ventana=${VENTANA}h ====================" | tee -a "$LOG"

# 1) Google News (granularidad de días → ventana mínima 24 h)
correr "Google News" ingesta_gnews.py --ventana 24

# 2) RSS directo (8 medios)
correr "RSS"          ingesta_rss.py --municipio "$MUNICIPIO" --ventana "$VENTANA"

# 3) Sitemap de noticias (5 medios, con cuerpo + geo a calle)
correr "Sitemap"      ingesta_sitemap.py --municipio "$MUNICIPIO" --ventana "$VENTANA" --max-notas 30

echo "[$(ts)] ===== fin de la corrida =====" | tee -a "$LOG"

# =====================================================================
# SociaVault (DE PAGO) — NO se corre automático aquí para no gastar
# créditos sin control. Córrelo aparte, 1–2 veces al día, con tope:
#
#   export SOCIAVAULT_API_KEY="sk_live_..."
#   ./.venv/bin/python ingesta_sociavault.py --plataformas twitter \
#        --max-creditos 15 --ventana 24
#
# O en su propio cron (ver INTEGRACION_PASO_A_PASO.md).
# =====================================================================
