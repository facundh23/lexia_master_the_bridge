# Lexia — Clasificación bajo el AI Act

| Campo                 | Valor                                                                                             |
| --------------------- | ------------------------------------------------------------------------------------------------- |
| Sistema               | Lexia — asistente informativo sobre la nacionalidad española por residencia                       |
| Versión del documento | 1.0                                                                                               |
| Fecha                 | 2026-12-08 (v0.1.0: 2026-05-01)                                                                   |
| Normas                | Reglamento (UE) 2024/1689 (AI Act), modificado por el Reglamento (UE) 2026/1744 (Digital Omnibus) |
| Autor                 | Facundo Herrera                                                                                   |

> **Alcance de este documento.** Es el análisis de un proyecto de portfolio, no un dictamen jurídico. Cada conclusión cita el artículo en que se apoya para que se pueda contrastar. Antes de desplegar Lexia con usuarios reales, debe revisarlo un abogado.

## 1. Conclusión

**Lexia no es un sistema de IA de alto riesgo. Le aplican las obligaciones de transparencia del art. 50, apartados 1 y 2.**

En divulgación esto suele llamarse "riesgo limitado". El Reglamento no define esa categoría: distingue prácticas prohibidas (art. 5), sistemas de alto riesgo (art. 6 y anexos I y III) y obligaciones de transparencia para ciertos sistemas (art. 50). Este documento usa los términos del Reglamento.

Lexia no está desplegada, así que todavía no se ha introducido en el mercado y las obligaciones no le son exigibles hoy. Aun así, el diseño ya las cumple (sección 4), para que desplegar no exija cambios.

## 2. Análisis

### 2.1 Prácticas prohibidas (art. 5)

No aplica. Lexia no usa técnicas subliminales ni manipuladoras, no explota vulnerabilidades, no hace puntuación social, no evalúa el riesgo de que una persona cometa delitos, no hace reconocimiento facial, de emociones ni categorización biométrica, y no genera material íntimo no consentido.

### 2.2 Alto riesgo por el Anexo I (art. 6.1)

No aplica. Lexia no es un componente de seguridad de ningún producto regulado por la legislación de armonización del Anexo I (máquinas, juguetes, productos sanitarios, etc.).

### 2.3 Alto riesgo por el Anexo III (art. 6.2)

Los dos puntos del Anexo III más cercanos a Lexia son el 7 (migración) y el 5 (servicios esenciales). Ninguno la incluye.

**Punto 7 — Gestión de la migración, el asilo y el control fronterizo.** Sus cuatro letras empiezan igual: sistemas de IA destinados a ser utilizados "by or on behalf of competent public authorities or by Union institutions, bodies, offices or agencies". La letra más cercana a Lexia es la c): sistemas que ayudan a las autoridades a examinar solicitudes de asilo, visado o **permiso de residencia**. Pero exige que el sistema lo use una autoridad pública o alguien en su nombre, y que sirva para examinar la solicitud. Lexia:

- la usan particulares (canal web) y profesionales privados, gestores y abogados (canal MCP). Ninguno actúa en nombre de una autoridad;
- informa sobre requisitos y plazos con citas a fuentes oficiales. No examina solicitudes ni prepara su resolución;
- no decide nada con efecto jurídico. La nacionalidad la concede o deniega la Administración.

**Punto 5 — Acceso a servicios esenciales.** La letra a) cubre sistemas usados por autoridades públicas, o en su nombre, para evaluar el derecho a prestaciones y servicios públicos esenciales. No aplica por el mismo motivo. Las letras b) a d) (solvencia crediticia, seguros de vida y salud, emergencias) no tienen relación con Lexia.

**Art. 6.3 (excepción para sistemas del Anexo III).** No hace falta invocarla, porque Lexia no está en el Anexo III. Sería relevante solo si se reclasificara (sección 5).

### 2.4 Transparencia (art. 50)

| Apartado                                                                                      | ¿Aplica? | Motivo                                                                                                                                                                                                                                                                                                                                                                           |
| --------------------------------------------------------------------------------------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 50.1 — Sistemas que interactúan directamente con personas                                     | Sí       | Lexia conversa con el usuario. Debe informarle de que habla con una IA, salvo que sea obvio. En un chat no se puede dar por obvio.                                                                                                                                                                                                                                               |
| 50.2 — Contenido sintético de audio, imagen, vídeo o **texto**                                | Sí       | Lexia genera texto nuevo con un modelo de uso general. El apartado cubre expresamente el texto ("generating synthetic audio, image, video or text content"). Sus excepciones (función de apoyo a la edición estándar, no alterar sustancialmente los datos de entrada, uso autorizado por ley para delitos) no encajan: Lexia redacta respuestas, no corrige textos del usuario. |
| 50.3 — Reconocimiento de emociones o categorización biométrica                                | No       | Lexia no hace ninguna de las dos cosas.                                                                                                                                                                                                                                                                                                                                          |
| 50.4 — Ultrasuplantaciones y textos publicados para informar sobre asuntos de interés público | No       | Obliga a responsables del despliegue que publican contenido. Lexia responde consultas individuales y no publica nada.                                                                                                                                                                                                                                                            |
| 50.5 — Cómo y cuándo informar                                                                 | Sí       | La información de 50.1 debe darse de forma clara y distinguible, "at the latest at the time of the first interaction or exposure", y cumplir los requisitos de accesibilidad.                                                                                                                                                                                                    |

