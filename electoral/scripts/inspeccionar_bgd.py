"""
inspeccionar_bgd.py — Inspección de la Base Geográfica Digital del INE (Fase 3).
 
REGLA DE ORO de la metodología: este script NO diseña tablas ni modifica datos.
Solo LEE el shapefile oficial y REPORTA qué contiene, para que los campos reales
determinen el modelo de la base — y no al revés.
 
Qué hace:
  1. Descomprime el .7z de data/raw/ a una carpeta temporal de trabajo (processed/_inspeccion/).
  2. Encuentra todos los .shp que trae el paquete del INE.
  3. Para cada shapefile reporta:
       - sistema de coordenadas (CRS) y si necesita reproyección a WGS84
       - lista de campos con su tipo
       - número de registros (secciones, distritos, municipios, etc.)
       - conteo de geometrías inválidas y vacías
       - valores distintos de las columnas clave (entidad, distrito, sección…)
       - una fila de muestra (para ver el contenido real)
  4. Escribe el reporte como JSON en data/processed/_inspeccion/reporte_{corte}_{entidad}.json
     y lo imprime en pantalla.
 
Este reporte JSON es el insumo para diseñar el esquema (fase siguiente).
 
Requisitos en tu máquina:
  - p7zip para descomprimir:   sudo apt install p7zip-full
  - geopandas:                 pip install geopandas
Uso:
  python3 inspeccionar_bgd.py --entidad 09
  python3 inspeccionar_bgd.py --archivo "data/raw/BGD_15_diciembre_2025/09 CIUDAD DE MEXICO.7z"
"""
 
import argparse
import json
import shutil
import subprocess
import sys
from datetime import datetime, timezone
from pathlib import Path
 
RAIZ = Path(__file__).resolve().parent.parent
DIR_RAW = RAIZ / "data" / "raw"
DIR_INSPECCION = RAIZ / "data" / "processed" / "_inspeccion"
 
 
def buscar_7z(entidad=None, archivo=None):
    """Localiza el .7z a inspeccionar: por ruta explícita o por entidad."""
    if archivo:
        p = Path(archivo)
        if not p.is_absolute():
            p = RAIZ / p
        if not p.exists():
            sys.exit(f"No existe el archivo: {p}")
        return p
    # Por entidad: busca en data/raw/*/ un .7z que empiece con la clave.
    candidatos = sorted(DIR_RAW.glob(f"*/{entidad} *.7z"))
    if not candidatos:
        sys.exit(f"No encontré ningún .7z para la entidad {entidad} en {DIR_RAW}. "
                 f"¿Ya corriste descargar_bgd.py --entidad {entidad}?")
    # Si hay varias versiones (cortes), toma la más reciente por nombre de carpeta.
    return candidatos[-1]
 
 
def descomprimir(ruta_7z, destino):
    """Extrae el .7z con p7zip. Requiere 7z/7za instalado."""
    exe = shutil.which("7z") or shutil.which("7za") or shutil.which("7zr")
    if not exe:
        sys.exit("Falta p7zip. Instálalo con: sudo apt install p7zip-full")
    if destino.exists():
        shutil.rmtree(destino)
    destino.mkdir(parents=True, exist_ok=True)
    print(f"   descomprimiendo {ruta_7z.name}…")
    r = subprocess.run([exe, "x", str(ruta_7z), f"-o{destino}", "-y"],
                       capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"Error al descomprimir:\n{r.stderr[-500:]}")
    return destino
 
 
