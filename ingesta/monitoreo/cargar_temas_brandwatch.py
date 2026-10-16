#!/usr/bin/env python3
"""
cargar_temas_brandwatch.py — Trae los TEMAS de Brandwatch y llena la sección
"Principales temas y co-ocurrencias" del panel (core.tema_emergente + asignación).

Brandwatch da los temas como CLÚSTERES agregados (etiqueta + volumen + sentimiento),
no etiqueta mención por mención. Así que este script:
  1. Jala los temas de la query (endpoint data/volume/topics/queries).
  2. Los inserta como filas de core.tema_emergente (una por tema), corrida nueva.
  3. Asigna core.mencion_candidato.tema_emergente_id emparejando la ETIQUETA del tema
     contra el texto de cada mención; si una mención cae en varios temas, gana el de
     MAYOR volumen de Brandwatch.
  4. Recalcula n_menciones y sentimiento_predom de cada tema desde la asignación.

Los conteos mostrados son los de la asignación local (cercanos, no idénticos al
volumen de Brandwatch, que incluye X sin texto y solapamientos).

Idempotente: borra la corrida 'BW-*' previa de la campaña y re-asigna.

Env (ingesta/monitoreo/.env): DATABASE_URL, BRANDWATCH_USER, BRANDWATCH_PASS,
                              BRANDWATCH_PROJECT, BRANDWATCH_QUERY

Uso:
  ./venv/bin/python cargar_temas_brandwatch.py --campana 2 --ambito 1 --desde 2026-01-01
"""
import os, sys, json, argparse, unicodedata, urllib.parse, urllib.request, urllib.error
from datetime import datetime, timezone

try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".env"))
except Exception:
    pass
import psycopg2, psycopg2.extras

API = "https://api.brandwatch.com"
SCHEMA = os.getenv("DB_SCHEMA", "core")

def log(*a): print(*a, flush=True)

def norm(s):
    if not s: return ""
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    return " ".join(s.split())

def bw_token():
    u, p = os.environ["BRANDWATCH_USER"], os.environ["BRANDWATCH_PASS"]
    q = urllib.parse.urlencode({"username": u, "grant_type": "api-password",
                                "client_id": "brandwatch-api-client"})
    body = urllib.parse.urlencode({"password": p}).encode()
    req = urllib.request.Request(f"{API}/oauth/token?{q}", data=body, method="POST")
    return json.load(urllib.request.urlopen(req, timeout=60))["access_token"]

