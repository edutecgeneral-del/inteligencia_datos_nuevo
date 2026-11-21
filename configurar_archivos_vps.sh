#!/usr/bin/env bash
#
# configurar_archivos_vps.sh — Prepara en el VPS la carpeta de ARCHIVOS PRIVADOS del Tablero (fase 5e).
#
#   Uso (desde tu WSL, en la carpeta del repo):   bash configurar_archivos_vps.sh
#
#   Qué hace en el VPS (se puede correr varias veces sin duplicar nada):
#     1) Crea /var/lib/inteli_privados (fuera del repo y fuera de lo que sirve nginx), solo para root.
#     2) Fija ARCHIVOS_DIR=/var/lib/inteli_privados en backend/.env (respaldando antes el .env).
#        No muestra el contenido del .env.
#     3) Instala un respaldo diario (3:17 a.m.) en /var/backups/inteli_privados, conserva 14 días.
#     4) Reinicia el backend (pm2) y comprueba que lee la carpeta y puede escribir en ella.
#     5) Solo REPORTA el límite de subida de nginx (client_max_body_size); no lo cambia.
set -euo pipefail

REPO_LOCAL="${1:-$HOME/Inteligencia_de_datos}"
VPS="$(grep -m1 '^VPS=' "$REPO_LOCAL/deploy.sh" | cut -d'"' -f2)"
[[ -n "$VPS" ]] || { echo "No encontré VPS= en $REPO_LOCAL/deploy.sh"; exit 1; }
echo "▶ Configurando archivos privados en $VPS"

ssh "$VPS" 'bash -s' <<'REMOTO'
set -euo pipefail
REPO="/root/inteligencia_datos"
DIR="/var/lib/inteli_privados"
BK="/var/backups/inteli_privados"
ENVF="$REPO/backend/.env"
PM2_APP="inteli-backend"
verde() { printf '\033[0;32m%s\033[0m\n' "$*"; }
rojo()  { printf '\033[0;31m%s\033[0m\n' "$*"; }

# 1) Carpeta privada
mkdir -p "$DIR"
chown root:root "$DIR"
chmod 700 "$DIR"
verde "  ✓ Carpeta $DIR (solo root)"

# 2) ARCHIVOS_DIR en el .env del backend
[[ -f "$ENVF" ]] || { rojo "  ✗ No existe $ENVF"; exit 1; }
if grep -q "^ARCHIVOS_DIR=$DIR\$" "$ENVF"; then
  verde "  ✓ ARCHIVOS_DIR ya estaba en el .env"
else
  cp -a "$ENVF" "$ENVF.bak-$(date +%Y%m%d-%H%M%S)"
  sed -i '/^ARCHIVOS_DIR=/d' "$ENVF"
  printf '\n# Archivos privados de las campañas (fase 5e): fuera del repo y de nginx\nARCHIVOS_DIR=%s\n' "$DIR" >> "$ENVF"
  verde "  ✓ ARCHIVOS_DIR agregado al .env (respaldo del .env anterior junto a él)"
fi
# Si alguna subida ya cayó en la carpeta por defecto, se mueve a la nueva.
if [[ -d "$REPO/backend/archivos_privados" ]] && [[ -n "$(ls -A "$REPO/backend/archivos_privados" 2>/dev/null)" ]]; then
  cp -a "$REPO/backend/archivos_privados/." "$DIR/"
  rm -rf "$REPO/backend/archivos_privados"
  verde "  ✓ Archivos que estaban en backend/archivos_privados movidos a $DIR"
fi

# 3) Respaldo diario
mkdir -p "$BK"; chmod 700 "$BK"
cat > /usr/local/bin/respaldo_inteli_privados.sh <<'SCRIPT'
#!/usr/bin/env bash
# Respaldo diario de los archivos privados del Tablero (fase 5e). Conserva 14 días.
set -euo pipefail
DIR="/var/lib/inteli_privados"; BK="/var/backups/inteli_privados"
mkdir -p "$BK"
if [[ -n "$(ls -A "$DIR" 2>/dev/null)" ]]; then
  tar -czf "$BK/archivos_$(date +%Y%m%d).tar.gz" -C "$DIR" .
  chmod 600 "$BK"/archivos_*.tar.gz
fi
find "$BK" -name 'archivos_*.tar.gz' -mtime +14 -delete
SCRIPT
chmod 700 /usr/local/bin/respaldo_inteli_privados.sh
echo '17 3 * * * root /usr/local/bin/respaldo_inteli_privados.sh >> /var/log/respaldo_inteli_privados.log 2>&1' > /etc/cron.d/inteli_privados
chmod 644 /etc/cron.d/inteli_privados
verde "  ✓ Respaldo diario 3:17 a.m. → $BK (14 días)"

# 4) Reiniciar y comprobar
pm2 restart "$PM2_APP" --update-env >/dev/null
pm2 save >/dev/null 2>&1 || true
cd "$REPO/backend"
if node -e '
  require("dotenv").config();
  const fs = require("fs"), p = require("path");
  const d = p.resolve(process.env.ARCHIVOS_DIR || "./archivos_privados");
  const f = p.join(d, ".prueba_escritura");
  fs.writeFileSync(f, "ok"); fs.unlinkSync(f);
  console.log("    el backend usa: " + d);
' ; then
  verde "  ✓ El backend lee ARCHIVOS_DIR y puede escribir en la carpeta"
else
  rojo "  ✗ No se pudo comprobar la escritura (revisa: pm2 logs $PM2_APP)"
fi

# 5) Límite de subida de nginx (solo informa)
echo "  · Límite de subida en nginx (client_max_body_size):"
if grep -Rns "client_max_body_size" /etc/nginx/ 2>/dev/null; then :; else
  echo "    (no está definido: nginx usa 1 MB por omisión → las subidas de más de 1 MB fallarían con 413)"
fi
verde "  ✓ Listo"
REMOTO
