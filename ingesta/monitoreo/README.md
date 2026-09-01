# Ingesta de monitoreo digital

Componente Python de clasificación de menciones. Ver `arquitectura-ingesta-monitoreo.md`
para el diseño completo.

## Instalación
```bash
pip install -r requirements.txt
# pysentimiento descarga un modelo BETO (~400MB) la primera vez que se usa.
```

## Variables de entorno (conexión a la base)
PGHOST, PGPORT, PGDATABASE, PGUSER, PGPASSWORD

## Uso
```bash
python clasificador.py --campana 1 --lote 200
```
Toma menciones crudas pendientes (core.mencion_cruda), clasifica candidato (reglas SQL),
sentimiento (pysentimiento) y tema (reglas SQL), inserta las válidas en core.mencion_candidato,
y refresca las tablas diarias del panel (core.monitoreo_agregar).

## Pendiente
- `socialvault.py`: cliente que llama la API de Social Vault con los nombres de cada candidato,
  pagina, y mete los posts a staging vía core.mencion_ingerir().
- Programación (cron): correr socialvault.py y luego clasificador.py periódicamente.
