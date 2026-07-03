# Integración de la ingesta al proyecto — paso a paso

## Panorama (qué vive dónde)

- **Ingesta (Python)** → corre en tu **VPS** por cron. Llena Supabase.
- **Dashboard (React+Vite)** → ya está en el repo `dev`. No cambia; lee de Supabase.
- **Supabase** → ya tiene las 14 fuentes y las funciones. Común a ambos.

Archivos de la ingesta (van juntos en la misma carpeta):
`municipio_filtro.py` · `ingesta_rss.py` · `ingesta_sitemap.py` · `gnews_fuente.py`

---

## Paso 1 — Coloca los scripts en el repo (en tu Mac)

Dentro de tu clon del repo, crea una carpeta `ingesta/` y copia ahí los 6 archivos:

```bash
cd ~/ruta/a/inteligencia_datos      # tu clon del repo
git checkout dev
mkdir -p ingesta
# copia los archivos descargados de este chat:
cp ~/Downloads/municipio_filtro.py ingesta/
cp ~/Downloads/ingesta_rss.py ingesta/
cp ~/Downloads/ingesta_sitemap.py ingesta/
cp ~/Downloads/gnews_fuente.py ingesta/
cp ~/Downloads/prueba_vps_bloqueos.py ingesta/
cp ~/Downloads/descubrir_feeds_vps.py ingesta/
cp ~/Downloads/README_FASE1.md ingesta/
```

## Paso 2 — Protege el secreto (NO subir la contraseña)

Crea `ingesta/.env` con tu cadena de conexión (NO se sube al repo):

```bash
cat > ingesta/.env <<'EOF'
DATABASE_URL=postgresql://postgres.hknjzhtxyheboyvipmzj:TU_PASSWORD@aws-1-us-west-2.pooler.supabase.com:5432/postgres
EOF
```

Y agrégalo al `.gitignore` del repo:

```bash
echo "ingesta/.env" >> .gitignore
```

## Paso 3 — Commit y push

```bash
git add ingesta/ .gitignore
git commit -m "Ingesta Fase 1: RSS + sitemap + filtro por municipio"
git push origin dev
```

---

## Paso 4 — En el VPS: trae el repo

Conéctate y clona (o actualiza) el repo:

```bash
ssh root@2.24.194.161
cd ~
git clone -b dev https://github.com/edutecgeneral-del/inteligencia_datos.git   # si no lo tienes
# o si ya lo tienes:  cd inteligencia_datos && git checkout dev && git pull
cd inteligencia_datos/ingesta
```

## Paso 5 — En el VPS: entorno Python

```bash
apt update && apt install -y python3 python3-venv python3-pip
python3 -m venv .venv
source .venv/bin/activate
pip install psycopg2-binary
```

## Paso 6 — En el VPS: crea el .env (no vino del repo)

```bash
cat > .env <<'EOF'
DATABASE_URL=postgresql://postgres.hknjzhtxyheboyvipmzj:TU_PASSWORD@aws-1-us-west-2.pooler.supabase.com:5432/postgres
EOF
```

Carga la variable en la sesión:

```bash
export $(grep -v '^#' .env | xargs)
```

## Paso 7 — Prueba en seco (no escribe nada)

```bash
python3 ingesta_rss.py --dry-run
python3 ingesta_sitemap.py --dry-run
```

Deberías ver los feeds/sitemaps bajando y qué notas de GAM detecta, sin tocar la base.

## Paso 8 — Primera corrida real

```bash
python3 ingesta_rss.py --ventana 72
python3 ingesta_sitemap.py --municipio 1 --ventana 48 --max-notas 40
```

Al final imprime el resumen: nuevos / agregados / duplicados y, para sitemap,
`geo_calle` vs `geo_colonia`. Guarda esa salida para afinar.

---

## Paso 9 — Integra el auxiliar de Google News

Ubica tu `ingesta_gnews.py` (el adaptador que ya tenías). Copia `gnews_fuente.py`
a su misma carpeta y, al procesar cada `<item>`, añade:

```python
from gnews_fuente import extraer_medio, limpiar_titulo

medio  = extraer_medio(source_text, titulo_original)   # source_text = texto del <source>
titulo = limpiar_titulo(titulo_original, medio)
props  = {"medio": medio}     # pásalo como p_props en core.ingerir_mencion
# usa 'titulo' (limpio) como p_titulo y en p_texto
```

Esto identifica el medio real de cada nota y mejora la dedup cruzada con RSS.

---

## Paso 10 — Corre TODO junto (orquestador)

En vez de invocar cada adaptador por separado, usa `correr_ingesta.sh`, que corre
Google News + RSS + Sitemap en secuencia, con log unificado, y continúa si una falla:

```bash
chmod +x correr_ingesta.sh
./correr_ingesta.sh 6        # ventana de 6 horas
```

Lee `DATABASE_URL` de tu `.env`. Deja todo en `ingesta.log`.

## Paso 11 — Automatiza con un solo cron

```bash
crontab -e
```

Una línea para todo lo gratis, cada 3 horas:

```cron
0 */3 * * * cd /root/inteligencia_datos/ingesta && ./correr_ingesta.sh 6 >> cron.log 2>&1
```

**SociaVault (de pago) va aparte**, 1–2 veces al día con tope de créditos:

```cron
0 9,18 * * * cd /root/inteligencia_datos/ingesta && SOCIAVAULT_API_KEY="sk_live_..." ./.venv/bin/python ingesta_sociavault.py --plataformas twitter --max-creditos 15 --ventana 24 >> sociavault.log 2>&1
```

> El `.env` con `DATABASE_URL` en la carpeta `ingesta/` basta; el orquestador lo carga.
> `SOCIAVAULT_API_KEY` puede ir en el crontab (como arriba) o en el `.env`.

## Paso 12 — Verifica en el dashboard

No hay que redeployar el dashboard. En cuanto la ingesta llene la base, entra a la
vista "Resumen del día" y verás los casos nuevos en el mapa y en las tarjetas.
Query rápida de verificación (en Supabase SQL Editor):

```sql
SELECT f.nombre, count(*)
FROM core.menciones m JOIN core.fuentes f ON f.id=m.fuente_id
GROUP BY f.nombre ORDER BY 2 DESC;
```

---

## Orden recomendado la primera vez

1. Pasos 1–3 en tu Mac (repo).
2. Pasos 4–8 en el VPS (probar en seco, luego real).
3. Paso 9 cuando quieras mejorar Google News.
4. Paso 10 cuando la corrida manual te convenza.
5. Paso 11 para confirmar en el tablero.
