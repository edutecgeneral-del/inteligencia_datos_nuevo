# -*- coding: utf-8 -*-
"""
gnews_fuente.py — Auxiliar para el adaptador de Google News.

Dos funciones para (1) identificar el medio real de cada nota de Google News, y
(2) limpiar el título del sufijo "- Medio". El título limpio se parece mucho más
al del RSS directo del mismo medio, lo que MEJORA la deduplicación cruzada
(core.buscar_evento_similar usa similitud de título).

Integración en tu ingesta_gnews.py — al procesar cada <item>:

    from gnews_fuente import extraer_medio, limpiar_titulo

    medio = extraer_medio(source_text, titulo_original)   # source_text = texto del tag <source>
    titulo = limpiar_titulo(titulo_original, medio)
    # guarda el medio en props para identificar la fuente de cada nota:
    props = {"medio": medio}                               # p_props en ingerir_mencion
    # usa 'titulo' (limpio) como p_titulo y en el p_texto

El tag <source> del RSS de Google News viene así:
    <source url="https://www.eluniversal.com.mx">El Universal</source>
y el <title> suele terminar en "  - El Universal".
"""
import re

def extraer_medio(source_text=None, titulo=None):
    """Devuelve el nombre del medio. Prioriza el tag <source>; si no, lo infiere
    del sufijo '- Medio' del título. Devuelve None si no se puede determinar."""
    if source_text:
        m = source_text.strip()
        if m:
            return m
    # Fallback: último segmento tras " - "
    if titulo and " - " in titulo:
        cand = titulo.rsplit(" - ", 1)[-1].strip()
        # Heurística: un medio no suele exceder ~40 car ni terminar en signos
        if 0 < len(cand) <= 40:
            return cand
    return None

def limpiar_titulo(titulo, medio=None):
    """Quita el sufijo '- Medio' del título de Google News. Si se conoce el medio,
    lo quita exacto; si no, quita el último ' - segmento' cuando parece un medio."""
    if not titulo:
        return titulo
    t = titulo.strip()
    if medio:
        # Quita '  - Medio' al final (con o sin espacios), sin importar mayúsculas
        patron = re.compile(r"\s*[-–—]\s*" + re.escape(medio) + r"\s*$", re.IGNORECASE)
        t2 = patron.sub("", t).strip()
        if t2:
            return t2
    # Fallback: si termina en ' - algo corto', lo quita
    if " - " in t:
        base, cola = t.rsplit(" - ", 1)
        if 0 < len(cola.strip()) <= 40 and base.strip():
            return base.strip()
    return t
