#!/usr/bin/env python3
# =====================================================================
# clasificador_temas.py — Extracción automática de temas (BERTopic + Model2Vec)
# =====================================================================
# Fase A del topic modeling: descubre los temas que EMERGEN de la conversación,
# sin partir de categorías predefinidas (a diferencia de la taxonomía fija).
#
# LIGERO: usa Model2Vec (embeddings ~30MB, CPU, sin pytorch). No carga el VPS.
#
# Flujo:
#   1. Trae las menciones (post) del periodo de una campaña
#   2. Genera embeddings ligeros (Model2Vec)
#   3. BERTopic descubre clusters (temas emergentes) + términos representativos
#   4. Guarda los temas en core.tema_emergente (estado 'sugerido')
#   5. Asigna cada mención a su tema (mencion_candidato.tema_emergente_id)
#
# Los temas quedan como SUGERIDOS; el humano los cura después (Fase B).
#
# Instalación (una vez, en el venv del monitoreo):
#   pip install --no-deps bertopic
#   pip install --upgrade numpy pandas scikit-learn tqdm plotly pyyaml hdbscan umap-learn
#   pip install model2vec
#
# Uso:
#   export DATABASE_URL="postgresql://..."
#   ./venv/bin/python clasificador_temas.py --campana 1 [--desde 2026-08-01] [--min-cluster 8]
# =====================================================================

import os, sys, argparse, hashlib
from datetime import datetime, timezone
import psycopg2, psycopg2.extras

DB_URL = os.getenv("DATABASE_URL"); SCHEMA = os.getenv("DB_SCHEMA", "core")
import re
def log(m): print(m, flush=True)

# Limpieza para topic modeling: quita @handles, URLs y RT para que el modelo
# agrupe por TEMA (palabras del contenido), no por quién menciona a quién.
_RE_URL = re.compile(r"https?://\S+|www\.\S+", re.I)
_RE_HANDLE = re.compile(r"@\w+")
_RE_RT = re.compile(r"\bRT\b", re.I)
_RE_HASH = re.compile(r"#(\w+)")
def limpiar_para_temas(t):
    t = t or ""
    t = _RE_URL.sub(" ", t)
    t = _RE_HANDLE.sub(" ", t)      # quita @usuarios
    t = _RE_RT.sub(" ", t)          # quita "RT"
    t = _RE_HASH.sub(r"\1", t)      # #agua -> agua (deja la palabra)
    t = re.sub(r"\s+", " ", t).strip()
    return t
def conectar(): return psycopg2.connect(DB_URL)

# ---------- 1. traer menciones ----------
def traer_menciones(conn, campana_id, desde, hasta):
    with conn.cursor(cursor_factory=psycopg2.extras.RealDictCursor) as cur:
        cur.execute(f"""
            SELECT id, coalesce(titulo,'') || ' ' || coalesce(texto,'') AS texto, sentimiento_label
            FROM {SCHEMA}.mencion_candidato
            WHERE campana_id=%s AND capa='redes' AND tipo_mencion='post'
              AND coalesce(texto,'') <> ''
              AND (%s::date IS NULL OR (fecha_mencion AT TIME ZONE 'America/Mexico_City')::date >= %s)
              AND (%s::date IS NULL OR (fecha_mencion AT TIME ZONE 'America/Mexico_City')::date <= %s)
            ORDER BY id
        """, (campana_id, desde, desde, hasta, hasta))
        return cur.fetchall()

# ---------- 2-3. embeddings ligeros + BERTopic ----------
def descubrir_temas(textos, min_cluster):
    from model2vec import StaticModel
    from bertopic import BERTopic
    from bertopic.vectorizers import ClassTfidfTransformer
    from sklearn.feature_extraction.text import CountVectorizer
    import hdbscan

    # Model2Vec: embeddings ligeros en CPU (modelo multilingüe pequeño)
    log("   cargando Model2Vec (ligero)…")
    embed_model = StaticModel.from_pretrained("minishlab/potion-multilingual-128M")
    embeddings = embed_model.encode(textos, show_progress_bar=False)

    # Vectorizer en español: quita stopwords comunes y palabras muy frecuentes/raras
    stop_es = ["que","de","la","el","en","y","a","los","las","un","una","por","con","para",
               "es","se","su","al","lo","como","más","o","este","esta","ya","muy","sin","sobre",
               "también","me","ha","han","le","les","del","pero","si","no","sí","yo","tú","él"]
    vectorizer = CountVectorizer(stop_words=stop_es, min_df=2, ngram_range=(1,2))

    # HDBSCAN con tamaño mínimo de cluster configurable
    hdb = hdbscan.HDBSCAN(min_cluster_size=min_cluster, metric="euclidean",
                          cluster_selection_method="eom", prediction_data=True)

    topic_model = BERTopic(
        embedding_model=embed_model,       # reusa Model2Vec
        hdbscan_model=hdb,
        vectorizer_model=vectorizer,
        ctfidf_model=ClassTfidfTransformer(reduce_frequent_words=True),
        calculate_probabilities=False, verbose=False,
    )
    topics, _ = topic_model.fit_transform(textos, embeddings)
    return topic_model, topics

