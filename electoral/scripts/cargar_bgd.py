"""
cargar_bgd.py — Carga los shapefiles electorales del INE al schema geo de Supabase.
 
Toma el .7z ya descargado (data/raw/), extrae los 7 shapefiles electorales, los
reproyecta de UTM 14N (EPSG:32614) a WGS84 (EPSG:4326) —igual que core.colonias—
y los inserta con geopandas.to_postgis, mapeando los campos REALES del INE a las
columnas del schema geo.
 
Idempotente por marco: registra el corte en geo.marcos y borra/recarga las filas de
ese marco antes de insertar, para poder re-correrlo sin duplicar.
 
Requisitos (tu máquina):
  sudo apt install p7zip-full
  pip install geopandas sqlalchemy geoalchemy2 psycopg2-binary
Variables de entorno:
  DATABASE_URL=postgresql://...  (session pooler de Supabase, el mismo de los ETLs)
Uso:
  python3 cargar_bgd.py --entidad 09
  python3 cargar_bgd.py --entidad 09 --solo secciones      # una sola capa
"""
 
import argparse
import os
import shutil
import subprocess
import sys
from pathlib import Path
 
RAIZ = Path(__file__).resolve().parent.parent
DIR_RAW = RAIZ / "data" / "raw"
DIR_WORK = RAIZ / "data" / "processed" / "_carga"
 
CRS_ORIGEN = 32614   # UTM 14N (lo que trae el INE)
CRS_DESTINO = 4326   # WGS84 (igual que core.colonias)
 
# Mapeo: capa lógica -> (nombre .shp, tabla geo, {campo_shp: columna_tabla})
# Los nombres de campo del shp llegan en minúsculas o mayúsculas según la capa;
# el cargador normaliza a minúsculas antes de mapear.
CAPAS = {
    "entidad": {
        "shp": "ENTIDAD.shp", "tabla": "entidades",
        "campos": {"entidad": "entidad", "nombre": "nombre", "circunscri": "circunscripcion"},
    },
    "municipios": {
        "shp": "MUNICIPIO.shp", "tabla": "municipios_ine",
        "campos": {"entidad": "entidad", "municipio": "municipio", "nombre": "nombre"},
    },
    "distritos_f": {
        "shp": "DISTRITO_FEDERAL.shp", "tabla": "distritos_federales",
        "campos": {"entidad": "entidad", "distrito_f": "distrito_f", "tipo": "tipo"},
    },
    "distritos_l": {
        "shp": "DISTRITO_LOCAL.shp", "tabla": "distritos_locales",
        "campos": {"entidad": "entidad", "distrito_l": "distrito_l"},
    },
    "secciones": {
        "shp": "SECCION.shp", "tabla": "secciones",
        "campos": {"entidad": "entidad", "seccion": "seccion", "distrito_f": "distrito_f",
                   "distrito_l": "distrito_l", "municipio": "municipio", "tipo": "tipo"},
    },
    "localidades": {
        "shp": "LOCALIDAD.shp", "tabla": "localidades",
        "campos": {"entidad": "entidad", "municipio": "municipio", "seccion": "seccion",
                   "localidad": "localidad", "nombre": "nombre", "tipo": "tipo",
                   "cabecera": "cabecera", "status": "status",
                   "distrito_f": "distrito_f", "distrito_l": "distrito_l"},
    },
    "modulos": {
        "shp": "MODULO.shp", "tabla": "modulos",
        "campos": {"modulo": "modulo", "entidad": "entidad", "distrito": "distrito",
                   "municipio": "municipio", "seccion": "seccion", "localidad": "localidad",
                   "tipo": "tipo", "domicilio": "domicilio", "dias_atenc": "dias_atencion",
                   "horario": "horario", "referencia": "referencia",
                   "cod_postal": "codigo_postal", "observacio": "observaciones"},
    },
}
 
 
def descomprimir(entidad):
    cand = sorted(DIR_RAW.glob(f"*/{entidad} *.7z"))
    if not cand:
        sys.exit(f"No hay .7z para entidad {entidad}. Corre descargar_bgd.py --entidad {entidad}.")
    ruta_7z = cand[-1]
    corte = ruta_7z.parent.name
    exe = shutil.which("7z") or shutil.which("7za")
    if not exe:
        sys.exit("Falta p7zip: sudo apt install p7zip-full")
    work = DIR_WORK / ruta_7z.stem
    if work.exists():
        shutil.rmtree(work)
    work.mkdir(parents=True, exist_ok=True)
    print(f"descomprimiendo {ruta_7z.name}…")
    r = subprocess.run([exe, "x", str(ruta_7z), f"-o{work}", "-y"], capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"error al descomprimir:\n{r.stderr[-400:]}")
    return work, corte
 
 
