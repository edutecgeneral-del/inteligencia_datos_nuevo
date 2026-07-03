# -*- coding: utf-8 -*-
"""
geo_calle.py — Cascada de geolocalización a CALLE, compartida por todos los
adaptadores de ingesta (rss, sitemap, gnews). Escalable a cualquier municipio.

Idea: de un texto, intenta ubicar a CALLE (precisa) usando lo que ya vive en la
base + Nominatim; si no lo logra, devuelve None y core.ingerir_mencion caerá a
COLONIA por su cuenta. Así "calle → si no, colonia" queda garantizado y uniforme.

Uso:
    from geo_calle import cargar_config_municipio, geocodificar_calle
    cfg = cargar_config_municipio(conn, municipio_id)   # anclas, colonias, bbox, ancla
    latlng = geocodificar_calle(conn, texto, cfg)        # (lat,lng) o None
"""
import time, json, urllib.request, urllib.parse

NOMINATIM = "https://nominatim.openstreetmap.org/search"
UA = "GAM-Inteligencia/1.0 (monitoreo municipal; geo a calle)"

def cargar_config_municipio(conn, municipio_id):
    """Lee de la base, para el municipio: nombre, anclas, colonias (nombres largos),
    ancla de Nominatim y bounding box (automático desde las colonias)."""
    import psycopg2.extras
    cfg = {"municipio_id": municipio_id, "nombre": "", "anclas": [],
           "colonias": [], "bbox": None, "nominatim_ancla": None}
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute("""
            SELECT m.nombre, mm.anclas_busqueda, mm.props->>'nominatim_ancla' AS ancla
            FROM core.municipio_monitoreo mm JOIN core.municipios m ON m.id=mm.municipio_id
            WHERE mm.municipio_id=%s
        """, (municipio_id,))
        r = cur.fetchone()
        if not r:
            raise SystemExit(f"El municipio {municipio_id} no está en core.municipio_monitoreo.")
        cfg["nombre"] = r["nombre"]
        cfg["anclas"] = list(r["anclas_busqueda"] or [])
        cfg["nominatim_ancla"] = r["ancla"] or (
            cfg["anclas"][0] + ", México" if cfg["anclas"] else r["nombre"])
        cur.execute("SELECT nombre FROM core.colonias WHERE municipio_id=%s", (municipio_id,))
        cfg["colonias"] = [row["nombre"] for row in cur.fetchall()
                           if row["nombre"] and len(row["nombre"]) >= 6]
        cur.execute("""
            SELECT ST_XMin(e) x0, ST_YMin(e) y0, ST_XMax(e) x1, ST_YMax(e) y1
            FROM (SELECT ST_Extent(geom) e FROM core.colonias WHERE municipio_id=%s) s
        """, (municipio_id,))
        b = cur.fetchone()
        if b and b["x0"] is not None:
            cfg["bbox"] = (float(b["x0"]), float(b["y0"]), float(b["x1"]), float(b["y1"]))
    return cfg

# Estado para respetar el límite de 1 req/seg de Nominatim (compartido en el proceso)
_ultima_nominatim = [0.0]

def geocodificar_calle(conn, texto, cfg):
    """extraer_direccion (base) → Nominatim (anclado al municipio) → valida bbox.
    Devuelve (lat,lng) si logra CALLE dentro del municipio, o None."""
    # core.extraer_direccion devuelve TABLA(tiene_direccion, direccion, tipo)
    with conn.cursor() as cur:
        cur.execute("SELECT tiene_direccion, direccion FROM core.extraer_direccion(%s)", (texto,))
        row = cur.fetchone()
    if not row or not row[0]:        # tiene_direccion = False → no hay calle
        return None
    calle = row[1]                    # direccion
    if not calle or len(calle) < 5:
        return None
    consulta = f"{calle}, {cfg['nominatim_ancla']}"
    # Respetar 1 req/seg de Nominatim
    dt = time.time() - _ultima_nominatim[0]
    if dt < 1.1:
        time.sleep(1.1 - dt)
    _ultima_nominatim[0] = time.time()
    params = urllib.parse.urlencode({"q": consulta, "format": "json", "limit": 1})
    try:
        req = urllib.request.Request(NOMINATIM + "?" + params, headers={"User-Agent": UA})
        res = json.loads(urllib.request.urlopen(req, timeout=20).read().decode("utf-8", "ignore"))
    except Exception:
        return None
    if not res:
        return None
    lat, lng = float(res[0]["lat"]), float(res[0]["lon"])
    if cfg["bbox"]:
        x0, y0, x1, y1 = cfg["bbox"]
        if not (x0 <= lng <= x1 and y0 <= lat <= y1):
            return None  # fuera del municipio → que caiga a colonia
    return (lat, lng)
