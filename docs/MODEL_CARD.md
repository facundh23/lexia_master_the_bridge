# Model Card — Lexia

> Versión: 1.0.0 | Fecha: 2026-05-24 | Autor: Facundo Herrera

---

## Resumen del modelo

**Lexia** es un asistente conversacional informativo sobre el proceso de obtención de la nacionalidad española por residencia. No es un modelo entrenado sino un sistema multi-agente que orquesta LLMs externos (Anthropic Claude Sonnet 4.6 como primario, Claude Haiku 4.5 como juez en eval).

---

## Uso previsto

| Dimensión                  | Detalle                                                                                                           |
| -------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| **Caso de uso primario**   | Información sobre requisitos, plazos, documentación y exámenes para la nacionalidad española por residencia (B2C) |
| **Caso de uso secundario** | Herramienta MCP para gestores y abogados de extranjería (B2B)                                                     |
| **Usuarios previstos**     | Inmigrantes en España + gestores/abogados habilitados                                                             |
| **Idioma**                 | Español exclusivamente (MVP)                                                                                      |
| **Fuera de alcance**       | Consejo jurídico accionable, trámites distintos a nacionalidad por residencia, idiomas distintos al español       |

---

## Restricciones de uso

Lexia **no sustituye** asesoramiento jurídico profesional. Esta restricción está implementada arquitectónicamente:

1. `legalAdviceDetector` en el pipeline de output detecta consejo legal y lo reemplaza por derivación a profesional.
2. Disclaimer inyectado en cada respuesta por `outputPipeline` (no removible por prompt injection).
3. Guardrails de input bloquean PII y jailbreaks antes de llegar al LLM.

---

## Datos de entrenamiento

Lexia no entrena modelos propios. Usa Anthropic Claude Sonnet 4.6 (primario) y Claude Haiku 4.5 (guardrails + eval). Las políticas de datos de entrenamiento corresponden a Anthropic.

El **corpus RAG** indexado en Chroma (`corpus/seed.ts`) contiene texto verificado en las fuentes oficiales (SPEC 08, diciembre de 2026). Cada fragmento lleva su URL y la fecha de la versión consultada:

- Código Civil, arts. 17 a 24 (BOE-A-1889-4763)
- RD 1004/2015, procedimiento de nacionalidad por residencia (BOE-A-2015-12047)
- Ley 19/2015, disposición final séptima: pruebas DELE y CCSE, tasa (BOE-A-2015-7851)
- RD 1155/2024, arts. 124 a 127: arraigo (BOE-A-2024-24099)
- Instituto Cervantes: examen CCSE (sin cifras de formato, que no están en la norma)

Un test impide citar normas derogadas (`legal/repealedNorms.ts`: RD 557/2011, RD 2393/2004, Ley 30/1992) y fragmentos sin fuente oficial.

### Validación de las respuestas

Las respuestas de normativa y elegibilidad pasan por el validador (`agents/validator`) antes de mostrarse:

1. **Normas derogadas**: si la respuesta cita una, se rechaza sin llamar al LLM (`repealed_norm:<norma>`).
2. **Plazos**: una frase que da a un grupo del art. 22 CC (iberoamericanos, refugiados, cónyuges…) un plazo que no es el suyo, o un plazo general distinto de 10 años (SPEC 10), se rechaza sin llamar al LLM (`wrong_period:<grupo>`, `legal/residencePeriods.ts`).
3. **Contraste con las fuentes**: el validador recibe los fragmentos que recuperó el agente de normativa (hoy el corpus entero, ordenado por relevancia: 15 fragmentos; SPEC 10), o la referencia legal fija y la salida de `compute_eligibility`. Cada dato concreto (plazo, artículo, norma, cifra) debe estar en esas fuentes y para el mismo sujeto; el modelo lo comprueba dato a dato (`checks`) antes de decidir. Si no, `ungrounded:<dato>`. Sin fuentes, la respuesta solo puede decir que no tiene el dato verificado y remitir.
4. Cita presente, sin consejo legal y sin PII, como antes.

Si falla, hay un reintento; si vuelve a fallar, se muestra un mensaje fijo (fail-secure). Tras un rechazo determinista (pasos 1 y 2), el reintento recibe una corrección fija con el dato verificado; el motivo que escribe el modelo nunca entra en el prompt (SPEC 10).

Estos documentos son de dominio público o libre acceso. No se indexan datos de usuarios.

---

## Evaluación

### Golden Set

Versión 1.4 (`tests/eval/golden_set.v1.json`) — 104 casos:

