# Inventario completo de archivos de ingesta — GAM Centro de Inteligencia

## Adaptadores por fuente

| Fuente | Archivo | Estado | Origen | Fuentes en `core.fuentes` |
|---|---|---|---|---|
| **Google News** | `ingesta_gnews.py` | Activo | Sesión previa (en tu entorno) | 1 (Google News) — multi-pilar |
| **Google News (auxiliar)** | `gnews_fuente.py` | Nuevo | Esta sesión | Identifica el medio + limpia título |
| **RSS directo** | `ingesta_rss.py` | Nuevo | Esta sesión | 8 (El Universal, La Jornada Capital, El Financiero, SDP, La Razón, Reforma, Excélsior, Imagen) |
| **Sitemap de noticias** | `ingesta_sitemap.py` | Nuevo | Esta sesión | 5 (N+, ADN 40, Milenio, Animal Político, Azteca) |
| **SociaVault (Twitter/X, Reddit)** | `ingesta_sociavault.py` | Activo (Twitter) / Reddit inactivo | Sesión previa (en tu entorno) | 2 (Twitter activo, Reddit inactivo) |
| **Bluesky** | `ingesta_bluesky.py` | **Descartado** (sin señal GAM) | Sesión previa | 1 (Bluesky, sin uso) |
| **SESNSP** | (carga oficial, sin adaptador de fetch) | Registrado | — | 1 (SESNSP) |

## Módulo compartido

| Archivo | Usado por | Qué hace |
|---|---|---|
| `municipio_filtro.py` | `ingesta_rss.py`, `ingesta_sitemap.py` | Pre-filtro de pertenencia guiado por la base (alias del municipio). Escalable. |

## Orquestador (nuevo)

| Archivo | Qué hace |
|---|---|
| `correr_ingesta.sh` | Corre en secuencia las fuentes GRATIS (Google News + RSS + Sitemap), con log unificado; continúa si una falla. SociaVault va aparte por ser de pago. |

## Scripts de prueba / descubrimiento

| Archivo | Estado |
|---|---|
| `prueba_vps_bloqueos.py` | Ya corrido en tu VPS |
| `descubrir_feeds_vps.py` | Ya corrido en tu VPS |
| `prueba_gnews.py`, `prueba_bluesky.py`, `prueba_reddit.py`, `prueba_nominatim.py` | Sesiones previas (en tu entorno) |

## Documentación

| Archivo | Contenido |
|---|---|
| `README_FASE1.md` | Las 3 vías (RSS/sitemap/Google News), escalabilidad, geo calle→colonia |
| `INTEGRACION_PASO_A_PASO.md` | Despliegue al VPS paso a paso |
| `INVENTARIO_INGESTA.md` | Este archivo |
| (previos) `ARQUITECTURA_MULTIPILAR.md`, `GOOGLE_NEWS.md`, `PIPELINE.md`, `GEO_A_CALLE.md`, `SOCIAVAULT.md` | En tu entorno, de sesiones previas |

---

## Resumen: qué corre y con qué frecuencia sugerida

- **Gratis, cada 3 h** (orquestador): Google News + RSS (8 medios) + Sitemap (5 medios).
- **De pago, aparte** (control de créditos): SociaVault/Twitter, 1–2 veces al día con `--max-creditos`.
- **Oficial, manual/periódico**: SESNSP.
- **Sin uso**: Bluesky (descartado por falta de señal hiperlocal de GAM).

Total de fuentes activas en `core.fuentes`: **17** (1 Google News + 8 RSS + 5 sitemap + 1 Twitter + SESNSP + Bluesky inactiva de facto).
