# -*- coding: utf-8 -*-
"""
municipio_filtro.py — Pre-filtro de pertenencia por municipio, guiado por la base.

Usa los MISMOS patrones que la base (core.municipio_monitoreo.alias_directo), para
que el pre-filtro barato (sobre el título) sea coherente con el veredicto fino de
core.clasificar_pertenencia. Escalable a cualquier municipio: todo sale de la base.

Traduce los operadores de regex POSIX de Postgres a Python:
    \\y (límite de palabra) → \\b
    \\m (inicio de palabra)  → \\b
    \\M (fin de palabra)     → \\b
y normaliza el texto igual que la base: unaccent(lower(...)).

Uso:
    from municipio_filtro import construir_matcher, es_del_municipio
    matcher = construir_matcher(conn, municipio_id)   # lee alias/anclas/colonias
    if es_del_municipio(titulo, matcher): ...
"""
import re, unicodedata

def normalizar(texto):
    """lower + quitar acentos — replica unaccent(lower()) de Postgres."""
    t = (texto or "").lower()
    t = unicodedata.normalize("NFD", t)
    return "".join(c for c in t if unicodedata.category(c) != "Mn")

def traducir_alias(alias_pg):
    """Operadores de regex Postgres → Python."""
    r = alias_pg
    r = r.replace(r"\y", r"\b")
    r = r.replace(r"\m", r"\b")
    r = r.replace(r"\M", r"\b")
    return r

def construir_matcher(conn, municipio_id):
    """Devuelve un dict con patrones compilados (alias + anclas + colonias) leídos
    de la base para el municipio. Cada uno ya normalizado/traducido."""
    import psycopg2.extras
    alias_directo, anclas, colonias = [], [], []
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute("""
            SELECT alias_directo, anclas_busqueda
            FROM core.municipio_monitoreo WHERE municipio_id=%s
        """, (municipio_id,))
        r = cur.fetchone()
        if r:
            alias_directo = list(r["alias_directo"] or [])
            anclas = list(r["anclas_busqueda"] or [])
        cur.execute("SELECT nombre FROM core.colonias WHERE municipio_id=%s", (municipio_id,))
        colonias = [row["nombre"] for row in cur.fetchall()
                    if row["nombre"] and len(row["nombre"]) >= 6]

    patrones = []
    # 1) alias_directo de la base (traducidos) — la señal principal del municipio
    for a in alias_directo:
        try:
            patrones.append(re.compile(traducir_alias(a)))
        except re.error:
            pass
    # 2) anclas de búsqueda como literales normalizados (cinturón + tirantes)
    for a in anclas:
        na = normalizar(a)
        if na:
            patrones.append(re.compile(re.escape(na)))
    # 3) colonias (nombre completo, con límite de palabra) — capta títulos con solo la colonia
    cols_norm = [re.escape(normalizar(c)) for c in colonias]
    col_pat = re.compile(r"\b(" + "|".join(cols_norm) + r")\b") if cols_norm else None

    return {"patrones": patrones, "colonias": col_pat, "n_colonias": len(colonias)}

def es_del_municipio(texto, matcher):
    """True si el texto (título, o título+desc) parece del municipio. Pre-filtro
    permisivo; el veredicto final lo da core.clasificar_pertenencia en la base."""
    norm = normalizar(texto)
    for rx in matcher["patrones"]:
        if rx.search(norm):
            return True
    if matcher["colonias"] and matcher["colonias"].search(norm):
        return True
    return False
