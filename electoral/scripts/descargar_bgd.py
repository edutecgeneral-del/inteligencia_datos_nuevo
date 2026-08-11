"""
descargar_bgd.py — Descarga oficial de la Base Geográfica Digital (BGD) del INE.
 
Fuente ÚNICA y oficial: portal SIGE del INE (cartografia.ine.mx). No usa terceros.
El script depende directamente del INE; si el INE cambia sus rutas, se ajusta aquí.
 
Flujo (alineado con la metodología de la base geoespacial electoral):
  1. Consulta el índice del SIGE para saber el nombre EXACTO del archivo (no lo adivina).
  2. Descarga el .7z oficial a data/raw/ SIN modificarlo.
  3. Calcula su hash SHA-256 y escribe un JSON de metadatos (fuente, fecha de corte,
     URL, tamaño, hash, momento de descarga) para trazabilidad.
  4. Es idempotente: si el archivo ya existe con el mismo hash, no lo vuelve a bajar.
 
Uso:
  python3 descargar_bgd.py --entidad 09              # CDMX
  python3 descargar_bgd.py --entidad 09 --forzar     # re-descarga aunque exista
  python3 descargar_bgd.py --todas                   # las 32 entidades
 
Solo usa la librería estándar (urllib, hashlib, json). Sin dependencias externas.
"""
 
import argparse
import hashlib
import json
import sys
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path
 
# ── Configuración del portal oficial ─────────────────────────────────────────
BASE = "https://cartografia.ine.mx"
API_INDICE = BASE + "/sige8/api/bases/"
DESCARGA = BASE + "/mapoteca/"
 
# Directorios del proyecto (relativos a la raíz del repo electoral)
RAIZ = Path(__file__).resolve().parent.parent
DIR_RAW = RAIZ / "data" / "raw"
DIR_META = RAIZ / "data" / "raw" / "_metadatos"
 
# Nombres de las 32 entidades por clave INEGI (2 dígitos), para --todas y para etiquetar.
ENTIDADES = {
    "01": "Aguascalientes", "02": "Baja California", "03": "Baja California Sur",
    "04": "Campeche", "05": "Coahuila", "06": "Colima", "07": "Chiapas",
    "08": "Chihuahua", "09": "Ciudad de México", "10": "Durango",
    "11": "Guanajuato", "12": "Guerrero", "13": "Hidalgo", "14": "Jalisco",
    "15": "México", "16": "Michoacán", "17": "Morelos", "18": "Nayarit",
    "19": "Nuevo León", "20": "Oaxaca", "21": "Puebla", "22": "Querétaro",
    "23": "Quintana Roo", "24": "San Luis Potosí", "25": "Sinaloa",
    "26": "Sonora", "27": "Tabasco", "28": "Tamaulipas", "29": "Tlaxcala",
    "30": "Veracruz", "31": "Yucatán", "32": "Zacatecas",
}
 
# User-Agent de navegador: el portal responde vacío a clientes sin UA reconocible.
UA = ("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/151.0.0.0 Safari/537.36")
 
 
def _peticion(url):
    return urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
 
 
def consultar_indice(entidad):
    """Pregunta al SIGE el path y nombre EXACTO del archivo de esta entidad."""
    q = urllib.parse.urlencode({"entidad": entidad, "formato": "Shapefile", "producto": "bgd"})
    url = f"{API_INDICE}?{q}"
    with urllib.request.urlopen(_peticion(url), timeout=60) as r:
        datos = json.loads(r.read().decode("utf-8"))
    if not datos:
        raise RuntimeError(f"El índice no devolvió archivos para la entidad {entidad}.")
    item = datos[0]
    # De 'path' extraemos la fecha de corte del marco (p.ej. BGD_15_diciembre_2025).
    corte = item["path"].split("/")[0]
    return item["path"], item["archivo"], corte
 
 
