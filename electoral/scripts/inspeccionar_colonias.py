#!/usr/bin/env python3
"""
inspeccionar_colonias.py
Abre el ZIP/shapefile de colonias del IECM y reporta TODO lo necesario para
diseñar la tabla geo.colonias SIN adivinar (regla de oro: los campos reales
del shapefile determinan el modelo, no al revés).

Reporta:
  - número de polígonos
  - CRS (para saber si hay que reproyectar a 4326, como pasó con la BGD en 32614)
  - lista de campos con su tipo
  - una muestra de filas (primeras 5) con todos sus atributos
  - tipos de geometría presentes (Polygon vs MultiPolygon mezclados)
  - conteo de colonias por alcaldía (si hay un campo que parezca alcaldía)
  - chequeo de validez geométrica (ST_IsValid equivalente en geopandas)

Uso:
    python inspeccionar_colonias.py data/raw/colonias_iecm/2022/<archivo>.zip
    python inspeccionar_colonias.py data/raw/colonias_iecm/2022/           # busca el .zip/.shp dentro
"""
import sys
import zipfile
from pathlib import Path

try:
    import geopandas as gpd
except ImportError:
    print("Falta geopandas. Instala: pip install geopandas --break-system-packages", file=sys.stderr)
    sys.exit(1)


def localizar_fuente(ruta: Path) -> str:
    """Devuelve una ruta que geopandas pueda abrir (zip:// o .shp directo)."""
    if ruta.is_dir():
        # buscar un .zip primero, luego un .shp
        zips = list(ruta.glob("*.zip"))
        if zips:
            return _ruta_en_zip(zips[0])
        shps = list(ruta.glob("*.shp"))
        if shps:
            return str(shps[0])
        raise FileNotFoundError(f"No hay .zip ni .shp en {ruta}")
    if ruta.suffix.lower() == ".zip":
        return _ruta_en_zip(ruta)
    return str(ruta)


def _ruta_en_zip(zip_path: Path) -> str:
    """geopandas puede leer 'zip://archivo.zip' si hay un .shp adentro."""
    with zipfile.ZipFile(zip_path) as z:
        shps = [n for n in z.namelist() if n.lower().endswith(".shp")]
        if not shps:
            raise FileNotFoundError(f"El zip {zip_path} no contiene .shp: {z.namelist()}")
        if len(shps) > 1:
            print(f"  ⚠ El zip tiene varios .shp: {shps}. Usando el primero.")
        return f"zip://{zip_path}!{shps[0]}"


def main():
    if len(sys.argv) < 2:
        print("Uso: python inspeccionar_colonias.py <ruta_zip_o_dir_o_shp>", file=sys.stderr)
        sys.exit(1)

    fuente = localizar_fuente(Path(sys.argv[1]))
    print(f"→ Abriendo: {fuente}")
    gdf = gpd.read_file(fuente)

    print("\n" + "=" * 60)
    print(f"POLÍGONOS: {len(gdf):,}")
    print(f"CRS: {gdf.crs}")
    if gdf.crs and gdf.crs.to_epsg() != 4326:
        print(f"  ⚠ NO es 4326 → habrá que reproyectar (epsg actual: {gdf.crs.to_epsg()})")
    else:
        print("  ✓ Ya está en 4326 (o CRS geográfico)")

    print("\n" + "-" * 60)
    print("CAMPOS (nombre : tipo):")
    for col in gdf.columns:
        if col == "geometry":
            continue
        print(f"  {col:20} : {gdf[col].dtype}")

    print("\n" + "-" * 60)
    print("TIPOS DE GEOMETRÍA presentes:")
    print(gdf.geom_type.value_counts().to_string())

    print("\n" + "-" * 60)
    print("MUESTRA (primeras 5 filas, sin geometría):")
    cols_no_geom = [c for c in gdf.columns if c != "geometry"]
    with_pd = gdf[cols_no_geom].head(5)
    for i, row in with_pd.iterrows():
        print(f"\n  Fila {i}:")
        for c in cols_no_geom:
            print(f"    {c:20} = {row[c]!r}")

    print("\n" + "-" * 60)
    print("VALIDEZ GEOMÉTRICA:")
    invalidas = (~gdf.geometry.is_valid).sum()
    print(f"  Geometrías inválidas: {invalidas} de {len(gdf)}")
    if invalidas:
        print("  ⚠ Habrá que aplicar make_valid() o buffer(0) al cargar")

    # Heurística: ¿hay un campo que parezca 'alcaldía' o 'municipio'?
    print("\n" + "-" * 60)
    print("CANDIDATOS a campo de ALCALDÍA/MUNICIPIO (para ligar con ambito):")
    posibles = [c for c in cols_no_geom
                if any(k in c.lower() for k in ["alc", "mun", "deleg", "dt", "demarc"])]
    if posibles:
        for c in posibles:
            vals = gdf[c].nunique()
            print(f"  {c}: {vals} valores únicos")
            if vals <= 20:
                print(f"    → {sorted(gdf[c].dropna().unique().tolist())}")
    else:
        print("  (ninguno obvio — revisar la muestra de arriba)")

    # Heurística: ¿campo de clave única de colonia?
    print("\n" + "-" * 60)
    print("CANDIDATOS a CLAVE ÚNICA de colonia:")
    for c in cols_no_geom:
        n_unicos = gdf[c].nunique()
        if n_unicos == len(gdf):
            print(f"  {c}: ÚNICO en todas las filas ({n_unicos}) — posible llave natural")

    print("\n" + "=" * 60)
    print("Pega TODO este reporte en el chat para diseñar geo.colonias.")


if __name__ == "__main__":
    main()