def bw_topics(tok, proyecto, query, desde, hasta):
    qs = urllib.parse.urlencode({"queryId": query, "startDate": desde, "endDate": hasta})
    url = f"{API}/projects/{proyecto}/data/volume/topics/queries?{qs}"
    req = urllib.request.Request(url, headers={"Authorization": f"bearer {tok}"})
    return json.load(urllib.request.urlopen(req, timeout=180)).get("topics", [])

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--campana", type=int, required=True)
    ap.add_argument("--ambito", type=int, default=None)
    ap.add_argument("--desde", default="2026-01-01")
    ap.add_argument("--hasta", default=None)
    ap.add_argument("--proyecto", default=os.getenv("BRANDWATCH_PROJECT"))
    ap.add_argument("--query", default=os.getenv("BRANDWATCH_QUERY"))
    ap.add_argument("--min-label", type=int, default=4,
                    help="longitud mínima de etiqueta para emparejar (evita términos muy cortos)")
    a = ap.parse_args()
    if not a.proyecto or not a.query:
        sys.exit("Falta --proyecto/--query (o BRANDWATCH_PROJECT / BRANDWATCH_QUERY).")
    hasta = a.hasta or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    dburl = os.getenv("DATABASE_URL")
    if not dburl: sys.exit("Falta DATABASE_URL en el entorno (.env).")

    # 1) temas de Brandwatch
    tok = bw_token(); log("auth Brandwatch OK")
    topics = bw_topics(tok, a.proyecto, a.query, a.desde, hasta)
    log(f"temas Brandwatch: {len(topics)}")
    # orden por volumen desc; preparo etiqueta normalizada para emparejar
    tops = []
    for t in topics:
        label = (t.get("label") or "").strip()
        nl = norm(label)
        if len(nl) < a.min_label:
            continue
        s = t.get("sentiment", {}) or {}
        tops.append({"label": label, "nl": nl, "vol": t.get("volume", 0),
                     "sent": s, "score": t.get("sentimentScore")})
    tops.sort(key=lambda x: -x["vol"])  # mayor volumen primero (gana en empates)

    conn = psycopg2.connect(dburl); conn.autocommit = False
    cur = conn.cursor()
    corrida = "BW-" + datetime.now(timezone.utc).strftime("%Y%m%d-%H%M")

    # 2) idempotencia: quita la corrida BW previa de esta campaña
    cur.execute(f"UPDATE {SCHEMA}.mencion_candidato SET tema_emergente_id=NULL "
                f"WHERE campana_id=%s AND tema_emergente_id IN "
                f"(SELECT id FROM {SCHEMA}.tema_emergente WHERE campana_id=%s AND corrida_id LIKE 'BW-%%')",
                (a.campana, a.campana))
    cur.execute(f"DELETE FROM {SCHEMA}.tema_emergente WHERE campana_id=%s AND corrida_id LIKE 'BW-%%'",
                (a.campana,))

    # 3) inserta tema_emergente (una fila por tema), guarda id por cluster
    ids = []
    for i, t in enumerate(tops):
        pre = t["sent"]
        predom = max(pre, key=pre.get) if pre else None
        predom = {"positive": "positivo", "negative": "negativo", "neutral": "neutral"}.get(predom)
        terminos = [t["label"]] + [w for w in t["label"].split() if len(w) > 2]
        props = json.dumps({"fuente": "brandwatch", "volumen_bw": t["vol"],
                            "sentimiento_bw": t["sent"], "sentiment_score": t["score"]}, ensure_ascii=False)
        cur.execute(
            f"INSERT INTO {SCHEMA}.tema_emergente "
            "(campana_id,ambito_id,cluster_id,nombre_auto,terminos,n_menciones,sentimiento_predom,"
            "estado,corrida_id,props,creado_en,actualizado_en) "
            "VALUES (%s,%s,%s,%s,%s,0,%s,'sugerido',%s,%s::jsonb,now(),now()) RETURNING id",
            (a.campana, a.ambito, i, t["label"], terminos, predom, corrida, props))
        ids.append(cur.fetchone()[0])

    # 4) carga menciones con texto y asigna al tema de mayor volumen cuya etiqueta aparezca
    cur.execute(f"SELECT id, lower(texto) FROM {SCHEMA}.mencion_candidato "
                f"WHERE campana_id=%s AND texto IS NOT NULL AND texto<>''", (a.campana,))
    filas = cur.fetchall()
    # pre-normaliza textos
    asign = {}  # tema_idx -> [mencion_id,...]
    for mid, texto in filas:
        tn = norm(texto)
        for i, t in enumerate(tops):      # tops ya está ordenado por volumen desc
            if t["nl"] in tn:
                asign.setdefault(i, []).append(mid)
                break
    total_asignadas = sum(len(v) for v in asign.values())

    for i, mids in asign.items():
        cur.execute(f"UPDATE {SCHEMA}.mencion_candidato SET tema_emergente_id=%s WHERE id = ANY(%s)",
                    (ids[i], mids))

    # 5) recalcula n_menciones y sentimiento_predom desde la asignación
    cur.execute(
        f"UPDATE {SCHEMA}.tema_emergente te SET n_menciones=sub.n, sentimiento_predom=sub.sent, actualizado_en=now() "
        f"FROM (SELECT tema_emergente_id, count(*) n, "
        f"      mode() WITHIN GROUP (ORDER BY sentimiento_label) sent "
        f"      FROM {SCHEMA}.mencion_candidato WHERE campana_id=%s AND tema_emergente_id IS NOT NULL "
        f"      GROUP BY 1) sub "
        f"WHERE te.id=sub.tema_emergente_id", (a.campana,))

    conn.commit()

    # resumen
    cur.execute(f"SELECT nombre_auto, n_menciones, sentimiento_predom FROM {SCHEMA}.tema_emergente "
                f"WHERE campana_id=%s AND corrida_id=%s AND n_menciones>0 "
                f"ORDER BY n_menciones DESC LIMIT 15", (a.campana, corrida))
    log(f"\n──── corrida {corrida} ────")
    log(f"temas insertados: {len(ids)}  ·  menciones asignadas: {total_asignadas} / {len(filas)}")
    for nom, n, s in cur.fetchall():
        log(f"   {n:>5}  [{s or '-'}]  {nom}")
    cur.close(); conn.close()

if __name__ == "__main__":
    main()
