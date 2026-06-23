# AGENTS.md

Reglas generales para cualquier agente de IA que trabaje en este proyecto.

**Lee primero:**
1. `CLAUDE.md` — la puerta de entrada (qué es el proyecto, estado, reglas, mapa de archivos).
2. `Metodologias/0_Metodologia_General_Maestra.md` — el articulador (la metodología que ordena todo).

**Reglas mínimas:**
- Las **metodologías articulan todo**: cualquier cambio se rastrea a la maestra o a un capítulo (`Metodologias/Capitulos/`).
- **No hay git** → respaldo manual antes de tocar archivos críticos.
- **No tocar sin aprobación:** `gam-datos.js`, `*.geojson`, `gam-identidad.css`, `gam-shell.js` (afectan a todos los paneles).
- **No alterar datos reales** de fuentes oficiales (INE, IECM, C5, ENSU, SESNSP).
- **Gobernanza 12-jun:** el panel no sugiere decisiones; el contenido de IA se etiqueta; lo metodológico va *backstage*.
- Rutas absolutas desde la raíz en la navegación; el sitio requiere servidor (no `file://`).
- Cambios pequeños, reversibles y verificables; un módulo por cambio.
