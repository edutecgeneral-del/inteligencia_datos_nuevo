# CLAUDE.md — Sistema de Monitoreo Estratégico GAM

> Puerta de entrada para cualquier sesión nueva. **Léelo antes de tocar nada.**
> Proyecto: "Inteligencia de Datos Aplicada a Municipios" — tableros de inteligencia de datos
> para el alcalde de la Alcaldía Gustavo A. Madero (usuario: alcalde y equipo de confianza).

## El articulador (fuente de verdad)
Las **metodologías articulan el proyecto**. Antes de tocar un módulo, lee su metodología.
- `Metodologias/0_Metodologia_General_Maestra.md` — la maestra (gramática común, llave colonia, capas transversales, matriz de cruces, gobernanza). **Empieza aquí.**
- `Metodologias/Capitulos/01..06.md` — un capítulo por pilar: Seguridad, Servicios Urbanos, Protección Civil, Comunicación/Percepción, Electoral, Eje financiero.
- `Metodologias/BACKLOG-Revision-12jun.md` — comentarios del cliente (incorporados / por incorporar).
- `GUIA-IMPLEMENTACION-CLAUDE.md` — el "cómo" de trabajo (vibecode).
- `Metodologias/Metodologia_Consolidada_GAM.docx` — documento consolidado para el cliente.

## Decisiones clave (no re-litigar)
- **Unidad territorial canónica = la COLONIA.** Cuadrante / sección electoral / sector / AGEB se homologan a colonia (crosswalk). Comunicación/Percepción es a-territorial.
- **Metamodelo (gramática común):** toda variable es **Resultado / Proceso-Capacidad / Percepción**; rinde a **Semáforo R/A/V**; **peso = Impacto × Sensibilidad política**; agregación = **índice compuesto** o **tabla de umbrales**; principio **"dato vivo > modelo estático"**.
- **Capas transversales (no pilares):** Percepción digital (semilla: Directorio de Medios), Clima, Eje financiero.
- **Gobernanza 12-jun (cliente):** el panel **no sugiere decisiones**; **etiquetar todo contenido generado por IA**; lo metodológico va **backstage** (la UI usa lenguaje del tomador de decisiones; fuera de la interfaz: `V_fuente`, "Score Lantia", pesos A-B-C, nº de subcategorías, "Directorio curado").

## Estado actual (2026-06-15)
**Hecho:**
- Metodología: maestra + 6 capítulos + backlog + diagrama + documento consolidado (`.docx`).
- Producto: **shell único** (`gam-shell.js`) con navegación por pilares y vistas agrupadas por pilar (acordeón); **identidad oficial** (`gam-identidad.css`) en todos los paneles; **home** (`index.html`) con **cockpit de 6 pilares** + **capa "Metodología"** (botón en la barra superior que muestra/oculta badges explicando qué concepto metodológico implementa cada elemento).

**Pendiente (orden por etapas, decidido con el usuario):**
- **Ahora — funcionalidad / UI (sin git ni datos):** llevar la capa "Metodología" a cada panel; cablear o retirar los placeholders del home (pestañas Top alertas / Agenda / Comparativo, botones Generar informe / Exportar, Mapa territorial, Administración); homologar el diseño de los paneles (Seguridad como plantilla); aplicar los ajustes 12-jun de interfaz.
- **Después — técnico:** `git init`; reconciliar `gam-datos.js` con los pilares (hoy tiene movilidad/bienestar/gobierno y faltan protección civil, comunicación, electoral); crear `gam-colonias.geojson` + crosswalk; contrato de datos único.
- **Metodología:** ficha formal del Eje financiero (cap. 06 es hipótesis); PDF del doc consolidado (falta LibreOffice).

## Reglas de trabajo
- **No hay git.** Respaldo manual antes de tocar archivos críticos. Respaldo vigente: `_respaldo-2026-06-15/` (es red de seguridad, **no** fuente: trabajar solo con los archivos vivos).
- **No tocar sin aprobación:** `gam-datos.js`, `*.geojson`, `gam-identidad.css`, `gam-shell.js` (afectan a todos los paneles a la vez).
- **No alterar datos reales** de fuentes oficiales (INE, IECM, C5, ENSU, SESNSP).
- **Navegación con rutas absolutas desde la raíz** (`/Seguridad/...`); los paneles viven en subcarpetas con espacios/acentos.
- **Requiere servidor** (no abrir con doble clic / `file://`): `python3 -m http.server 8123` → `http://localhost:8123/`.
- Cambios pequeños, reversibles y verificables; un módulo por cambio; no mezclar refactor y feature; reportar archivos modificados.

## Mapa de archivos
- `index.html` — Panel General (home / briefing del alcalde).
- `gam-shell.js` — barra lateral única (todos los paneles la incluyen vía `<nav id="gamNav">`).
- `gam-identidad.css` — identidad oficial (guinda #9D1C2E + Fuerza azul/dorado).
- `gam-datos.js`, `gam-contorno/-cuadrantes/-sectores.geojson` — datos y cartografía (compartidos).
- `Seguridad/`, `Servicios Urbanos/`, `Proteccion civil/`, `Comunicación social/` — paneles por pilar.
- `Metodologias/` — el articulador (maestra + `Capitulos/`).
- `_respaldo-2026-06-15/` — respaldo manual.

> Nota: existe memoria persistente del proyecto (se autocarga) con las decisiones y el progreso; este `CLAUDE.md` es su contraparte en el repo.
