# Implementación de la ingesta — flujo WSL → GitHub → VPS

## Estructura en el repo
Vive en `Inteligencia_de_datos/ingesta/monitoreo/`:
- `orquestador.py`  — punto de entrada (lo llama el cron). Respeta la frecuencia por campaña.
- `clasificador.py` — clasifica candidato/sentimiento/tema. Lo usa el orquestador.
- `socialvault.py`  — (PENDIENTE) cliente de Social Vault.
- `requirements.txt`, `README.md`

## 1. En WSL (desarrollo)
```bash
cd ~/Inteligencia_de_datos
mkdir -p ingesta/monitoreo
# copiar los .py y requirements.txt ahí
git add ingesta/ && git commit -m "ingesta monitoreo digital" && git push
```

## 2. En el VPS — preparar Python (UNA SOLA VEZ)
El VPS aún no tiene Python. Instalarlo (Ubuntu/Debian):
```bash
sudo apt update
sudo apt install -y python3 python3-venv python3-pip
```
Luego el entorno virtual y las dependencias:
```bash
cd ~/Inteligencia_de_datos && git pull
cd ingesta/monitoreo
python3 -m venv venv
source venv/bin/activate
pip install -r requirements.txt   # pysentimiento descarga el modelo BETO ~400MB (tarda)
```

## 3. Variables de conexión a la base
El script usa PGHOST/PGPORT/PGDATABASE/PGUSER/PGPASSWORD.
Ponerlas en un archivo `.env` o exportarlas. Ejemplo con archivo (NO subir a git):
```bash
# ~/Inteligencia_de_datos/ingesta/monitoreo/.env  (agrégalo a .gitignore)
export PGHOST=...
export PGDATABASE=...
export PGUSER=...
export PGPASSWORD=...
```

## 4. Probar manualmente
```bash
source venv/bin/activate
source .env
python orquestador.py --forzar 1   # fuerza la campaña 1 aunque no le toque
```
(Hoy Social Vault aún no está conectado, así que traerá 0 posts pero clasificará lo que haya
en staging. Cuando socialvault.py exista, traerá posts reales.)

## 5. Programar (cron = latido cada 5 min)
La FRECUENCIA real de cada campaña está en core.ingesta_config.frecuencia_min (editable).
El cron solo es el latido; el orquestador respeta la frecuencia de cada campaña.
```bash
crontab -e
# cada 5 minutos:
*/5 * * * * cd ~/Inteligencia_de_datos/ingesta/monitoreo && source .env && ./venv/bin/python orquestador.py >> ingesta.log 2>&1
```

## 6. Actualizar el código después (flujo normal)
```bash
# WSL: editar, commit, push
# VPS: cd ~/Inteligencia_de_datos && git pull   (el cron toma la versión nueva sola)
```

## Flexibilidad de la programación (sin tocar el servidor)
- Cambiar cada cuánto corre una campaña:   UPDATE core.ingesta_config SET frecuencia_min=30 WHERE campana_id=1;
- Pausar el monitoreo de una campaña:       UPDATE core.ingesta_config SET activo=false WHERE campana_id=1;
- Cambiar plataformas o tope de posts:      editar plataformas / max_posts_corrida.
- Ver el estado:                            SELECT campana_id, activo, frecuencia_min, ultima_corrida, proxima_corrida, ultima_ok, ultimo_mensaje FROM core.ingesta_config;
Todo esto será editable desde la VISTA de administración (pendiente), sin SQL manual.

## NOTA sobre pysentimiento y recursos
- El modelo BETO (~400MB) se descarga una vez y se cachea. Necesita ~1-2 GB de RAM libre para correr.
- Si el VPS es muy limitado de RAM, considerar: (a) un servicio aparte para el sentimiento,
  o (b) procesar en lotes pequeños. Verificar RAM del VPS antes de producción a gran volumen.

## Onclusive Social (desde el 30 nov 2026)
- `onclusive.py` trae las menciones del espacio de trabajo configurado para cada campaña
  (Digital → Configuración → «Fuente de datos: Onclusive Social») y las mete a la bandeja
  (`core.mencion_cruda`). El orquestador las clasifica con los criterios de cada candidato
  (Configuración de campaña → Candidatos → «Criterios»). Lo que no es de ningún candidato se descarta.
- X (Twitter) no se trae por la API: Onclusive la entrega sin texto. Entra por la carga manual del
  archivo exportado de Onclusive (pendiente).
- La frecuencia es la de la conexión (`core.onclusive_config.frecuencia_min`); el cron de 5 min es el latido.
- Se guardan dos sentimientos: el de Onclusive (`mencion_candidato.sentimiento_fuente_label`) y el
  recalculado por el clasificador (`sentimiento_label`).
- Necesita `ONCLUSIVE_CLAVE` en este `.env` y en `backend/.env` (la MISMA): con ella se cifra la
  contraseña de cada conexión. Si se cambia, hay que volver a escribir las contraseñas en la pantalla.
- Probar a mano una campaña sin escribir nada: `./venv/bin/python onclusive.py --campana 2 --dry-run`
- Forzar una corrida completa (trae y clasifica): `./venv/bin/python orquestador.py --forzar 2`
- Conversación general (O3): toda mención de Onclusive entra también a `core.conversacion`, sea o no de un
  candidato (aunque la campaña aún no tenga criterios). Una vez al día por campaña, `conversacion_temas.py`
  reaplica la taxonomía y descubre los temas que surgen solos (mismo motor ligero que clasificador_temas.py).
  Manual: `./venv/bin/python conversacion_temas.py --campana 2`