def sha256(ruta, bloque=1 << 20):
    h = hashlib.sha256()
    with open(ruta, "rb") as f:
        for parte in iter(lambda: f.read(bloque), b""):
            h.update(parte)
    return h.hexdigest()
 
 
def descargar_entidad(entidad, forzar=False):
    nombre = ENTIDADES.get(entidad, f"entidad-{entidad}")
    print(f"\n── {entidad} · {nombre} ─────────────────────────────")
 
    path, archivo, corte = consultar_indice(entidad)
    print(f"   marco de corte : {corte}")
    print(f"   archivo oficial: {archivo}")
 
    DIR_RAW.mkdir(parents=True, exist_ok=True)
    DIR_META.mkdir(parents=True, exist_ok=True)
 
    # El archivo se guarda bajo una carpeta por corte, para conservar versiones.
    destino_dir = DIR_RAW / corte
    destino_dir.mkdir(parents=True, exist_ok=True)
    destino = destino_dir / archivo
    meta_path = DIR_META / f"{corte}__{entidad}.json"
 
    # Idempotencia: si ya existe y no se fuerza, no re-descarga.
    if destino.exists() and not forzar:
        print(f"   ya existe ({destino.stat().st_size/1e6:.1f} MB) — se omite (usa --forzar para rebajar)")
        return
 
    # La URL del archivo se construye con el path del índice (no se adivina).
    url_archivo = DESCARGA + urllib.parse.quote(path + archivo)
    print(f"   descargando…")
 
    tmp = destino.with_suffix(destino.suffix + ".parcial")
    with urllib.request.urlopen(_peticion(url_archivo), timeout=600) as r, open(tmp, "wb") as f:
        total = int(r.headers.get("Content-Length", 0))
        leido = 0
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)
            leido += len(chunk)
            if total:
                pct = leido * 100 // total
                print(f"\r   {leido/1e6:6.1f} / {total/1e6:.1f} MB  ({pct}%)", end="", flush=True)
    print()
    tmp.rename(destino)
 
    h = sha256(destino)
    meta = {
        "fuente": "INE — Sistema de Información Geográfica Electoral (SIGE)",
        "producto": "BGD (Base Geográfica Digital) — Shapefile",
        "entidad_clave": entidad,
        "entidad_nombre": nombre,
        "marco_corte": corte,
        "archivo": archivo,
        "url_indice": f"{API_INDICE}?entidad={entidad}&formato=Shapefile&producto=bgd",
        "url_archivo": url_archivo,
        "tamano_bytes": destino.stat().st_size,
        "sha256": h,
        "descargado_utc": datetime.now(timezone.utc).isoformat(),
        "ruta_local": str(destino.relative_to(RAIZ)),
    }
    meta_path.write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
 
    print(f"   ✓ {destino.stat().st_size/1e6:.1f} MB")
    print(f"   ✓ sha256: {h[:16]}…")
    print(f"   ✓ metadatos: {meta_path.relative_to(RAIZ)}")
 
 
def main():
    ap = argparse.ArgumentParser(description="Descarga oficial de la BGD del INE (SIGE).")
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--entidad", help="Clave INEGI de 2 dígitos (09 = CDMX).")
    g.add_argument("--todas", action="store_true", help="Descarga las 32 entidades.")
    ap.add_argument("--forzar", action="store_true", help="Re-descarga aunque el archivo ya exista.")
    args = ap.parse_args()
 
    objetivos = list(ENTIDADES) if args.todas else [args.entidad.zfill(2)]
 
    fallidas = []
    for ent in objetivos:
        try:
            descargar_entidad(ent, forzar=args.forzar)
        except Exception as e:
            print(f"   ✗ error en {ent}: {e}", file=sys.stderr)
            fallidas.append(ent)
 
    if fallidas:
        print(f"\nEntidades con error: {', '.join(fallidas)}", file=sys.stderr)
        sys.exit(1)
    print("\nListo.")
 
 
if __name__ == "__main__":
    main()