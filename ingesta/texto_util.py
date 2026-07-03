# -*- coding: utf-8 -*-
"""
texto_util.py — Utilidades de limpieza de texto compartidas por los adaptadores.

Un solo lugar para normalizar lo que se extrae de feeds/sitemaps/XML, para no
repetir la misma lógica en cada adaptador (rss, gnews, sitemap).
"""
import re

_CDATA_RE = re.compile(r"<!\[CDATA\[(.*?)\]\]>", re.S)

def limpiar_cdata(s):
    """Quita el envoltorio <![CDATA[ ... ]]> que algunos feeds (Excélsior, Imagen)
    entregan literal en vez de que el parser XML lo resuelva. Deja el texto interior.
    Seguro sobre texto normal (si no hay CDATA, devuelve el mismo texto)."""
    if not s:
        return ""
    if "CDATA" in s:
        s = _CDATA_RE.sub(r"\1", s)
        s = s.replace("<![CDATA[", "").replace("]]>", "")
    return s.strip()
