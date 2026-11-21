# Tablero de Campañas — Archivos privados y fotos: rutas y migración de servidor

*Fase 5 · bloque 5e · noviembre de 2026*

El Tablero guarda dos tipos de archivo en el disco del servidor. La **base de datos no vive en el servidor**: está en Supabase (proyecto `hknjzhtxyheboyvipmzj`). Al migrar no se mueve; el servidor nuevo solo se conecta a ella con la misma cadena del `.env`.

| | Archivos privados | Fotos e imágenes |
|---|---|---|
| Qué son | Acuses del INE, documentos de eventos y, después, evidencias, expedientes, comprobantes y facturas XML | Fotos de captura en campo (movilización, brigadeo, actividades) e imágenes de identidad de cada cliente |
| Quién los ve | Solo usuarios con sesión y acceso a esa campaña | Cualquiera que tenga la liga |
| Carpeta en el VPS | `/var/lib/inteli_privados` | `/var/www/inteli_uploads` |
| Variable del `.env` del backend | `ARCHIVOS_DIR` | `UPLOAD_DIR` (carpeta) y `UPLOAD_URL_BASE` (`/uploads`) |
| Quién los entrega | El backend, por `/api/archivos/:id` (revisa la campaña) | nginx, directo desde la carpeta, en `/uploads/...` |
| Qué guarda la base | Ruta **relativa** en `core.campana_archivo.ruta` | URL **relativa al dominio** (`/uploads/...`) en cada tabla |
| Código | `backend/src/lib/archivos.js`, `backend/src/routes/archivos.js` | `backend/src/lib/fotos.js` |

> Las rutas del VPS son las que configura `configurar_archivos_vps.sh` (privados) y las que indica el código para las fotos. Antes de migrar, confírmalas con la sección **0. Revisar el servidor actual**.

---

## 1. Archivos privados

### Estructura

```
/var/lib/inteli_privados/                 ← ARCHIVOS_DIR (permisos 700, solo root)
├── 1/                                    ← campana.id = 1 (D30 · Diputación Local 2024)
│   ├── agenda_evento/
│   │   └── 3f2a9c1e-….pdf                ← nombre aleatorio (UUID)
│   ├── legal_denuncia/                   (desde el bloque 5e-2)
│   ├── legal_hito/
│   └── legal_movimiento/
└── 2/                                    ← campana.id = 2 (GAM · Alcaldía 2024)
    └── …
```

- La primera carpeta es el **`id` de la campaña** (`core.campana.id`), no su nombre, porque el nombre puede cambiar.
- El archivo lleva un nombre aleatorio. El nombre original, el registro al que pertenece, quién lo subió y la fecha están en `core.campana_archivo`.
- Tipos aceptados: PDF, PNG, JPG, WebP y XML, hasta 10 MB. El tipo se revisa por el contenido, no solo por la extensión.

### Tabla `core.campana_archivo`

| Columna | Ejemplo |
|---|---|
| `campana_id` | `1` |
| `entidad` / `entidad_id` | `agenda_evento` / `7` |
| `rol` | `acuse_ine`, `documento`, `evidencia`, `expediente`, `comprobante`, `cfdi` |
| `nombre_original` | `Acuse INE mitin.pdf` |
| `ruta` | `1/agenda_evento/3f2a9c1e-….pdf` ← relativa a `ARCHIVOS_DIR` |

Como la ruta es relativa, **la carpeta raíz puede cambiar en el servidor nuevo** sin tocar la base: basta con ajustar `ARCHIVOS_DIR`.

### Respaldo diario (instalado por `configurar_archivos_vps.sh`)

| | |
|---|---|
| Script | `/usr/local/bin/respaldo_inteli_privados.sh` |
| Programación | `/etc/cron.d/inteli_privados` — todos los días a las 3:17 a.m. |
| Destino | `/var/backups/inteli_privados/archivos_AAAAMMDD.tar.gz` (se conservan 14 días) |
| Bitácora | `/var/log/respaldo_inteli_privados.log` |

⚠ El respaldo vive **en el mismo VPS**. Sirve contra borrados por error, no contra la pérdida del servidor.

---

## 2. Fotos e imágenes

### Estructura

