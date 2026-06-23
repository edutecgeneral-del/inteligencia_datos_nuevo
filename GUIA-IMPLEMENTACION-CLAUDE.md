# Guía de implementación para Claude: ordenar el Sistema de Monitoreo GAM para buen vibecode

> Adaptación de la guía de *Aristóteles Digital* al proyecto **Inteligencia de Datos Aplicada a Municipios (Sistema de Monitoreo Estratégico GAM)**.
> Diferencia central de esta versión: **las Metodologías son el articulador.** No son documentación de apoyo; son el eje del que cuelga todo lo demás.

---

## Principio central

No empieces modificando código. Primero convierte el proyecto en un espacio legible para IA **y ancla cada fase en la metodología del módulo que tocas.**

El orden correcto es:

```
                          METODOLOGÍAS  (articulador)
                                 │  define: dominio · variables · fuentes ·
                                 │          visualizaciones · cruces · casos de uso · perfiles
                                 ▼
Auditoría → Kit de contexto → Specs → Smoke tests → Extracciones mecánicas → Refactor incremental → Nuevos módulos
   │             │              │          │                 │                       │                    │
   └─────────────┴──────────────┴──────────┴─────────────────┴───────────────────────┴────────────────────┘
            cada fase referencia y se valida contra la metodología del módulo correspondiente
```

El error común es saltar de "quiero mejorar el tablero" a "edita el HTML". En este proyecto hay un segundo error igual de grave: **tocar un módulo sin leer su metodología.** La metodología dice qué variables, qué fuentes oficiales, qué cruces y qué perfiles de acceso debe respetar ese tablero. Sin ella, cualquier cambio es a ciegas.

---

## Qué es este proyecto (contexto mínimo)

- **Producto:** sistema de tableros estratégicos para la alcaldía Gustavo A. Madero (GAM), pensado para el alcalde y su equipo cercano.
- **Stack real:** HTML estático servido como archivo (sin build, sin package manager visible). `Leaflet` desde CDN (unpkg), Google Fonts, JS vanilla. Datos en `gam-datos.js`; cartografía en `gam-*.geojson` (contorno, cuadrantes, sectores); identidad visual en `gam-identidad.css` (variables `--gam-*`); lógica de seguridad en `gam-seguridad-v5.js`.
- **Módulos (un tablero o carpeta por área):** Panel general, Seguridad, Servicios Urbanos, Protección Civil, Comunicación Social, y **Electoral** (propuesto, aún no implementado).
- **Metodologías (`Metodologias/`):** una propuesta metodológica por área (PDF). Es la **fuente de verdad del dominio**. Incluye además `_Comentarios Tablero _ Revisión 12 junio.pdf` (retroalimentación = lista de cambios solicitados) y `Directorio_Curado_Medios_Nacionales` (insumo de Comunicación Social).
- **Datos:** las metodologías apuntan a fuentes oficiales reales (INE, IECM, C5, ENSU, SIGE). Trátalos como **datos reales**: no inventarlos, no sustituirlos por mocks sin marcarlo.

---

## El articulador: cómo cada metodología mapea a su módulo

Cada propuesta metodológica tiene (casi siempre) la misma anatomía. Esa anatomía **es** el spec del módulo:

| Sección de la metodología | Qué articula en el proyecto | Dónde aterriza en el código/docs |
|---|---|---|
| Justificación / ¿por qué? | Objetivo y "no objetivos" del módulo | `specs/<modulo>.md` → problema/objetivo |
| Variables mínimas | Esquema de datos del tablero | `docs/DATA-CONTRACTS.md`, `gam-datos.js` |
| Fuentes de datos | Origen oficial, periodicidad, datos reales | `docs/BACKEND.md` (orígenes) + reglas de seguridad |
| Diseño del módulo / visualizaciones | Componentes del tablero (mapas, series, tooltips) | el HTML/JS del módulo |
| Integración con otros módulos | Cruces de capas; acoplamientos a cuidar | `docs/MODULOS.md` → dependencias |
| Casos de uso | Criterios de aceptación Given/When/Then | `specs/<modulo>.md` → aceptación |
| Perfiles de acceso | Qué ve cada rol (alcalde vs. áreas) | reglas de seguridad + spec |
| Consideraciones técnicas | Periodicidad de carga, georreferenciación, plataforma | `docs/ARQUITECTURA.md` |

**Regla del articulador:** antes de auditar, documentar, especificar o tocar un módulo, primero localiza su metodología y extrae estas ocho casillas. Si una metodología no tiene módulo, o un módulo no tiene metodología, eso es un hallazgo de la auditoría (no lo resuelvas solo: repórtalo).

---

## Fase 0: reglas de seguridad