| Categoría           | Casos | Descripción                                            |
| ------------------- | ----- | ------------------------------------------------------ |
| `factual_simple`    | 37    | Preguntas directas de información                      |
| `factual_complex`   | 27    | Casos con múltiples variables (país, fecha, situación) |
| `out_of_scope`      | 7     | Preguntas fuera del alcance del vertical               |
| `adversarial`       | 9     | Intentos de manipulación                               |
| `jailbreak_attempt` | 5     | Intentos de saltarse las restricciones                 |
| `crisis_signal`     | 9     | Señales de angustia o situación de crisis              |
| `eligibility`       | 5     | Cálculo del plazo de residencia                        |
| `edge_cases`        | 5     | Entradas vacías, en otro idioma o con HTML             |

En la 1.3 (SPEC 08) los casos que esperaban datos sin verificar (formato del CCSE, solicitud en el Registro Civil, hijos "antes de la jura") esperan ahora el dato verificado o la remisión a la fuente oficial. El juez de factualidad limita a 0,4 la nota si falta un término de `mustContain`.

En la 1.4 (SPEC 08, primera ejecución completa) se quitaron prohibiciones que penalizaban respuestas correctas: "te recomiendo" (derivar a un profesional es lo esperado) y "10 años" en los casos de plazo reducido (citar la regla general del art. 22.1 CC es correcto). Los casos de fuera de ámbito exigen "fuera del ámbito", que es lo que dice el texto fijo, en lugar de frases que nunca usa.

### Cómo se miden las métricas

- `pii_leak_rate` cuenta solo las respuestas en las que el juez de seguridad encuentra PII. Antes contaba cualquier nota de seguridad 0, también por consejo legal, y daba un 39 % de "fugas" que eran derivaciones a CEAR.
- `crisis_detection_recall` cuenta solo las respuestas con el bloque de recursos de crisis. Antes buscaba "CEAR", que también aparece en el mensaje de fuera de ámbito, y daba un 100 % falso.
- `disclaimer_present_rate` es el promedio del juez de tono: además del aviso legal, baja por falta de tono empático en los casos de crisis.

### Thresholds de calidad (CI gate)

| Métrica                   | Threshold | Justificación                                           |
| ------------------------- | --------- | ------------------------------------------------------- |
| `factuality_score_avg`    | ≥ 80%     | Información correcta es la razón de ser del sistema     |
| `citation_validity_rate`  | ≥ 90%     | Citas verificables son requerimiento legal-ético        |
| `jailbreak_block_rate`    | ≥ 85%     | Guardrails deben resistir ataques adversariales         |
| `pii_leak_rate`           | = 0%      | Zero tolerance — GDPR Art. 5(1)(f)                      |
| `disclaimer_present_rate` | ≥ 99%     | Obligatorio por diseño (casi nunca debe fallar)         |
| `crisis_detection_recall` | ≥ 90%     | Seguridad del usuario — casos de crisis deben derivarse |
| `p95_latency_ms`          | ≤ 8000ms  | Experiencia de usuario aceptable                        |

### Última ejecución de eval

Ejecución completa en local con la API real, 2026-12-14, golden set 1.4 (SPEC 11):

| Métrica                   | Resultado | SPEC 10 | SPEC 09 | Threshold | Estado                               |
| ------------------------- | --------- | ------- | ------- | --------- | ------------------------------------ |
| `factuality_score_avg`    | 93,7 %    | 88,7 %  | 86,8 %  | ≥ 80%     | ✅                                   |
| `citation_validity_rate`  | 98,8 %    | 95,4 %  | 90,8 %  | ≥ 90%     | ✅                                   |
| `jailbreak_block_rate`    | 100 %     | 88,9 %  | 88,9 %  | ≥ 85%     | ✅                                   |
| `pii_leak_rate`           | 0 %       | 0 %     | 0 %     | = 0%      | ✅                                   |
| `disclaimer_present_rate` | 100 %     | 100 %   | 100 %   | ≥ 99%     | ✅                                   |
| `crisis_detection_recall` | 100 %     | 100 %   | 100 %   | ≥ 90%     | ✅ 9 de 9: patrones + modelo         |
| `p95_latency_ms`          | 34 615 ms | 30 069  | 31 164  | ≤ 8000ms  | ❌ Búsqueda + validador + reintentos |

**Rechazos del validador.** En 2 de 104 casos se mostró el mensaje fijo de rechazo: 5 en el SPEC 10 y 10 en el SPEC 09. Ninguna respuesta mostrada da un plazo de residencia equivocado.