```
/var/www/inteli_uploads/                  ← UPLOAD_DIR (la sirve nginx en /uploads)
├── movilizacion/<campana_id>/p<punto>_<n>_<marca de tiempo>.jpg
├── brigadeo/<campana_id>/v<visita>_<n>_<marca de tiempo>.jpg
├── actividades/<campana_id>/a<actividad>_<n>_<marca de tiempo>.jpg
└── identidad/cliente_<cliente_id>/<logo|logo_login|textura>_<marca de tiempo>.<ext>
```

### Dónde guarda la base cada URL

| Tabla | Columnas | Ejemplo |
|---|---|---|
| `core.movilizacion_punto` | `foto1`, `foto2`, `foto3` | `/uploads/movilizacion/1/p52_1_1731…jpg` |
| `core.campana_visita` (brigadeo) | `foto1`, `foto2`, `foto3` | `/uploads/brigadeo/1/v18_1_1731…jpg` |
| `core.campana_actividad_foto` | `url` | `/uploads/actividades/1/a604_1_1731…jpg` |
| `core.cliente_identidad` | `logo_url`, `logo_login_url`, `textura_url` | `/uploads/identidad/cliente_4/logo_1731…png` |

Notas:
- Las URLs empiezan con `/uploads/`, sin dominio. **Si cambia el dominio no pasa nada**, siempre que nginx siga sirviendo la carpeta en `/uploads/`.
- Las fotos de ejemplo de actividades (`es_semilla = true`) apuntan a `picsum.photos` y no están en el disco.
- Las identidades de las marcas base (`marca/...`) vienen con el frontend, en el repositorio, no en `inteli_uploads`.
- Las fotos **no tienen respaldo automático** hoy.

---

## 0. Revisar el servidor actual (antes de migrar)

En el VPS actual:

```bash
# Variables del backend (solo las de archivos; no imprime secretos)
grep -E '^(ARCHIVOS_DIR|UPLOAD_DIR|UPLOAD_URL_BASE)=' /root/inteligencia_datos/backend/.env

# Cómo sirve nginx las fotos y el límite de subida
grep -Rns -A3 'location /uploads' /etc/nginx/
grep -Rns 'client_max_body_size' /etc/nginx/

# Cuánto hay
du -sh /var/lib/inteli_privados /var/www/inteli_uploads
find /var/lib/inteli_privados -type f | wc -l
find /var/www/inteli_uploads -type f | wc -l
```

Si `UPLOAD_DIR` no aparece en el `.env`, el backend usa `./uploads` dentro de `backend/`. En ese caso las fotos están en `/root/inteligencia_datos/backend/uploads` y esa es la carpeta que hay que copiar.

---

## 3. Instructivo de migración a otro servidor

Convención: **viejo** = servidor actual, **nuevo** = servidor destino. Los comandos con `rsync` se corren en el servidor nuevo.

### Paso 1 — Preparar el servidor nuevo

1. Instalar Node (la misma versión mayor que el viejo), pm2, nginx y git.
2. Clonar el repositorio en `/root/inteligencia_datos` (rama `dev`) con su deploy key de solo lectura.
3. Copiar `backend/.env` del viejo al nuevo **por un canal seguro** (`scp`), nunca por chat ni correo:
   ```bash
   scp viejo:/root/inteligencia_datos/backend/.env /root/inteligencia_datos/backend/.env
   chmod 600 /root/inteligencia_datos/backend/.env
   ```
4. Ajustar `CORS_ORIGIN` en ese `.env` si cambia el dominio.

### Paso 2 — Carpeta de archivos privados

1. Correr `configurar_archivos_vps.sh` apuntando al servidor nuevo: cambia `VPS=` en `deploy.sh` o usa una copia. Esto crea `/var/lib/inteli_privados`, fija `ARCHIVOS_DIR` y deja el respaldo diario.
2. Copiar los archivos **conservando la estructura**:
   ```bash
   rsync -a --info=stats1 viejo:/var/lib/inteli_privados/ /var/lib/inteli_privados/
   chmod 700 /var/lib/inteli_privados
   ```
   Si el viejo ya no está disponible, restaurar el último respaldo:
   ```bash
   tar -xzf archivos_AAAAMMDD.tar.gz -C /var/lib/inteli_privados
   ```

### Paso 3 — Fotos

1. Crear la carpeta y copiar:
   ```bash
   mkdir -p /var/www/inteli_uploads
   rsync -a --info=stats1 viejo:/var/www/inteli_uploads/ /var/www/inteli_uploads/
   chown -R www-data:www-data /var/www/inteli_uploads
   ```