def inspeccionar_shp(shp_path, gpd):
    """Lee un shapefile y devuelve un dict con su descripción real."""
    import warnings
    warnings.filterwarnings("ignore")
 
    gdf = gpd.read_file(shp_path)
 
    # CRS
    crs = gdf.crs
    crs_txt = str(crs) if crs else "SIN CRS DEFINIDO"
    epsg = None
    try:
        epsg = crs.to_epsg() if crs else None
    except Exception:
        pass
 
    # Campos y tipos (excluye la columna de geometría)
    campos = []
    for col in gdf.columns:
        if col == gdf.geometry.name:
            continue
        campos.append({"campo": col, "tipo": str(gdf[col].dtype)})
 
    # Geometrías inválidas / vacías
    try:
        invalidas = int((~gdf.geometry.is_valid).sum())
    except Exception:
        invalidas = None
    vacias = int(gdf.geometry.is_empty.sum())
    tipos_geom = sorted({str(t) for t in gdf.geometry.geom_type.unique()})
 
    # Valores distintos de columnas candidatas a clave (entidad/distrito/seccion/municipio)
    claves_interes = [c for c in gdf.columns
                      if any(k in c.upper() for k in
                             ("ENTIDAD", "DISTRITO", "SECCION", "MUNICIPIO", "CLAVE", "CVE"))]
    distintos = {}
    for c in claves_interes:
        try:
            n = int(gdf[c].nunique())
            muestra = [str(v) for v in gdf[c].dropna().unique()[:5]]
            distintos[c] = {"valores_distintos": n, "muestra": muestra}
        except Exception:
            pass
 
    # Una fila de muestra (sin la geometría, para ver contenido real)
    muestra_fila = {}
    if len(gdf):
        fila = gdf.iloc[0]
        for col in gdf.columns:
            if col == gdf.geometry.name:
                continue
            muestra_fila[col] = str(fila[col])
 
    return {
        "archivo_shp": shp_path.name,
        "registros": int(len(gdf)),
        "crs": crs_txt,
        "epsg": epsg,
        "necesita_reproyeccion_wgs84": (epsg != 4326),
        "tipos_geometria": tipos_geom,
        "geometrias_invalidas": invalidas,
        "geometrias_vacias": vacias,
        "num_campos": len(campos),
        "campos": campos,
        "columnas_clave_detectadas": distintos,
        "fila_muestra": muestra_fila,
    }
 
 
def main():
    ap = argparse.ArgumentParser(description="Inspecciona (no modifica) la BGD del INE.")
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--entidad", help="Clave INEGI de 2 dígitos (09 = CDMX).")
    g.add_argument("--archivo", help="Ruta explícita al .7z.")
    args = ap.parse_args()
 
    try:
        import geopandas as gpd
    except ImportError:
        sys.exit("Falta geopandas. Instálalo con: pip install geopandas")
 
    ruta_7z = buscar_7z(entidad=args.entidad, archivo=args.archivo)
    corte = ruta_7z.parent.name
    etiqueta = ruta_7z.stem  # p.ej. "09 CIUDAD DE MEXICO"
    print(f"\n══ Inspección · {etiqueta} · corte {corte} ══")
 
    work = DIR_INSPECCION / "_work" / etiqueta
    descomprimir(ruta_7z, work)
 
    shps = sorted(work.rglob("*.shp"))
    if not shps:
        sys.exit("No se encontraron archivos .shp dentro del paquete.")
    print(f"   {len(shps)} shapefile(s) encontrados\n")
 
    reporte = {
        "fuente": "INE — SIGE — Base Geográfica Digital (Shapefile)",
        "marco_corte": corte,
        "paquete": ruta_7z.name,
        "inspeccionado_utc": datetime.now(timezone.utc).isoformat(),
        "shapefiles": [],
    }
 
    for shp in shps:
        print(f"   → {shp.relative_to(work)}")
        try:
            info = inspeccionar_shp(shp, gpd)
            info["ruta_relativa"] = str(shp.relative_to(work))
            reporte["shapefiles"].append(info)
            print(f"     {info['registros']} registros · {info['num_campos']} campos · "
                  f"CRS {info['epsg'] or info['crs']} · geom {','.join(info['tipos_geometria'])}")
            if info["geometrias_invalidas"]:
                print(f"     ⚠ {info['geometrias_invalidas']} geometrías inválidas")
        except Exception as e:
            print(f"     ✗ error: {e}")
            reporte["shapefiles"].append({"archivo_shp": shp.name, "error": str(e)})
 
    DIR_INSPECCION.mkdir(parents=True, exist_ok=True)
    salida = DIR_INSPECCION / f"reporte_{corte}_{etiqueta.split()[0]}.json"
    salida.write_text(json.dumps(reporte, ensure_ascii=False, indent=2), encoding="utf-8")
 
    print(f"\n✓ Reporte escrito en: {salida.relative_to(RAIZ)}")
    print("  Este reporte es el insumo para diseñar el esquema. Revísalo antes de crear tablas.")
 
    # Limpieza opcional del work: se deja para que puedas revisar los .shp si quieres.
    print(f"  (Los shapefiles extraídos quedaron en {work.relative_to(RAIZ)} por si quieres verlos.)")
 
 
if __name__ == "__main__":
    main()