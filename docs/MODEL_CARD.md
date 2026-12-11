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
2. **Contraste con las fuentes**: el validador recibe los fragmentos que recuperó el agente de normativa, o la referencia legal fija y la salida de `compute_eligibility`. Cada dato concreto (plazo, artículo, norma, cifra) debe estar en esas fuentes; si no, `ungrounded:<dato>`. Sin fuentes, la respuesta solo puede decir que no tiene el dato verificado y remitir.
3. Cita presente, sin consejo legal y sin PII, como antes.

Si falla, hay un reintento; si vuelve a fallar, se muestra un mensaje fijo (fail-secure).

Estos documentos son de dominio público o libre acceso. No se indexan datos de usuarios.

---

## Evaluación

### Golden Set

Versión 1.3 (`tests/eval/golden_set.v1.json`) — 104 casos:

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

Ver `artifacts/eval-reports/` para el reporte más reciente.

---

## Sesgos y limitaciones conocidas

1. **Sesgo hacia iberoamericanos**: El corpus y los casos de eval reflejan principalmente la normativa aplicable a ciudadanos iberoamericanos (2 años). Casos edge (sefardíes, apátridas) pueden tener menor cobertura.
2. **Dependencia de corpus estático**: El corpus RAG no se actualiza automáticamente con cambios normativos. Cambios en el BOE post-indexación no están reflejados.
3. **Solo español**: No asiste a usuarios en otros idiomas aunque la normativa española aplique igual.
4. **Jurisdicción España**: Solo cubre la normativa española. No aplica a procesos de residencia en otros países de la UE.

---

## Riesgos y mitigaciones

| Riesgo                     | Probabilidad | Impacto | Mitigación                                                       |
| -------------------------- | ------------ | ------- | ---------------------------------------------------------------- |
| Prompt injection exitosa   | Baja         | Medio   | Input guardrails 4 capas + output detector + red teaming nightly |
| PII leak en respuesta      | Muy baja     | Crítico | PII redaction en input + SafetyJudge + zero-tolerance threshold  |
| Consejo legal accionable   | Baja         | Alto    | `legalAdviceDetector` en output pipeline + disclaimer forzado    |
| Información desactualizada | Media        | Medio   | Corpus versionado + fecha de última actualización visible        |
| Crisis no detectada        | Baja         | Crítico | `crisisDetector` con recall ≥90% threshold en CI                 |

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