# ---------- 4-5. guardar temas + asignación ----------
def guardar(conn, campana_id, ambito_id, corrida_id, topic_model, topics, filas):
    info = topic_model.get_topic_info()   # DataFrame: Topic, Count, Name, ...
    # mapa cluster_id -> tema_emergente.id
    mapa = {}
    with conn.cursor() as cur:
        for _, row in info.iterrows():
            cid = int(row["Topic"])
            if cid == -1:
                continue  # -1 = outliers (sin tema claro)
            terminos = [w for w, _ in topic_model.get_topic(cid)][:10]
            nombre_auto = ", ".join(terminos[:4])
            cur.execute(f"""
                INSERT INTO {SCHEMA}.tema_emergente
                  (campana_id, ambito_id, cluster_id, nombre_auto, terminos, n_menciones, estado, corrida_id)
                VALUES (%s,%s,%s,%s,%s,%s,'sugerido',%s)
                ON CONFLICT (campana_id, corrida_id, cluster_id) DO UPDATE
                  SET nombre_auto=EXCLUDED.nombre_auto, terminos=EXCLUDED.terminos, n_menciones=EXCLUDED.n_menciones
                RETURNING id
            """, (campana_id, ambito_id, cid, nombre_auto, terminos, int(row["Count"]), corrida_id))
            mapa[cid] = cur.fetchone()[0]
        conn.commit()

        # asignar cada mención a su tema emergente
        n_asig = 0
        for fila, t in zip(filas, topics):
            temaid = mapa.get(int(t))
            if temaid:
                cur.execute(f"UPDATE {SCHEMA}.mencion_candidato SET tema_emergente_id=%s WHERE id=%s",
                            (temaid, fila["id"]))
                n_asig += 1
        conn.commit()
    return len(mapa), n_asig

def main():
    ap = argparse.ArgumentParser(description="Extracción automática de temas (BERTopic + Model2Vec)")
    ap.add_argument("--campana", type=int, required=True)
    ap.add_argument("--ambito", type=int, default=None)
    ap.add_argument("--desde", type=str, default=None)
    ap.add_argument("--hasta", type=str, default=None)
    ap.add_argument("--min-cluster", type=int, default=10, help="tamaño mínimo de cluster (temas más grandes = número mayor)")
    args = ap.parse_args()
    if not DB_URL: sys.exit("Define DATABASE_URL")

    conn = conectar()
    filas = traer_menciones(conn, args.campana, args.desde, args.hasta)
    log(f"── Topic modeling · campaña {args.campana} · {len(filas)} menciones ──")
    if len(filas) < args.min_cluster * 2:
        log(f"   Muy pocas menciones ({len(filas)}) para descubrir temas. Aborta."); return

    # Limpiar y filtrar: solo menciones con contenido real (>=3 palabras tras limpiar).
    # Las que quedan vacias (eran puro @handle/URL) se excluyen (formarian un "tema vacio").
    filas_utiles = []
    textos = []
    for f in filas:
        t = limpiar_para_temas(f["texto"])
        if len(t.split()) >= 3:
            filas_utiles.append(f)
            textos.append(t)
    log(f"   con contenido para modelar: {len(textos)} de {len(filas)}")
    filas = filas_utiles
    corrida_id = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M")

    log("   descubriendo temas con BERTopic…")
    topic_model, topics = descubrir_temas(textos, args.min_cluster)

    n_temas, n_asig = guardar(conn, args.campana, args.ambito, corrida_id, topic_model, topics, filas)
    n_outliers = sum(1 for t in topics if int(t) == -1)
    log(f"── Temas descubiertos: {n_temas} · menciones asignadas: {n_asig} · sin tema (outliers): {n_outliers} ──")
    log(f"   corrida: {corrida_id}")
    log("   Los temas quedan como 'sugerido'. Cúralos en la pantalla de etiquetado (Fase B).")
    conn.close()

if __name__ == "__main__":
    main()