### 2.5 Alfabetización en IA (art. 4)

Aplica a proveedores y responsables del despliegue. Tras el Digital Omnibus, el art. 4 pide "take measures to support the development of AI literacy" del personal y de quienes operan el sistema en su nombre, sin exigir un nivel concreto. En Lexia se cubre con esta documentación, el model card (capacidades, límites y sesgos conocidos) y los avisos de limitaciones que reciben los usuarios profesionales.

## 3. Roles

| Rol en el AI Act                          | Quién                                                      | Consecuencia                                                                                                                                                |
| ----------------------------------------- | ---------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Proveedor del sistema de IA               | Lexia                                                      | Cumple el art. 50.1 y 50.2 y el art. 4.                                                                                                                     |
| Proveedor del modelo de IA de uso general | Anthropic (Claude) y OpenAI (respaldo)                     | Sus obligaciones (arts. 53 y siguientes) son suyas. Lexia no hace ajuste fino ni modifica los modelos, así que no pasa a ser proveedora de un modelo nuevo. |
| Responsable del despliegue (_deployer_)   | Profesionales que usan el canal MCP en su actividad        | Al no ser Lexia de alto riesgo, no tienen obligaciones del art. 26. Las del art. 50.4 no aplican (sección 2.4).                                             |
| Persona afectada                          | Usuario del canal web, y los clientes de los profesionales | Recibe el aviso de IA y la marca de contenido generado.                                                                                                     |

El documento v0.1.0 llamaba a Lexia "deployer of upstream models". Es incorrecto: quien integra un modelo de uso general en un sistema propio y lo pone a disposición de otros es el proveedor de ese sistema.

## 4. Cómo cumple Lexia

| Obligación                       | Implementación                                                                                                                                                                                                                                                                   |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 50.1 y 50.5 — Aviso de IA        | Saludo `AI_DISCLOSURE` al crear cada conversación (`apps/api/src/routes/conversations.ts`), y aviso en la portada y el registro, antes de la primera interacción. Disclaimer en cada respuesta, añadido por el output pipeline.                                                  |
| 50.2 — Marca legible por máquina | Las respuestas que contienen texto de un LLM llevan `aiGenerated: true` en la API (JSON, SSE y canal MCP), `_meta` en el resultado de la tool MCP y `data-ai-generated` en el HTML del chat. Las respuestas fijas (bloqueos, rechazo del validator) llevan `aiGenerated: false`. |
| 4 — Alfabetización               | Este documento, `docs/MODEL_CARD.md` y los avisos de limitaciones.                                                                                                                                                                                                               |

**Por qué metadatos y no marca de agua.** El art. 50.2 pide soluciones eficaces, interoperables, sólidas y fiables "as far as this is technically feasible", teniendo en cuenta el tipo de contenido, el coste y el estado de la técnica. Para texto no hay hoy un estándar consolidado, y la marca de agua estadística se pierde al parafrasear o copiar parcialmente. Los metadatos en cada canal son legibles por máquina, verificables con tests y no alteran el texto. Se revisará cuando la Comisión publique el código de buenas prácticas sobre detección, marcado y etiquetado de contenido generado (art. 50.7, en la redacción del Reglamento 2026/1744).

## 5. Cuándo se reclasifica

Esta clasificación se reabre antes de cualquiera de estos cambios:

- Una autoridad pública (por ejemplo, una Oficina de Extranjería) usa o licencia Lexia para examinar solicitudes: Anexo III, punto 7.c). Habría que analizar la excepción del art. 6.3, que no se aplica si el sistema elabora perfiles de personas.
- Lexia empieza a tomar o preparar decisiones con efecto jurídico sobre personas.
- Se añade biometría, reconocimiento de emociones o elaboración de perfiles.
- Se hace ajuste fino o una modificación sustancial de un modelo de uso general.

## 6. Fechas que afectan a Lexia

Verificadas en el texto del Reglamento (UE) 2026/1744, de 8 de julio de 2026 (DO L de 24.7.2026, en vigor al tercer día de su publicación):

| Fecha                  | Qué                                                                                                                                                                     |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2 de febrero de 2025   | Prácticas prohibidas (art. 5) y alfabetización (art. 4). El Reglamento 2026/1744 reformula el art. 4 como obligación de "apoyar el desarrollo".                         |
| 2 de agosto de 2026    | Obligaciones de transparencia del art. 50. El Reglamento 2026/1744 no las aplaza.                                                                                       |
| 2 de diciembre de 2026 | Fin del periodo transitorio del art. 50.2 para los sistemas introducidos en el mercado antes del 2 de agosto de 2026 (art. 111.4, añadido por el Reglamento 2026/1744). |
| 2 de diciembre de 2027 | Obligaciones de alto riesgo del Anexo III (antes, 2 de agosto de 2026). No aplican a Lexia.                                                                             |
| 2 de agosto de 2028    | Obligaciones de alto riesgo del Anexo I (antes, 2 de agosto de 2027). No aplican a Lexia.                                                                               |

## 7. Otros marcos

- **RGPD:** `docs/compliance/dpia.md` y `docs/compliance/records_of_processing.md`.
- **LSSI-CE:** `docs/legal/aviso_legal.md`.
- **Seguridad de LLM (OWASP LLM Top 10 2025, OWASP Agentic):** diseño, §4.
