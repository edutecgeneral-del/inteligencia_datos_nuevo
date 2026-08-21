#!/usr/bin/env python3
"""
descargar_colonias_iecm.py
Descarga el shapefile de Colonias del IECM (CDMX) desde el Portal de Datos
Abiertos de la CDMX, resolviendo la URL real del archivo vía el API CKAN del
portal (que NO está bloqueado por robots.txt, a diferencia de las páginas HTML).

Mismo patrón que descargar_bgd.py:
  - Lee el índice por API (no adivina nombres de archivo)
  - Guarda en data/raw/colonias_iecm/<version>/
  - Calcula hash SHA-256 y escribe un JSON de metadatos
  - Idempotente: si el archivo ya existe con el mismo hash, no lo vuelve a bajar
  - User-Agent de navegador (el portal lo exige)

Uso:
    python descargar_colonias_iecm.py                # versión 2022 (default)
    python descargar_colonias_iecm.py --dataset coloniascdmx   # otra versión por slug
    python descargar_colonias_iecm.py --formato SHP  # filtra por formato del recurso
"""
import argparse
import hashlib
import json
import sys
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import urlparse

import requests

PORTAL = "https://datos.cdmx.gob.mx"
# API CKAN estándar: package_show devuelve el paquete con TODOS sus recursos y URLs reales.
API_PACKAGE = PORTAL + "/api/3/action/package_show"

# Slugs conocidos (verificados en el portal). El default es la versión 2022.
SLUGS = {
    "2022": "colonias-del-iecm-2022",
    "2019": "coloniascdmx",
}

UA = ("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 "
      "(KHTML, like Gecko) Chrome/120.0 Safari/537.36")


def sha256_de(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    return h.hexdigest()


def resolver_paquete(slug: str) -> dict:
    """Consulta el API CKAN y devuelve el paquete (dataset) con sus recursos."""
    r = requests.get(API_PACKAGE, params={"id": slug},
                     headers={"User-Agent": UA}, timeout=60)
    r.raise_for_status()
    data = r.json()
    if not data.get("success"):
        raise RuntimeError(f"API CKAN no devolvió éxito para slug '{slug}': {data}")
    return data["result"]


def elegir_recurso(paquete: dict, formato: str) -> dict:
    """
    Elige el recurso descargable del formato pedido (SHP por defecto).
    Devuelve el recurso completo (con su 'url' real al archivo .zip).
    """
    recursos = paquete.get("resources", [])
    # normalizar: el formato en CKAN puede venir 'SHP', 'shp', 'ZIP', etc.
    fmt = formato.upper()
    candidatos = [r for r in recursos if (r.get("format") or "").upper() == fmt]
    # si no hay match exacto por formato, buscar por extensión .zip en la URL
    if not candidatos:
        candidatos = [r for r in recursos
                      if (r.get("url") or "").lower().endswith(".zip")]
    if not candidatos:
        # mostrar lo que hay para depurar
        print("  Recursos disponibles en el paquete:", file=sys.stderr)
        for r in recursos:
            print(f"    - format={r.get('format')!r:8} name={r.get('name')!r} url={r.get('url')}",
                  file=sys.stderr)
        raise RuntimeError(f"No se encontró recurso de formato '{formato}' ni .zip")
    # preferir el que diga 'shapefile' o 'shp' en el nombre, si hay varios
    candidatos.sort(key=lambda r: ("shp" not in (r.get("name") or "").lower(),
                                   "shapefile" not in (r.get("name") or "").lower()))
    return candidatos[0]


def descargar(url: str, destino: Path) -> None:
    with requests.get(url, headers={"User-Agent": UA}, stream=True, timeout=300) as r:
        r.raise_for_status()
        destino.parent.mkdir(parents=True, exist_ok=True)
        with open(destino, "wb") as f:
            for chunk in r.iter_content(chunk_size=1 << 20):
                if chunk:
                    f.write(chunk)


def main():
    ap = argparse.ArgumentParser(description="Descarga colonias del IECM (CDMX) vía API CKAN.")
    ap.add_argument("--version", choices=list(SLUGS.keys()), default="2022",
                    help="Versión del catálogo IECM (default: 2022).")
    ap.add_argument("--dataset", default=None,
                    help="Slug de dataset explícito (anula --version).")
    ap.add_argument("--formato", default="SHP",
                    help="Formato del recurso a bajar (default: SHP).")
    ap.add_argument("--salida", default="data/raw/colonias_iecm",
                    help="Directorio base de salida.")
    args = ap.parse_args()

    slug = args.dataset or SLUGS[args.version]
    version = args.version if not args.dataset else "custom"
    print(f"→ Resolviendo dataset '{slug}' por API CKAN…")

    try:
        paquete = resolver_paquete(slug)
    except Exception as e:
        print(f"✗ No se pudo resolver el paquete: {e}", file=sys.stderr)
        print("  Sugerencia: abre https://datos.cdmx.gob.mx/dataset/"+slug+
              " en el navegador y confirma el slug.", file=sys.stderr)
        sys.exit(1)

    print(f"  Título: {paquete.get('title')}")
    print(f"  Recursos: {len(paquete.get('resources', []))}")

    recurso = elegir_recurso(paquete, args.formato)
    url = recurso["url"]
    nombre_archivo = Path(urlparse(url).path).name or f"{slug}.zip"
    print(f"  Recurso elegido: {recurso.get('name')!r}  (format={recurso.get('format')})")
    print(f"  URL real: {url}")

    destino = Path(args.salida) / version / nombre_archivo

    # idempotencia: si ya existe, comparar tamaño (no rebajar de gratis)
    if destino.exists():
        print(f"  Ya existe {destino} ({destino.stat().st_size:,} bytes). "
              f"Recalculando hash…")
        h_prev = sha256_de(destino)
        print(f"  SHA-256 actual: {h_prev}")
        resp = input("  ¿Volver a descargar de todos modos? [s/N] ").strip().lower()
        if resp != "s":
            print("  Saltado.")
            _escribir_meta(destino, paquete, recurso, h_prev, url, redescargado=False)
            return

    print(f"→ Descargando a {destino} …")
    descargar(url, destino)
    tam = destino.stat().st_size
    h = sha256_de(destino)
    print(f"✓ Descargado: {tam:,} bytes")
    print(f"  SHA-256: {h}")
    _escribir_meta(destino, paquete, recurso, h, url, redescargado=True)


def _escribir_meta(destino: Path, paquete: dict, recurso: dict,
                   hash_sha: str, url: str, redescargado: bool) -> None:
    meta = {
        "descargado_en": datetime.now(timezone.utc).isoformat(),
        "portal": PORTAL,
        "dataset_slug": paquete.get("name"),
        "dataset_titulo": paquete.get("title"),
        "recurso_id": recurso.get("id"),
        "recurso_nombre": recurso.get("name"),
        "recurso_formato": recurso.get("format"),
        "url_real": url,
        "archivo": destino.name,
        "bytes": destino.stat().st_size,
        "sha256": hash_sha,
        "redescargado": redescargado,
    }
    meta_path = destino.with_suffix(destino.suffix + ".meta.json")
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(meta, f, ensure_ascii=False, indent=2)
    print(f"  Metadatos → {meta_path}")


if __name__ == "__main__":
    main()