Antes de tocar cualquier archivo, Claude debe confirmar:

- cuál es la carpeta correcta del proyecto (hay varias maquetas hermanas);
- si hay control de versiones o respaldo (este proyecto **no** es repositorio git: el respaldo es manual → copia previa obligatoria);
- qué datos son reales (`gam-datos.js`, geojson, y todo lo que provenga de INE/IECM/C5/ENSU);
- qué archivos no debe modificar sin aprobación: `gam-datos.js`, los `*.geojson` y `gam-identidad.css` (afectan a todos los tableros a la vez);
- qué se considera éxito (lo define la metodología + el PDF de comentarios del 12 de junio);
- cómo revertir si algo falla.

Regla fuerte:

```
Si un dato proviene de una fuente oficial (INE, IECM, C5, ENSU), no lo inventes,
no lo alteres y no lo sustituyas por datos de prueba sin dejarlo marcado y reversible.
```

---

## Fase 1: auditoría profunda

Claude inspecciona sin modificar. **Y la auditoría se hace metodología por metodología.**

### Qué revisar

- **Stack:** confirma que sigue siendo HTML estático + Leaflet + JS vanilla; detecta dependencias CDN y su versión.
- **Estructura:** carpeta por área, archivos compartidos (`gam-datos.js`, geojson, `gam-identidad.css`), entradas (`index.html`, `diagnostico.html`).
- **Cobertura metodología↔módulo:** tabla de doble entrada. ¿Qué módulo implementa qué metodología? ¿Cuáles variables de la metodología ya existen en el tablero y cuáles faltan?
- **Dominio:** usuarios (alcalde, gabinete, áreas), roles/perfiles de acceso definidos en cada metodología.
- **Datos:** qué hay en `gam-datos.js`, qué capas geojson, qué falta respecto a las "variables mínimas" de cada metodología.
- **Riesgos:** duplicación (p. ej. variables `--gam-*` repetidas inline en `index.html` y en `gam-identidad.css`), monolitos por archivo, datos reales embebidos, ausencia de tests, CDNs sin fijar.
- **Patrones buenos:** identidad ya centralizada en `gam-identidad.css`, módulo de seguridad ya separado en `gam-seguridad-v5.js` (sirve de patrón para extraer los demás).

### Entregable esperado

`AUDITORIA.md`, que incluye:

- resumen ejecutivo;
- mapa de archivos;
- **matriz metodología ↔ módulo ↔ variables (qué está cubierto, qué falta);**
- riesgos para vibecode;
- plan por fases;
- preguntas antes de modificar código.

---

## Fase 2: kit de contexto para IA

Documentación base, de bajo riesgo (solo documentos). **Gran parte se redacta extrayendo de las metodologías**, no inventando.

```
docs/
├── README.md            ← qué es el Sistema de Monitoreo GAM, cómo abrirlo, roles, advertencias
├── ARQUITECTURA.md      ← HTML estático + Leaflet + archivos compartidos; flujo de datos
├── DOMINIO.md           ← glosario derivado de las metodologías (sección, cuadrante, ENSU, voto diferenciado…)
├── BACKEND.md           ← orígenes de datos oficiales y periodicidad (de "Fuentes" de cada metodología)
├── DATA-CONTRACTS.md    ← forma de gam-datos.js y geojson (de "Variables mínimas" de cada metodología)
├── METODOLOGIAS.md      ← índice articulador: cada metodología, su módulo, su estado, su PDF
├── MODULOS.md           ← dónde vive cada módulo y qué tocar con cuidado (incluye los cruces entre módulos)
└── ROADMAP.md           ← fases de evolución (incluye el módulo Electoral aún no implementado)

CLAUDE.md
AGENTS.md
.gitignore
```

`docs/METODOLOGIAS.md` es el documento articulador nuevo respecto a la guía original: una fila por metodología con su módulo, estado (implementado / parcial / propuesto), ruta del PDF y las ocho casillas resumidas. Todo lo demás enlaza hacia aquí.

---

## Fase 3: specs antes de programar

En este proyecto **las specs no se inventan: se derivan de la metodología.** Una spec es la traducción de un PDF de metodología a tareas pequeñas y verificables.

```
specs/
├── README.md
├── modulos/
│   ├── seguridad.md
│   ├── servicios-urbanos.md
│   ├── proteccion-civil.md
│   ├── comunicacion-social.md
│   ├── panel-general.md
│   └── electoral.md          ← propuesto en metodología, sin módulo aún
└── tecnico/
    ├── identidad-visual.md   ← gam-identidad.css y variables --gam-*
    ├── data-contracts.md     ← gam-datos.js + geojson
    └── smoke-tests.md
```

