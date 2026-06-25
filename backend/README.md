# Backend — GAM Centro de Inteligencia

Express + Supabase (Postgres/PostGIS). Sirve la capa territorial como GeoJSON.

## Levantar en local

1. Instala dependencias:
       npm install

2. Crea tu archivo `.env` a partir de la plantilla:
       cp .env.example .env
   Edita `.env` y pon tu cadena del **Session pooler** de Supabase en `DATABASE_URL`
   (Supabase → Connect → Session pooler), con tu contraseña real.

3. Arranca:
       npm run dev        # con auto-reload
       # o
       npm start

4. Verifica:
       http://localhost:3001/api/health      -> { ok: true, colonias: 179 }
       http://localhost:3001/api/municipios  -> [ { Gustavo A. Madero ... } ]
       http://localhost:3001/api/colonias    -> FeatureCollection con 179 features

## Endpoints

- `GET /api/health` — salud del servidor + conteo de colonias
- `GET /api/municipios` — lista de municipios (para el selector multi-municipio)
- `GET /api/colonias?municipio_id=1` — colonias como GeoJSON (filtrable por municipio)

## Notas

- Usa la cadena del **pooler** (puerto 5432, IPv4), no la directa (IPv6 falla en WSL).
- El `.env` real NUNCA se versiona (está en .gitignore). Solo se versiona `.env.example`.
- Conexión directa a Postgres con `pg` (no la API REST de Supabase), por eso no expone
  la base al cliente: el front habla con este backend, no con Supabase.