def registrar_marco(engine, corte):
    """Inserta el marco si no existe y devuelve su id."""
    from sqlalchemy import text
    fecha = None
    # BGD_15_diciembre_2025 -> intenta derivar fecha (opcional, no crítico)
    with engine.begin() as cx:
        row = cx.execute(text("SELECT id FROM geo.marcos WHERE clave=:c"), {"c": corte}).fetchone()
        if row:
            return row[0]
        row = cx.execute(
            text("INSERT INTO geo.marcos (clave, descripcion, fecha_corte) "
                 "VALUES (:c, :d, :f) RETURNING id"),
            {"c": corte, "d": f"Base Geográfica Digital INE — {corte}", "f": fecha},
        ).fetchone()
        return row[0]
 
 
def cargar_capa(gpd, engine, work, corte, marco_id, clave, cfg):
    from sqlalchemy import text
    shp = next(work.rglob(cfg["shp"]), None)
    if not shp:
        print(f"  · {clave}: no se encontró {cfg['shp']}, se omite")
        return
 
    gdf = gpd.read_file(shp)
    gdf.columns = [c.lower() for c in gdf.columns]  # normaliza nombres de campo
 
    # Reproyección a 4326
    if gdf.crs is None:
        gdf.set_crs(epsg=CRS_ORIGEN, inplace=True)
    gdf = gdf.to_crs(epsg=CRS_DESTINO)
 
    # Selecciona y renombra solo los campos que van al schema
    renombre = {}
    for campo_shp, col_tabla in cfg["campos"].items():
        if campo_shp in gdf.columns:
            renombre[campo_shp] = col_tabla
    faltantes = [c for c in cfg["campos"] if c not in gdf.columns]
    if faltantes:
        print(f"  · {clave}: campos ausentes en el shp (se ignoran): {faltantes}")
 
    out = gdf[list(renombre) + [gdf.geometry.name]].rename(columns=renombre)
    out = out.rename_geometry("geom")
    out["marco_id"] = marco_id
 
    # El INE mezcla Polygon y MultiPolygon en la misma capa, pero las tablas geo
    # exigen MultiPolygon. Homogeneizamos: todo Polygon se envuelve en MultiPolygon.
    from shapely.geometry import MultiPolygon, Polygon
    geom_tipos = set(out.geom.geom_type.dropna().unique())
    if geom_tipos & {"Polygon", "MultiPolygon"}:
        out["geom"] = out.geom.apply(
            lambda g: MultiPolygon([g]) if isinstance(g, Polygon) else g
        )
 
    # Idempotencia: limpia las filas de este marco antes de insertar
    with engine.begin() as cx:
        cx.execute(text(f"DELETE FROM geo.{cfg['tabla']} WHERE marco_id=:m"), {"m": marco_id})
 
    out.to_postgis(cfg["tabla"], engine, schema="geo", if_exists="append", index=False)
    print(f"  ✓ {clave}: {len(out)} registros → geo.{cfg['tabla']}")
 
 
def main():
    ap = argparse.ArgumentParser(description="Carga shapefiles electorales del INE a geo.")
    ap.add_argument("--entidad", required=True, help="Clave INE de 2 dígitos (09=CDMX).")
    ap.add_argument("--solo", help="Cargar solo una capa (secciones, municipios, etc.).")
    args = ap.parse_args()
 
    url = os.environ.get("DATABASE_URL")
    if not url:
        sys.exit("Falta DATABASE_URL en el entorno (la misma cadena pooler de los ETLs).")
 
    try:
        import geopandas as gpd
        from sqlalchemy import create_engine
    except ImportError as e:
        sys.exit(f"Falta dependencia: {e}. Instala: pip install geopandas sqlalchemy geoalchemy2 psycopg2-binary")
 
    entidad = args.entidad.zfill(2)
    work, corte = descomprimir(entidad)
    print(f"marco de corte: {corte}\n")
 
    # SQLAlchemy quiere el driver explícito
    engine = create_engine(url.replace("postgresql://", "postgresql+psycopg2://", 1))
    marco_id = registrar_marco(engine, corte)
 
    capas = {args.solo: CAPAS[args.solo]} if args.solo else CAPAS
    if args.solo and args.solo not in CAPAS:
        sys.exit(f"Capa '{args.solo}' no existe. Opciones: {', '.join(CAPAS)}")
 
    for clave, cfg in capas.items():
        try:
            cargar_capa(gpd, engine, work, corte, marco_id, clave, cfg)
        except Exception as e:
            print(f"  ✗ {clave}: {e}", file=sys.stderr)
 
    print("\nListo. Verifica con: SELECT count(*) FROM geo.secciones;")
 
 
if __name__ == "__main__":
    main()