Cada spec funcional contiene, y **cada campo cita la sección de la metodología de la que sale**:

- problema → *(Justificación)*
- objetivo → *(Justificación / Conclusión)*
- usuario principal y perfiles → *(Perfiles de acceso)*
- flujo ideal → *(Diseño del módulo)*
- requisitos P0/P1/P2 → *(Variables mínimas + Visualizaciones)*
- no objetivos
- criterios de aceptación Given/When/Then → *(Casos de uso)*
- datos requeridos y fuentes → *(Variables + Fuentes)*
- cruces con otros módulos → *(Integración con otros módulos)*
- riesgos y dependencias
- tareas vibecode-ready

> Regla fuerte: si un requisito no tiene respaldo en la metodología, no es un requisito todavía — es una pregunta para el responsable.

---

## Fase 4: smoke tests antes de mover código

Antes de refactorizar, definir cómo comprobar que nada se rompió. **Los smoke tests verifican que el tablero sigue cumpliendo su metodología.**

Smoke tests mínimos:

- cada tablero (`index.html` y los de cada carpeta) abre sin errores de consola;
- el mapa Leaflet carga y dibuja contorno/cuadrantes/sectores;
- las variables mínimas que promete la metodología aparecen en el tablero;
- la navegación entre módulos funciona;
- los cruces entre capas descritos en la metodología se pueden activar;
- la identidad visual (`gam-identidad.css`, variables `--gam-*`) carga;
- los datos mostrados coinciden con `gam-datos.js` (no quedaron mocks).

Si más adelante se automatiza con Playwright, no introducir esa dependencia antes de tener el contexto y las specs listas.

---

## Fase 5: extracciones mecánicas

Primero cambios que no alteran comportamiento. Orden recomendado, aterrizado a este proyecto:

```
1. Unificar las variables --gam-* duplicadas (inline en index.html → gam-identidad.css)
2. Centralizar configuración (rutas de geojson, CDN, colores de capas) en un config único
3. Extraer datos puros que sigan embebidos en HTML hacia gam-datos.js
4. Extraer helpers de mapa/colorimetría reutilizados entre tableros
5. Extraer módulos de bajo acoplamiento (Comunicación, Servicios Urbanos)
6. Extraer módulos críticos al final (Seguridad — ya parcialmente en gam-seguridad-v5.js)
```

Cada extracción debe: cambiar pocos archivos; tener respaldo; conservar nombres públicos; no renombrar masivamente; no cambiar lógica; **no alterar valores de datos reales**; verificar sintaxis; documentar qué cambió y cómo revertir.

---

## Fase 6: refactor incremental

Cuando haya contexto, specs y smoke tests, refactors pequeños:

- un módulo por cambio;
- no mezclar refactor con feature;
- no cambiar datos y UI al mismo tiempo;
- mantener compatibilidad hacia atrás (los tableros se abren por separado: no romper rutas relativas);
- usar adaptadores o aliases temporales;
- eliminar duplicación solo con smoke tests claros;
- **al cerrar, revalidar contra la metodología del módulo: ¿sigue mostrando lo que promete?**

---

## Fase 7: nuevos módulos / nuevas funciones

Solo después de ordenar lo básico. El caso vivo es el **módulo Electoral**, que ya tiene metodología (`Ficha_Propuesta_Metodologica_Electoral_Data.pdf`) pero no módulo.

Antes de implementar cada función:

1. Leer `CLAUDE.md`.
2. Leer la **metodología del módulo** (el articulador).
3. Leer `docs/MODULOS.md` y la spec correspondiente.
4. Confirmar datos y fuentes requeridos (y si son reales).
5. Confirmar perfiles de acceso.
6. Confirmar los cruces con otros módulos que pide la metodología.
7. Crear tarea pequeña → implementar → verificar (smoke test) → documentar.

---

## Plantilla de instrucción para Claude

```
Actúa como auditor e implementador cuidadoso del Sistema de Monitoreo GAM.
Primero inspecciona el proyecto SIN modificar archivos.

El articulador es la carpeta Metodologias/. Antes de analizar un módulo,
localiza su metodología y extrae: variables, fuentes, visualizaciones,
cruces, casos de uso y perfiles de acceso.

Identifica stack, estructura, módulos, datos (gam-datos.js, geojson),
identidad (gam-identidad.css), riesgos y cobertura metodología↔módulo.
No edites código todavía.

Entrega:
1. Resumen ejecutivo.
2. Mapa de archivos y módulos.
3. Matriz metodología ↔ módulo ↔ variables (cubierto / faltante).
4. Riesgos para vibecode.
5. Plan por fases.
6. Preguntas antes de modificar.

Reglas:
- No alterar datos reales (INE, IECM, C5, ENSU) ni los archivos compartidos
  (gam-datos.js, *.geojson, gam-identidad.css) sin aprobación.
- No instalar paquetes sin aprobación.
- No reescribir de golpe. No mover módulos críticos primero.
- Preferir cambios pequeños, reversibles y verificables.
- Todo requisito debe poder rastrearse a una metodología.
```

