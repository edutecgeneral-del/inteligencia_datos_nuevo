# Capítulo: Comunicación / Percepción digital (capa transversal)

> Instancia la gramática común. Hereda de [`0_Metodologia_General_Maestra.md`](../0_Metodologia_General_Maestra.md).
> Fuentes: `1_Propuesta_Metodologica_Seguridad_PERCEPCIÓN.docx.pdf` (Monitoreo 4) + `Directorio_Curado_Medios_Nacionales.docx.pdf` (dato semilla).

## 1. Naturaleza — NO es un pilar, es un motor transversal
Es la capa de **social listening** (Monitoreo 4) que **alimenta** a varios pilares: Seguridad (M4), Servicios Urbanos (peso dinámico) y Protección Civil (difusión de alertas). Por eso vive en §3 de la maestra como capa transversal, no como silo de "Comunicación Social". Tipo de variable: **Percepción**.

## 2. Estructura interna
Clasificación de fuentes (credibilidad/influencia) → medición de engagement → tono (ITAM) → filtros de bots y pauta. El **Directorio Curado de Medios** es su tabla viva de fuentes (recalibración: Reuters anual en junio, SCImago semestral).

## 3. Variables propias (Percepción)

| Variable | Definición | Unidad → colonia | Fuente | Frescura |
|---|---|---|---|---|
| C_fuente | credibilidad de la fuente (0–1) | — | Reuters DNR / SCImago / verificación | semestral/anual |
| I_fuente | influencia/alcance (0–1) | — | Comscore / SCImago | semestral |
| V_fuente | valor compuesto = (C+I)/2 | — | Directorio de Medios | tabla viva |
| E_crudo / E_norm | engagement bruto / normalizado (0–1) | colonia | API X / Meta | tiempo real (norm. diaria) |
| A_territorial | anclaje territorial (0–1) | **colonia** | georref. de menciones | tiempo real |
| **Impacto perceptivo** | V_fuente × E_norm × A_territorial | colonia | (compuesto) | tiempo real |
| Score_bot / Score_pauta | detección de bots / pauta pagada | — | heurísticas | tiempo real |
| **ITAM** | índice de tono alarmista municipal | colonia / delito | NLP/sentimiento (ETM) | tiempo real |

## 4. Patrón de agregación
- **Índice compuesto** (`Impacto = V_fuente × E_norm × A_territorial`). Contraste explícito con Protección Civil, que usa tabla de umbrales (§1.4 de la maestra).

## 5. A quién alimenta (capa transversal: la dirección se invierte)
- **Seguridad (M4)** — percepción digital junto a incidencia y encuestas.
- **Servicios Urbanos** — el engagement fija el **peso dinámico** de cada subcategoría.
- **Protección Civil** — credibilidad de fuentes y difusión de alertas (p. ej. ceniza → altavoces C5).

## 6. Cruces en los que participa (invoca la Matriz §5)
- **Comunicación/Medios × Seguridad** — scoring orientado a la "agenda de seguridad".
- **Servicios Urbanos × Percepción digital** — peso dinámico.
- **Protección Civil × Comunicación** — difusión de emergencia.

## 7. Visualizaciones propias y excepciones de acceso
- **ITAM** por fuente y por delito · **mapa de calor** de menciones georreferenciadas · volumen de engagement por tipo de fuente · **alertas automáticas** (ITAM > media móvil de 30 días) · tablas de clasificación de fuentes con semáforo (verde ≥0.85 … rojo <0.50).
- Filtro de bots/pauta: no elimina contenido, lo clasifica como ruido (credibilidad 0).
- **Acceso:** no especificado (aplica el estándar de la maestra).
