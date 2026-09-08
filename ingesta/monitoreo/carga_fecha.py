#!/usr/bin/env python3
# carga_fecha.py — Carga DIRIGIDA a un rango de fechas usando operadores since:/until:
# de la búsqueda de X. Útil para recuperar días viejos que la paginación normal no alcanza.
# Uso: ./venv/bin/python carga_fecha.py 2026-08-30 2026-09-02
import sys, json, time
import clasificador, socialvault

def carga_dirigida(campana_id, since, until):
    """Busca en X con since:/until: para enfocar la búsqueda en un rango de fechas."""
    conn = clasificador.conectar()
    cur = conn.cursor()
    # endpoint de twitter
    cur.execute(f"""SELECT props->>'endpoint' FROM {socialvault.SCHEMA}.fuentes
                    WHERE clave='twitter' AND props->>'proveedor'='sociavault'""")
    row = cur.fetchone()
    if not row or not row[0]:
        print("Sin endpoint de twitter"); return
    endpoint = row[0]

    # nombres de búsqueda del criterio
    cur.execute(f"""SELECT cr.nombres FROM {socialvault.SCHEMA}.candidato_criterio cr
                    JOIN {socialvault.SCHEMA}.candidato c ON c.id=cr.candidato_id
                    WHERE c.campana_id=%s AND c.activo AND cr.activo LIMIT 1""", (campana_id,))
    nombres = cur.fetchone()[0][:5]
    nombres = [n.lstrip("@") for n in nombres]

    encolados = 0; creditos = 0; vistos = set()
    for nombre in nombres:
        # query con operadores de fecha de Twitter
        q = f'{nombre} since:{since} until:{until}'
        cursor = None; pagina = 0
        while pagina < 100:
            params = {"query": q, "type": "Latest"}
            if cursor: params["cursor"] = cursor
            resp = socialvault.http_sociavault(endpoint, params)
            pagina += 1
            if resp is None: creditos += 1; break
            creditos += resp.get("credits_used", 1)
            posts = socialvault.parse_twitter(resp)
            if not posts: break
            nuevos = 0
            for post in posts:
                if post["id_externo"] in vistos: continue
                vistos.add(post["id_externo"])
                if not post["texto"]: continue
                cur.execute(f"SELECT {socialvault.SCHEMA}.mencion_ingerir(%s,%s::jsonb)",
                            (campana_id, json.dumps(post)))
                r = cur.fetchone()[0]
                if r and r.get("insertado"): encolados += 1; nuevos += 1
            conn.commit()
            cursor = socialvault._extraer_cursor("twitter", resp)
            if not cursor or nuevos == 0: break
            time.sleep(1.0)
        print(f"   '{nombre}' since:{since} until:{until}: {pagina} pág")
    print(f"Total encolados: {encolados} · créditos: {creditos}")
    cur.close(); conn.close()

if __name__ == "__main__":
    since = sys.argv[1] if len(sys.argv) > 1 else "2026-08-30"
    until = sys.argv[2] if len(sys.argv) > 2 else "2026-09-02"
    carga_dirigida(1, since, until)