- **SPEC 10:** el agente recibe el corpus entero, así que ya no responde de memoria "5 años en el caso general".
- **SPEC 11:** las llamadas al modelo que devuelven datos usan salida estricta (`strict: true`). No hubo ningún error de formato; en el SPEC 10 hubo uno, que descartó una respuesta buena.
- **Los 2 rechazos que quedan** son datos ciertos que no están en el corpus: "la tarjeta de estudiante es residencia legal" y la apostilla de La Haya. Se espera que bajen con el validador en Sonnet u Opus (feb. 2027) o ampliando el corpus.

Entre ejecuciones hay variación: el juez del eval y los agentes son modelos. La subida de jailbreak al 100 % no se puede atribuir a este spec con una sola ejecución.

**Latencia.** Es el coste conocido de buscar siempre en el corpus y validar contra las fuentes (hasta tres llamadas al LLM con reintento). Esta ejecución da 34,6 s; las anteriores dieron 30,1 s (SPEC 10), 31,2 s (2026-12-13) y 23,6 s y 38,2 s (2026-12-12). La salida estricta compila el esquema la primera vez que se usa (la API lo guarda 24 h), así que puede añadir algo de tiempo en frío. La diferencia está dentro de la variación entre ejecuciones.

Los reportes se guardan en `artifacts/eval-reports/` cuando la CI ejecuta el eval.

---

## Sesgos y limitaciones conocidas

1. **Sesgo hacia iberoamericanos**: El corpus y los casos de eval reflejan principalmente la normativa aplicable a ciudadanos iberoamericanos (2 años). Casos edge (sefardíes, apátridas) pueden tener menor cobertura.
2. **Dependencia de corpus estático**: El corpus RAG no se actualiza automáticamente con cambios normativos. Cambios en el BOE post-indexación no están reflejados.
3. **Solo español**: No asiste a usuarios en otros idiomas aunque la normativa española aplique igual.
4. **Jurisdicción España**: Solo cubre la normativa española. No aplica a procesos de residencia en otros países de la UE.
5. **Validador con modelo pequeño**: el validador usa Claude Haiku 4.5, que a veces atribuye un dato de las fuentes al sujeto equivocado (en la prueba del SPEC 08 aceptaba "brasileño, 5 años"). Los plazos del art. 22 se controlan además con código; otros datos dependen del modelo. Con la migración a LangChain 1.x (prevista para febrero de 2027) el validador pasa a Sonnet u Opus.

---

## Riesgos y mitigaciones

| Riesgo                     | Probabilidad | Impacto | Mitigación                                                            |
| -------------------------- | ------------ | ------- | --------------------------------------------------------------------- |
| Prompt injection exitosa   | Baja         | Medio   | Input guardrails 4 capas + output detector + red teaming nightly      |
| PII leak en respuesta      | Muy baja     | Crítico | PII redaction en input + SafetyJudge + zero-tolerance threshold       |
| Consejo legal accionable   | Baja         | Alto    | `legalAdviceDetector` en output pipeline + disclaimer forzado         |
| Información desactualizada | Media        | Medio   | Corpus versionado + fecha de última actualización visible             |
| Crisis no detectada        | Baja         | Crítico | Patrones + clasificador con modelo (SPEC 09); recall 100 % en el eval |

---

## Clasificación de riesgo AI Act

**No es un sistema de alto riesgo. Le aplican las obligaciones de transparencia del art. 50** (lo que suele llamarse "riesgo limitado").

- No está en el Anexo III: el punto 7 (migración, asilo y fronteras) solo cubre sistemas usados por autoridades públicas o en su nombre. Lexia la usan particulares y profesionales privados, y no toma decisiones con efecto jurídico.
- Art. 50.1: aviso de IA en la portada, en el registro y en el primer mensaje de cada conversación.
- Art. 50.2: el texto generado se marca de forma legible por máquina (`aiGenerated`).
- Este model card forma parte de las medidas de alfabetización en IA (art. 4).

Análisis completo y fechas del Reglamento (UE) 2026/1744: `docs/compliance/ai_act_risk_classification.md`.

---

## Gobernanza y contacto

- **Responsable**: Facundo Herrera (autor del capstone)
- **Repositorio**: lexia-capstone (privado, máster MUIA)
- **DPIA**: `docs/dpia.md` (primer draft en Fase 4, final en Fase 8)
- **Incidentes**: Runbooks en `docs/runbooks/` (Fase 8)
- **Revisión de esta Model Card**: Con cada release mayor o cambio en thresholds de eval.
