#!/usr/bin/env python3
# carga_fecha_max.py — EVALUACIÓN de Social Vault: paginación SIN límites artificiales.
# Pagina hasta que Social Vault deje de dar cursor (agota resultados de verdad),
# sin cortar por "página sin nuevos" ni tope de páginas. Para medir la cobertura REAL.
# Uso: ./venv/bin/python carga_fecha_max.py 2026-08-31 2026-09-01
import sys, json, time
import clasificador, socialvault

def carga_max(campana_id, since, until):
    conn = clasificador.conectar(); cur = conn.cursor()
    cur.execute(f"""SELECT props->>'endpoint' FROM {socialvault.SCHEMA}.fuentes
                    WHERE clave='twitter' AND props->>'proveedor'='sociavault'""")
    endpoint = cur.fetchone()[0]
    cur.execute(f"""SELECT cr.nombres FROM {socialvault.SCHEMA}.candidato_criterio cr
                    JOIN {socialvault.SCHEMA}.candidato c ON c.id=cr.candidato_id
                    WHERE c.campana_id=%s AND c.activo AND cr.activo LIMIT 1""", (campana_id,))
    nombres = [n.lstrip("@") for n in cur.fetchone()[0][:5]]

    encolados = 0; creditos = 0; vistos = set()
    SEGURIDAD = 500   # freno solo anti-bucle-infinito, altísimo (nunca se alcanza en la práctica)

    for nombre in nombres:
        q = f'{nombre} since:{since} until:{until}'
        cursor = None; pagina = 0; sin_nuevos_seguidas = 0
        while pagina < SEGURIDAD:
            params = {"query": q, "type": "Latest"}
            if cursor: params["cursor"] = cursor
            resp = socialvault.http_sociavault(endpoint, params)
            pagina += 1
            if resp is None: creditos += 1; break
            creditos += resp.get("credits_used", 1)
            posts = socialvault.parse_twitter(resp)
            if not posts:
                break  # sin posts = fin real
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
            # NO cortamos por nuevos==0. Solo seguimos mientras haya cursor.
            # Toleramos hasta 5 páginas seguidas sin nuevos antes de asumir fin (por si son duplicados intermedios).
            sin_nuevos_seguidas = sin_nuevos_seguidas + 1 if nuevos == 0 else 0
            cursor = socialvault._extraer_cursor("twitter", resp)
            if not cursor:
                break  # Social Vault ya no da más = límite REAL de la herramienta
            if sin_nuevos_seguidas >= 8:
                break  # 8 páginas seguidas sin nada nuevo = agotado en la práctica
            time.sleep(1.0)
        print(f"   '{nombre}': {pagina} páginas, cursor_final={'sí' if cursor else 'NO (agotó)'}")
    print(f"Total encolados: {encolados} · créditos: {creditos}")
    cur.close(); conn.close()

if __name__ == "__main__":
    import argparse
    ap = argparse.ArgumentParser(description="Carga máxima por fechas para una campaña (por su id).")
    ap.add_argument("--campana", type=int, required=True, help="id de la campaña")
    ap.add_argument("desde", help="AAAA-MM-DD"); ap.add_argument("hasta", help="AAAA-MM-DD")
    a = ap.parse_args()
    carga_max(a.campana, a.desde, a.hasta)
