# Metodología General (Maestra) — Sistema de Monitoreo Estratégico GAM

> **Este documento es el articulador del proyecto.** Está por encima de las metodologías por área.
> Las metodologías de Seguridad, Servicios Urbanos, Protección Civil, Comunicación/Percepción y Electoral
> dejan de ser documentos paralelos y pasan a ser **capítulos que instancian una misma gramática común**.
>
> Hallazgo que ordena todo: las metodologías **ya convergen en un mismo metamodelo** (lo llaman "sistema
> base" y dicen calcarse de él). La maestra solo lo hace explícito y lo vuelve propiedad de todos los
> módulos, no solo de Seguridad.

---

## 0. Por qué una maestra (el problema que resuelve)

Cada metodología afirma que su valor está en el cruce con las otras, pero nadie era dueño ni del cruce ni
de lo común. Peor: la metodología de Seguridad (autor: **Eduardo Guerrero Gutiérrez / Lantia Intelligence**
— "Guerrero" es el autor, no un lugar) funciona como *"sistema base"* y las demás se declaran calcadas de
ella, pero esa herencia nunca se formalizó. La maestra extrae ese "sistema base" implícito y lo convierte
en una **gramática común** que todos los pilares —incluida Seguridad— instancian como iguales.

---

## 1. La gramática común (el metamodelo) — núcleo del articulador

Toda variable, de todo módulo, se describe con los mismos primitivos:

### 1.1 Tipo de variable
- **Resultado** — lo que ocurre (incidencia delictiva, puntos de inundación, reportes recibidos, voto).
- **Proceso / Capacidad** — el esfuerzo institucional (detenciones, cámaras operativas, tiempo de ciclo de cuadrilla, simulacros, altavoces C5, "Detector que Salva").
- **Percepción** — cómo se vive/narra (encuestas ENSU/ENVIPE, conversación digital, tono mediático).

> Regla: ningún módulo se queda en una sola capa. El valor aparece al contrastar Resultado × Proceso ×
> Percepción (la "brecha" entre lo que ocurre, lo que se hace y lo que se siente).

### 1.2 Semáforo universal (R/A/V)
Todo indicador rinde a un semáforo Rojo/Amarillo/Verde con umbrales declarados. **Mismo código de color en
todos los módulos** (Protección Civil exige explícitamente leerse "en el mismo código visual que los delitos
de alto impacto"). Vive en `gam-identidad.css`.

### 1.3 Peso = Impacto ciudadano × Sensibilidad política
Cada variable lleva un peso. Las metodologías ya lo usan de tres formas que la maestra unifica como un
mismo concepto: escala de sensibilidad 1–5 (Seguridad), peso bidimensional A·Impacto / B·Sensibilidad
(Protección Civil), y peso **dinámico** vía engagement de la Percepción digital (Servicios Urbanos). →
El peso puede ser **estático** (tabla) o **dinámico** (lo fija la capa de Percepción digital).

### 1.4 Dos patrones de agregación permitidos (no imponer uno)
- **Índice compuesto** — cuando las variables son combinables (Percepción digital: `Impacto = V_fuente × E_norm × A_territorial`).
- **Tabla de umbrales / decisión** — cuando son cualitativamente distintas y NO deben sumarse
  (Protección Civil lo exige: *"la magnitud de un sismo no se combina con refugios ocupados"*).

Cada capítulo declara cuál usa y por qué.

### 1.5 Niveles de frescura del dato
- **Tiempo real / minutos** — Clima (cada 15 min), Percepción digital, emergencias de PC.
- **Diario** — lista nominal electoral, reportes de cuadrillas, normalización de engagement.
- **Mensual / trimestral** — incidencia delictiva (SESNSP), ENSU/ENVIPE, "Detector que Salva".
- **Por evento / proceso** — resultados electorales, simulacros.

### 1.6 Principio rector: dato vivo > modelo estático
Protección Civil **descarta el Atlas de Riesgos** (obsoleto, estático) en favor de datos en vivo. Se eleva
a principio del sistema: preferir fuentes vivas y georreferenciadas sobre modelos estáticos.

---

## 2. Llave territorial: la COLONIA (+ crosswalk)

La colonia es la unidad canónica. Evidencia textual por módulo:

| Módulo | Unidad declarada | Cita |
|---|---|---|
| Seguridad | municipal → **colonia**/AGEB; cuadrante en gestión | "Municipal y, donde sea posible, por colonia o AGEB" |
| Percepción digital | **colonia** → municipio → ZM | "anclaje en la colonia, municipio o zona metropolitana" |
| Servicios Urbanos | **colonia** (INEGI) + polígono operativo | "recopilados a nivel de unidades territoriales (colonias)" |
| Protección Civil | **colonia** + cuadrante (altavoces) | "territorialización a nivel colonia del sistema base" |
| Electoral | sección electoral | (se homologa a colonia vía SIGE) |
| Comunicación/Medios | **a-territorial** (nacional) | cobertura nacional; no se georreferencia |

### 2.1 Crosswalk (relación muchos-a-muchos, con proporción)
```
colonia_id ←→ cuadrante(s) de seguridad   (gam-cuadrantes.geojson)   [Seguridad gestión, PC altavoces, C5]
colonia_id ←→ sección(es) electoral(es)    (SIGE/INE — por incorporar) [Electoral]
colonia_id ←→ sector / polígono de cuadrilla (gam-sectores.geojson)    [Servicios Urbanos operativo]
colonia_id ←→ AGEB                          (INEGI)                    [Seguridad alternativo]
```
Cada fila: `{colonia_id, rejilla_destino, id_destino, proporcion}`.

### 2.2 Gap de datos (primer entregable que vuelve operable el articulador)
> ⚠️ No existe `gam-colonias.geojson` (hay contorno, cuadrantes, sectores). Como la colonia es la llave,
> **entregable #1 = `gam-colonias.geojson` + el crosswalk**. Comunicación/Medios queda fuera del crosswalk
> (es transversal a-territorial).

---

## 3. Capas transversales (no son módulos; alimentan a varios pilares)

| Capa transversal | Qué provee | A quién alimenta | Dato semilla |
|---|---|---|---|
| **Percepción digital** (Monitoreo 4) | scoring de fuentes C/I/V, engagement, tono (ITAM), bots/pauta | Seguridad, Servicios Urbanos (peso dinámico), PC (difusión) | **Directorio Curado de Medios** |
| **Clima** | precipitación, viento, granizo, alerta cromática | Protección Civil (inundaciones/deslaves) + Servicios Urbanos (drenaje) | SMN-CONAGUA, radar C5 |
| **Eje financiero** | presupuesto ejercido, avance de programas, licitaciones, contratos | todos los pilares (consulta transversal del alcalde/administración) | (por definir; recomendado por Servicios Urbanos) |

> Clave: la **Percepción digital** NO es "el módulo de Comunicación Social" encerrado en su silo; es un
> motor compartido. El Directorio de Medios es su tabla viva de fuentes. Modelarla como capa transversal
> es lo que evita duplicar lógica de social listening en cada módulo.

---

## 4. Catálogo de pilares (módulos) y estado

| Pilar | Estructura interna (instancia de la gramática) | Capítulo | Estado |
|---|---|---|---|
| **Seguridad** | M1 Incidencia (resultado) · M2 Gestión (proceso) · M3 Percepción encuestas · M4 Percepción digital | [01 Seguridad](Capitulos/01_Seguridad.md) ✅ | implementado (`gam-seguridad-v5.js`) |
| **Servicios Urbanos** | Capa A demanda (resultado) · Capa B proceso · panel estratégico | [02 Servicios Urbanos](Capitulos/02_Servicios_Urbanos.md) ✅ | implementado |
| **Protección Civil** | 8 subcategorías (resultado) · capacidad (refugios, simulacros, altavoces) · Clima | [03 Protección Civil](Capitulos/03_Proteccion_Civil.md) ✅ | implementado |
| **Comunicación / Percepción** | scoring de fuentes + cobertura/tono | [04 Comunicación / Percepción](Capitulos/04_Comunicacion_Percepcion.md) ✅ | implementado (consolidar B2–B5) |
| **Electoral** | mapa por sección · series · cruces | [05 Electoral](Capitulos/05_Electoral.md) ✅ | **propuesto, sin módulo** |
| **Eje financiero** | presupuesto · contratos · licitaciones | [06 Eje financiero](Capitulos/06_Eje_Financiero.md) ✅ | **propuesto** |
| **Panel General** | intersección de todo (briefing del alcalde) | *(esta maestra)* | esqueleto (`index.html` sin cablear) |

---

## 5. Matriz de cruces (corazón del articulador)

`✓` = textual en una metodología; `~` = inferido / por confirmar. Citas en los capítulos.

| Cruce | Evidencia | Qué se cruza (en colonia, salvo nota) | Decisión que habilita |
|---|---|---|---|
| **Servicios Urbanos × Protección Civil** | ✓✓ | Drenaje/encharcamientos: SU = causa (infraestructura), PC = emergencia; Clima alimenta ambos | Mantenimiento preventivo + respuesta de emergencia, sin duplicar |
| **Protección Civil × Seguridad** | ✓ | Semáforo en código visual común; altavoces C5 y "Detector que Salva" registrados como capacidad del módulo de seguridad | Lectura unificada de riesgo en el C2/gabinete |
| **Servicios Urbanos × Percepción digital** | ✓ | Engagement de los reportes pondera dinámicamente la prominencia de cada subcategoría | Priorización mediática automática (fuga viral sube sola) |
| **Comunicación/Medios × Seguridad** | ✓✓ | Scoring de fuentes orientado a la "agenda de seguridad" (incl. columnas de E. Guerrero) | Ponderar y gestionar la narrativa de inseguridad |
| **Seguridad: Percepción × Incidencia × Encuestas** | ✓ | Conversación digital vs. incidencia (SESNSP) vs. ENSU/ENVIPE | Cerrar la brecha realidad–miedo (gobernabilidad) |
| **Seguridad: Incidencia (M1) × Gestión (M2)** | ✓ | Matriz crisis / gobernanza efectiva / emergencia en atención | Priorizar respuesta institucional |
| **Protección Civil × Comunicación** | ✓ | Alerta (p. ej. caída de ceniza) → difusión en altavoces C5 | Comunicación de emergencia focalizada |
| **Electoral × Servicios Urbanos** | ✓ | Margen estrecho (<3%) + alta queja (baches/alumbrado) por sección↔colonia | Focalizar obra preelectoral |
| **Electoral × Seguridad** | ✓ | Mayor temor (ENSU) + caída de apoyo | Comunicación segmentada / prevención |
| **Electoral × Protección Civil** | ✓ | Casillas/colonias en zona de riesgo | Logística electoral y mitigación |
| **Eje financiero × (todos)** | ✓ | Presupuesto ejercido / avance de programas por pilar | Consulta transversal sin mezclar lógica operativa y contable |

### 5.1 Huecos detectados (honestidad del mapa)
- **Comunicación/Medios** solo se cruza con Seguridad; **no** menciona Servicios Urbanos, PC ni Electoral.
- **Electoral** solo se conecta desde su propia ficha; los otros documentos **no** lo mencionan.
- La metodología base de Seguridad (Lantia) es **autocontenida**: no referencia otros módulos. Los cruces
  de Seguridad con el resto los aportan los OTROS documentos, no ella.

---

## 6. Capa de propósito: del cruce al indicador (la decisión es humana)

> Corrección por **Revisión 12-jun**: el cliente pidió **no** enmarcar el panel como "¿qué decido hoy?".
> El Panel General **presenta indicadores y deja la decisión al humano**, no sugiere decisiones.

El Panel General no es un índice de módulos ni un asistente que decide: alimenta cuatro lecturas
recurrentes a partir de los cruces de §5 — **dónde concentrar la atención** · **qué se está diciendo** ·
**qué riesgo observar** · **qué pasa hoy** (briefing). La matriz de §5 es el backlog del Panel General.

**Gobernanza de IA (Revisión 12-jun):**
- El Resumen Ejecutivo **no** contiene decisiones "sugeridas" (se retira el apartado "¿Qué decido hoy?").
- Todo texto/lectura/interpretación generada por IA se **etiqueta explícitamente** como generada por IA.
- En la UI se distingue **indicadores** (datos duros) de **percepción / conversación pública**.

---

## 7. Identidad y consistencia (común)

- **Semáforo R/A/V** y paleta/tipografía: `gam-identidad.css` (variables `--gam-*`). Fuente única — eliminar
  copias inline en `index.html`.
- **Comportamiento adaptativo:** una emergencia (Clima Naranja/Rojo/Púrpura) puede reordenar el tablero y
  ganar prioridad visual sin anular el resto (regla de PC, generalizable).
- **Mapas:** Leaflet, misma colorimetría de capas declarada aquí y reutilizada por todos.
- **Lenguaje del panel ≠ lenguaje metodológico (Revisión 12-jun):** la UI usa el lenguaje del tomador de
  decisiones; el sustento metodológico va *backstage* con visualización discreta. Quitar de la UI nombres
  técnicos y andamiaje: `V_fuente` → "Valoración de la fuente"; "Score Lantia" → "Score mediático"; ocultar
  pesos A/B/C y el nº de subcategorías; el "Directorio curado" es referente interno, no elemento del panel.
  → backlog completo en [`BACKLOG-Revision-12jun.md`](BACKLOG-Revision-12jun.md).

---

## 8. Gobernanza de cambios

- Agregar módulo/cruce ⇒ registrarlo aquí (catálogo §4 / matriz §5) → redactar capítulo → spec vibecode
  (`GUIA-IMPLEMENTACION-CLAUDE.md`) → implementar.
- **Consolidar duplicados:** Panorama B2–B5 y variantes de Seguridad → un módulo canónico por pilar.
- **Base metodológica:** el enfoque Guerrero/Lantia (Resultado/Proceso/Percepción + sensibilidad política)
  es la raíz de la gramática; mantener trazabilidad a él.
- **Principio dato vivo > modelo estático** (§1.6) gobierna qué fuentes se aceptan.

---

## 9. Plantilla de "capítulo" (contrato de herencia)

Cada metodología de área, reescrita como capítulo, declara **solo lo propio**:

```markdown
# Capítulo: [Pilar]

## Hereda de la maestra
Gramática común (§1), llave colonia (§2), capas transversales que consume (§3),
identidad/semáforo (§7). NO los redefine.

## Variables propias (clasificadas por la gramática)
| Variable | Tipo (Resultado/Proceso/Percepción) | Unidad → colonia | Fuente | Frescura | Peso |

## Patrón de agregación
Índice compuesto | Tabla de umbrales — y por qué (§1.4).

## Capas transversales que consume
Percepción digital | Clima | Eje financiero — para qué.

## Cruces en los que participa
Referencia a la Matriz (§5). NO redefine los cruces, los invoca.

## Visualizaciones propias y excepciones de acceso
[solo lo que difiere del estándar]
```