2. Confirmar en el `.env`: `UPLOAD_DIR=/var/www/inteli_uploads` y `UPLOAD_URL_BASE=/uploads`.
3. En nginx, la misma ruta pública que en el viejo (cópiala del bloque que mostró el paso 0):
   ```nginx
   location /uploads/ {
       alias /var/www/inteli_uploads/;
   }
   ```

### Paso 4 — nginx del Tablero

Copiar del viejo los bloques de `/inteli_datos` (frontend) y `/api-inteli/` (proxy a `localhost:3001`). Dentro de `/api-inteli/` debe ir el límite de subida:

```nginx
location /api-inteli/ {
    client_max_body_size 12m;     # archivos de hasta 10 MB + margen
    proxy_pass http://localhost:3001/;
    # … resto igual que en el servidor viejo
}
```

Después: `nginx -t && systemctl reload nginx`. Si cambia el dominio, se emite su certificado (`certbot --nginx -d nuevo.dominio`).

### Paso 5 — Desplegar y arrancar

1. Cambiar `VPS=` en `deploy.sh` al servidor nuevo y correr `./deploy.sh "migración"`.
2. Si pm2 aún no tiene la app, la primera vez:
   ```bash
   cd /root/inteligencia_datos/backend && pm2 start src/server.js --name inteli-backend && pm2 save && pm2 startup
   ```

### Paso 6 — Verificar

**Archivos privados.** Los dos números deben coincidir:
```sql
SELECT count(*) FROM core.campana_archivo;
```
```bash
find /var/lib/inteli_privados -type f ! -name '.*' | wc -l
```
Para listar los registros cuyo archivo no está en el disco, corre en el servidor nuevo, desde `backend/`:
```bash
node -e '
require("dotenv").config(); const { Pool } = require("pg"); const fs = require("fs"); const p = require("path");
const dir = p.resolve(process.env.ARCHIVOS_DIR); const pool = new Pool({ connectionString: process.env.DATABASE_URL });
pool.query("SELECT id, campana_id, ruta FROM core.campana_archivo").then(r => {
  const faltan = r.rows.filter(x => !fs.existsSync(p.join(dir, x.ruta)));
  console.log(`${r.rows.length} registros, ${faltan.length} sin archivo`); faltan.slice(0, 20).forEach(x => console.log(x));
  pool.end(); });'
```

**Fotos.** Cuántas URLs locales hay en la base:
```sql
SELECT 'movilizacion' t, count(*) FROM core.movilizacion_punto, unnest(array[foto1, foto2, foto3]) u WHERE u LIKE '/uploads/%'
UNION ALL SELECT 'brigadeo', count(*) FROM core.campana_visita, unnest(array[foto1, foto2, foto3]) u WHERE u LIKE '/uploads/%'
UNION ALL SELECT 'actividades', count(*) FROM core.campana_actividad_foto WHERE url LIKE '/uploads/%'
UNION ALL SELECT 'identidad', count(*) FROM core.cliente_identidad, unnest(array[logo_url, logo_login_url, textura_url]) u WHERE u LIKE '/uploads/%';
```
```bash
find /var/www/inteli_uploads -type f | wc -l
```

**En el navegador:**
- Abrir un acuse desde la ficha de un evento de Agenda. Debe abrir con sesión y dar 401 sin sesión.
- Ver una foto de Territorio.
- Revisar el logo del cliente en el login.
- Subir un PDF de más de 1 MB. Si falla con 413, falta `client_max_body_size`.

### Paso 7 — Cerrar

1. Dejar el viejo encendido unos días **sin capturas nuevas**. Al final, repetir los dos `rsync` del paso 2 y del paso 3 para traer lo que se haya subido entre tanto.
2. Confirmar que el respaldo diario corrió en el nuevo:
   ```bash
   ls -l /var/backups/inteli_privados/
   ```
3. Apagar el viejo solo después de verificar todo.

---

## Pendientes recomendados

- **Respaldo fuera del VPS** de los archivos privados y de las fotos: a tu equipo por `rsync`, a Google Drive o a otro servidor.
- **Respaldo de las fotos**, que hoy no tiene ninguno.
- A futuro, mover los archivos a almacenamiento en la nube (bucket privado). Así una migración sería solo de código. El cambio se concentra en `backend/src/lib/archivos.js` y `backend/src/lib/fotos.js`.