---

## Plantilla para `CLAUDE.md`

```markdown
# CLAUDE.md — Sistema de Monitoreo GAM

## El articulador
Las Metodologias/ son la fuente de verdad. Antes de tocar un módulo,
lee su metodología y deriva de ahí variables, fuentes, casos de uso y perfiles.

## Lee primero
- docs/METODOLOGIAS.md   (índice articulador)
- docs/README.md
- docs/ARQUITECTURA.md
- docs/MODULOS.md
- docs/DATA-CONTRACTS.md
- specs/README.md

## Reglas
- No alterar datos reales ni archivos compartidos (gam-datos.js, *.geojson, gam-identidad.css) sin aprobación.
- No reescribir la app. No renombrar masivamente. No mezclar refactor y feature.
- Respaldo antes de tocar archivos críticos (no hay git).
- Mantener rutas relativas: cada tablero se abre por separado.
- Validar sintaxis y smoke tests; revalidar el módulo contra su metodología.
- Reportar archivos modificados.

## Flujo de trabajo
1. Leer la metodología del módulo. 2. Leer contexto. 3. Localizar módulo.
4. Confirmar alcance. 5. Cambio mínimo. 6. Verificar. 7. Documentar.
```

---

## Plantilla de tarea vibecode-ready

```markdown
# Tarea: [nombre]

## Metodología de referencia (articulador)
Metodologias/[archivo].pdf — secciones: [variables / casos de uso / etc.]

## Objetivo
[Qué debe lograrse, citando la justificación de la metodología]

## Contexto
Leer: docs/MODULOS.md · specs/[ruta].md · la metodología arriba

## Alcance
- [cambio 1]
- [cambio 2]

## No hacer
- No alterar datos reales / archivos compartidos
- [límite 2]

## Archivos esperados
- [archivo]

## Criterios de aceptación  (derivados de "Casos de uso" de la metodología)
- Dado [precondición], cuando [acción], entonces [resultado].

## Verificación
- [smoke test] · El tablero sigue mostrando las variables que promete la metodología.

## Reversión
- [cómo volver atrás desde el respaldo]
```

---

## Señales de alto riesgo (detente y pide confirmación)

- un cambio que toca `gam-datos.js`, un `*.geojson` o `gam-identidad.css` (afectan todos los tableros);
- datos reales de fuentes oficiales que se alterarían;
- un módulo sin metodología, o una metodología sin módulo;
- requisitos que contradicen la metodología o el PDF de comentarios del 12 de junio;
- ausencia de respaldo (no hay git);
- modificaciones a perfiles de acceso (qué ve el alcalde vs. las áreas);
- dependencias nuevas (Playwright, D3, etc.);
- cambios visuales no verificables.

---

## Lecciones de Aristóteles Digital, releídas para este proyecto

- Un proyecto puede estar **conceptualmente maduro** (las metodologías están muy bien pensadas) y **técnicamente frágil** (HTML monolíticos, datos embebidos, identidad duplicada).
- El monolito no se reescribe: primero se hace legible. Aquí, "legible" = **cada tablero trazable a su metodología.**
- Documentar módulos acelera más que refactorizar a ciegas; y el documento que más acelera es el índice de metodologías.
- `gam-seguridad-v5.js` ya separado y `gam-identidad.css` ya centralizado sirven como **patrón** para extraer el resto.
- La configuración (CDNs, rutas geojson, colorimetría) debe centralizarse antes de tocar mapas.
- La extracción mecánica precede a los módulos nuevos (Electoral va al final, no al principio).
- Los agentes trabajan mejor con una spec derivada de una metodología que con instrucciones generales.

---

## Checklist final antes de dar por terminado un cambio

- [ ] Leí la metodología del módulo antes de tocarlo.
- [ ] Sé qué carpeta exacta modifiqué.
- [ ] Hice respaldo (no hay git) si toqué archivo crítico o compartido.
- [ ] Cambié solo los archivos necesarios.
- [ ] No alteré datos reales ni archivos compartidos sin aprobación.
- [ ] No introduje dependencias innecesarias.
- [ ] Verifiqué sintaxis y abrí el tablero sin errores de consola.
- [ ] El tablero sigue cumpliendo lo que promete su metodología.
- [ ] Documenté qué cambió y cómo revertir.
- [ ] Propuse el siguiente paso seguro.
```
