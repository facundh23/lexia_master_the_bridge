# SPEC 06 — Clasificación AI Act coherente y política de privacidad visible

> **Estado:** Aprobado
> **Depende de:** SPEC 05 (mergeado en `main`, commit `8ca971e`)
> **Fecha:** 2026-12-08
> **Objetivo:** Que todos los documentos digan lo mismo sobre la clasificación de Lexia en el AI Act, con el fundamento correcto. Que Lexia cumpla las obligaciones de transparencia que le aplican hoy. Que la política de privacidad diga lo que hace el código y que el usuario pueda verla y aceptarla antes de usar el servicio.

---

## Por qué existe este spec

Un reclutador o un cliente que abra `docs/` encuentra hoy tres clasificaciones incompatibles y una política de privacidad que la web no muestra.

### 1. La clasificación AI Act se contradice

| Documento                                          | Qué dice                                                                                    |
| -------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| `docs/informe_capstone.md` §9                      | **Alto riesgo**, "Anexo III, punto 1 — sistemas que afectan acceso a servicios esenciales". |
| `docs/compliance/ai_act_risk_classification.md`    | **Riesgo limitado** (art. 50), no Anexo III punto 7. Estado "Draft", v0.1.0 de 2026-05-01.  |
| `docs/MODEL_CARD.md`, `docs/defensa.md`, diseño §9 | Riesgo limitado, igual que la clasificación.                                                |
| `docs/compliance/dpia.md`                          | "AI Act risk classification: Riesgo limitado, no Anexo III".                                |

El informe además falla en su propio fundamento. El punto 1 del Anexo III es **biometría**. Los servicios esenciales son el punto 5, y su letra a) solo cubre sistemas usados "por autoridades públicas o en su nombre" para evaluar el derecho a prestaciones públicas. Ninguno de los dos describe a Lexia.

La clasificación "riesgo limitado" es la correcta en el fondo, pero el documento también tiene errores:

- **Roles mal nombrados.** Llama a Lexia "Deployer of upstream models". En el AI Act, Lexia es el **proveedor** de un sistema de IA que integra un modelo de uso general (Claude). Anthropic es el proveedor de ese modelo. Los **responsables del despliegue** (_deployers_) son quienes usan Lexia en una actividad profesional: los gestores y abogados del canal MCP.
- **El art. 50.2 se descarta sin motivo.** Dice que la marca de contenido sintético "no aplica" porque Lexia "no genera media sintética". Pero el art. 50.2 cubre explícitamente el **texto**: "Providers of AI systems, including general-purpose AI systems, generating synthetic audio, image, video or text content…". Sus excepciones (función de apoyo a la edición estándar, no alterar sustancialmente los datos de entrada, uso autorizado por ley para delitos) no encajan con un asistente que redacta respuestas nuevas.
- **Cita medidas que no existen.** Para el art. 50.1 cita "onboarding pre-chat" y "privacy policy". La web no tiene onboarding y no muestra la política.
- **"Riesgo limitado" no es una categoría del Reglamento.** Es una etiqueta de divulgación. El texto legal distingue prácticas prohibidas (art. 5), sistemas de alto riesgo (art. 6 y anexos I y III) y obligaciones de transparencia (art. 50). Conviene decirlo así.
- **No menciona el Digital Omnibus** (Reglamento (UE) 2026/1744, en vigor desde el 27 de julio de 2026), que cambió fechas que el documento usa.

### 2. Las fechas cambiaron, y el art. 50 ya aplica

Según el Digital Omnibus:

- Las obligaciones de alto riesgo del Anexo III pasan del 2 de agosto de 2026 al **2 de diciembre de 2027**. No afecta a Lexia, que no es de alto riesgo.
- El **art. 50 no se aplazó**: aplica desde el 2 de agosto de 2026. Para el art. 50.2 hay una transición solo para sistemas que ya estaban en el mercado antes de esa fecha, que tenían hasta el **2 de diciembre de 2026**. Hoy es 2026-12-08: esa transición ya terminó.
- El art. 4 (alfabetización en IA) pasa de "garantizar un nivel suficiente" a "apoyar el desarrollo" de la alfabetización.

Lexia no está desplegada, así que todavía no se ha "introducido en el mercado". Las obligaciones aplicarían el día que se despliegue. Como portfolio, lo que importa es que el diseño ya las cumpla y que los documentos lo expliquen bien.

> **Verificación pendiente en el paso 1:** contrastar las fechas y la redacción final del art. 50.2 con el texto del Reglamento 2026/1744 en EUR-Lex. Las fuentes consultadas para este borrador son secundarias (artificialintelligenceact.eu, FPF).

### 3. La política de privacidad no se ve y no coincide con nada

`docs/legal/privacy_policy.md` existe (v0.1.0, "Draft"), pero:

- **La web no la muestra.** `apps/web` solo tiene `/`, `/login`, `/chat` y `/quiz`. El registro no enlaza ni a la política ni a los términos, y no pide aceptar nada. La DPIA da por hecho lo contrario: "consentimiento (onboarding explícito con ToS y Privacy Policy antes del primer uso)" y "Privacy Policy visible".
- **Las bases jurídicas no coinciden.** La DPIA dice consentimiento (art. 6.1.a RGPD) para todo el tratamiento. La política dice ejecución de contrato (art. 6.1.b). El registro de actividades usa interés legítimo (art. 6.1.f) para la revisión humana, pero la política no menciona la revisión humana.
- **Las retenciones no coinciden y ninguna se cumple.** La DPIA dice conversaciones 2 años desde el último acceso y audit log 3 años. La política dice conversaciones hasta que se borren y audit log 1 año. En el código no hay ningún borrado automático por plazo: todo se conserva hasta que el usuario borra su cuenta, y el audit log no se borra nunca.
- **Errores de hecho.** Pone "Acceso (Art. 17)" cuando el acceso es el art. 15. Dice que el cifrado es "con pgcrypto", cuando es AES-256-GCM a nivel de aplicación (`packages/core/src/crypto/fieldEncryption.ts`).
- **Faltan tratamientos.** No menciona la revisión humana (SPEC 04) ni el derecho de oposición a ella, que la DPIA marca como pendiente antes de desplegar. Tampoco la verificación de colegiación del canal profesional ni Langfuse como herramienta de trazas.
- **Usa voseo** ("tenés", "podés"), cuando el público es de España.

---

## Alcance

**Dentro:**

- **Clasificación.** Reescribir `docs/compliance/ai_act_risk_classification.md` (v1.0): análisis artículo por artículo (art. 5, art. 6 con anexos I y III, art. 50, art. 4), roles correctos, fechas del Digital Omnibus y condiciones que obligarían a reclasificar.
- **Coherencia.** Alinear con la clasificación el informe §9, el model card, `defensa.md`, el diseño §9.1 y la DPIA.
- **Art. 50.1 (aviso de IA).** Ya existe con el saludo `AI_DISCLOSURE`. Se corrige el bug conocido del saludo duplicado al crear una conversación desde la web, y se añade el aviso también antes del registro (la información debe darse "a más tardar en la primera interacción", art. 50.5).
- **Art. 50.2 (marca legible por máquina).** Las respuestas generadas se marcan como contenido de IA en la API (JSON y SSE), en el canal MCP y en el HTML de la web (ver "Marca de contenido generado").
- **Política de privacidad v1.0.** Reescrita para que coincida con el código: bases jurídicas por tratamiento, retención real, subprocesadores, revisión humana con derecho de oposición, canal profesional, derechos con sus artículos correctos y español de España.
- **Términos y aviso legal.** Revisar que no contradigan la política ni la clasificación, y pasarlos a español de España.
- **Páginas legales en la web.** `/privacidad`, `/terminos` y `/aviso-legal` muestran los Markdown de `docs/legal/`, que siguen siendo la única fuente. Se enlazan desde un pie de página común y desde el formulario de registro.
- **Aceptación en el registro.** Casilla obligatoria ("He leído la política de privacidad y acepto los términos"), validada también en el servidor. Se guarda la fecha y la versión aceptadas.
- **DPIA v1.2 y registro de actividades.** Bases jurídicas, retención real y medidas de transparencia coherentes con lo anterior.

**Fuera de alcance:**

- Borrado automático por plazo de retención. La política dirá la verdad: se conserva hasta que el usuario borra su cuenta. Un job de retención se anota como requisito antes de desplegar.
- Pedir de nuevo la aceptación cuando cambie la versión de la política. Se guarda la versión para poder hacerlo más adelante.
- Pasar a español de España el resto de la interfaz (por ejemplo, "¿No tenés cuenta?"). Solo los textos legales y los que este spec toque.
- Marca de agua estadística en el texto. El art. 50.2 pide marcar "en la medida en que sea técnicamente viable", y no hay un estándar maduro para texto (ver "Decisiones").
- Consentimiento explícito para datos de categoría especial (ver "Decisiones").
- Revisión por un abogado. Se dice explícitamente en la clasificación y en la política.

---

## Diseño

### Clasificación (resumen del documento nuevo)

| Pregunta                                                                      | Respuesta y fundamento                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| ¿Práctica prohibida (art. 5)?                                                 | No. No manipula, no puntúa socialmente, no hace biometría ni reconocimiento de emociones.                                                                                                                                                                                                                                   |
| ¿Alto riesgo por el Anexo III, punto 7 (migración)?                           | No. Todas sus letras se refieren a sistemas usados "por autoridades públicas competentes o en su nombre", o por instituciones de la Unión. Lexia la usan particulares y profesionales privados. La letra c) (ayudar a examinar solicitudes de residencia) es la más cercana, pero exige que quien examina sea la autoridad. |
| ¿Alto riesgo por el Anexo III, punto 5 (servicios esenciales)?                | No. La letra a) exige uso por autoridades públicas o en su nombre. Las letras b) a d) (crédito, seguros, emergencias) no tienen relación con Lexia.                                                                                                                                                                         |
| ¿Hace falta la excepción del art. 6.3?                                        | No: solo se aplica a sistemas que están en el Anexo III, y Lexia no lo está. Se menciona para el caso de reclasificación.                                                                                                                                                                                                   |
| ¿Art. 50.1?                                                                   | Sí: interactúa directamente con personas. Aviso de IA en el primer mensaje de cada conversación y antes del registro.                                                                                                                                                                                                       |
| ¿Art. 50.2?                                                                   | Sí: genera texto sintético con un modelo de uso general y no encaja en las excepciones. Marca legible por máquina en la medida técnicamente viable.                                                                                                                                                                         |
| ¿Art. 50.4 (textos que informan al público sobre asuntos de interés público)? | No: obliga a responsables del despliegue que publican texto, y Lexia responde a consultas individuales sin publicar nada.                                                                                                                                                                                                   |
| ¿Art. 4 (alfabetización en IA)?                                               | Aplica al proveedor. Con el texto del Omnibus ("apoyar el desarrollo"), se cubre con la documentación y con avisos de limitaciones para los usuarios profesionales.                                                                                                                                                         |
| Roles                                                                         | Proveedor: Lexia. Proveedor del modelo de uso general: Anthropic (y OpenAI como respaldo). Responsables del despliegue: los profesionales que usan el canal MCP en su actividad.                                                                                                                                            |

**Se reclasifica si:** una autoridad pública (por ejemplo, una Oficina de Extranjería) usa o licencia Lexia para examinar solicitudes (punto 7.c); Lexia empieza a tomar decisiones con efecto jurídico; o se añade biometría, reconocimiento de emociones o elaboración de perfiles.

### Marca de contenido generado (art. 50.2)

No hay un estándar consolidado para marcar texto. Se marca en los formatos donde una máquina lo puede leer:

| Canal                                                                                    | Marca                                                                                                                                                            |
| ---------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API JSON (`POST …/messages`)                                                             | Campo `aiGenerated: true` en la respuesta del asistente, más la cabecera `X-AI-Generated: true` en la respuesta HTTP.                                            |
| SSE (`…/messages/stream`)                                                                | `aiGenerated: true` en el evento `done`.                                                                                                                         |
| Canal MCP (`/api/mcp/search` y la tool)                                                  | `aiGenerated: true` en la respuesta de la API, y `_meta: { "lexia/aiGenerated": true }` en el resultado de la tool.                                              |
| Web                                                                                      | Cada mensaje del asistente lleva `data-ai-generated="true"`, y el chat incluye `<meta name="ai-generated" content="true">`.                                      |
| Respuestas fijas (bloqueos, presupuesto agotado, rechazo del validator, fuera de ámbito) | Se marcan con `aiGenerated: false`. No son contenido sintético: son textos escritos por una persona. Se distingue según la respuesta haya salido o no de un LLM. |

`compute_eligibility` y los requisitos del procedimiento no se marcan, porque son deterministas y no los genera un modelo.

El campo sale del core. `LexiaCoreResult` gana `aiGenerated: boolean`, que es `true` solo si la respuesta final contiene texto de un LLM. Así la API no tiene que adivinarlo.

### Páginas legales

- `apps/web/app/(legal)/privacidad/page.tsx`, `terminos/page.tsx` y `aviso-legal/page.tsx` leen el Markdown de `docs/legal/` en tiempo de compilación (componente de servidor) y lo renderizan con `react-markdown` + `remark-gfm`, que la web ya usa.
- Pie de página común en el layout raíz con los tres enlaces y el aviso "Lexia es un asistente de IA informativo".
- La portada (`/`) enlaza al registro y muestra el aviso de IA antes de entrar.

### Aceptación en el registro

- Casilla obligatoria en el formulario de registro, con enlaces a `/privacidad` y `/terminos`. No viene marcada por defecto.
- El servidor rechaza el registro si no llega la aceptación (un hook de Better Auth sobre `sign-up/email`). Que la web no lo deje enviar no basta.
- Migración: `users.legal_accepted_at timestamptz` y `users.legal_version text`. La versión sale de una constante compartida (`LEGAL_VERSION = '1.0'`) que coincide con la cabecera de la política.
- La aceptación entra en `GET /api/me/export` (portabilidad).

### Bases jurídicas (política, DPIA y registro alineados)

| Tratamiento                                    | Base                                                                                                  |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Cuenta, expediente, conversaciones, documentos | Ejecución del contrato: los términos aceptados al registrarse (art. 6.1.b).                           |
| Audit log y seguridad                          | Interés legítimo en la seguridad y la trazabilidad (art. 6.1.f), y obligación de seguridad (art. 32). |
| Revisión humana (SPEC 04)                      | Interés legítimo (art. 6.1.f), con derecho de oposición (art. 21) por email.                          |
| Verificación de colegiación (canal MCP)        | Ejecución del contrato con el profesional (art. 6.1.b).                                               |
| Trazas en Langfuse                             | Interés legítimo en la calidad y la depuración (art. 6.1.f). La PII se redacta antes.                 |

---

## Plan de implementación

Rama: `spec-06-clasificacion-ai-act-y-privacidad`. Cada paso es un commit que deja typecheck y tests en verde, y los pasos de código empiezan por el test.

1. **Clasificación.** Verificar en EUR-Lex el texto del art. 50 y del Anexo III, y el Reglamento 2026/1744 (fechas y art. 50.2). Reescribir `ai_act_risk_classification.md` v1.0 y alinear el informe §9, el model card, `defensa.md` y el diseño §9.1. Se comprueba con un `grep` sin coincidencias de "alto riesgo"/"high-risk" afirmados para Lexia ni de "Anexo III, punto 1".
2. **Marca art. 50.2 en el core y la API.** `aiGenerated` en `LexiaCoreResult` (tests: `true` en una respuesta normal; `false` en un bloqueo, en un rechazo del validator y en el presupuesto agotado; sigue siendo `true` si se antepone el bloque de crisis a una respuesta del LLM). Campo y cabecera en las rutas de mensajes, en el evento `done` y en `/api/mcp/search` (tests en `apps/api`). `_meta` en la tool MCP (verificado con typecheck y con el cliente en memoria, como en el SPEC 05).
3. **Aviso de IA.** Test que reproduce el saludo duplicado al crear la conversación y lo corrige. Aviso en la portada y el registro.
4. **Política, términos y aviso legal.** Política v1.0 (contenido de "Bases jurídicas", retención real, Langfuse, revisión humana y oposición, canal profesional, art. 15, AES-256-GCM, español de España). Términos y aviso legal revisados. `LEGAL_VERSION` compartida.
5. **Páginas legales y pie.** Tres páginas, pie común y enlaces. Test de la web, si el paquete tiene tests; si no, typecheck y smoke en el navegador.
6. **Aceptación.** Migración, hook de Better Auth y casilla. Tests de integración en `apps/api`: el registro sin aceptación devuelve 400; con aceptación guarda la fecha y la versión; el export la incluye.
7. **DPIA v1.2 y registro de actividades.** Bases jurídicas, retención real, medidas de transparencia (art. 50) y R10 sin cambios. Quitar las afirmaciones sobre un onboarding que no existe.
8. **Verificación manual.** Smokes en local (ver criterios).

---

## Criterios de aceptación

- [ ] `pnpm typecheck`, `pnpm test` y `pnpm format:check` pasan en la CI.
- [x] Ningún documento de `docs/` dice que Lexia es de alto riesgo, ni cita el "Anexo III, punto 1".
- [x] La clasificación analiza los arts. 5, 6 (con los anexos I y III), 50.1, 50.2, 50.4 y 4, con roles correctos y las fechas del Reglamento 2026/1744 verificadas en EUR-Lex.
- [x] Una respuesta del LLM sale con `aiGenerated: true` en JSON, SSE, MCP y en el HTML; una respuesta fija sale con `aiGenerated: false`.
- [x] Crear una conversación desde la web guarda un solo saludo `AI_DISCLOSURE`.
- [x] `/privacidad`, `/terminos` y `/aviso-legal` muestran el contenido de `docs/legal/` y se enlazan desde todas las páginas.
- [x] El registro sin aceptación devuelve 400 desde la API, aunque se salte la web.
- [x] El registro con aceptación guarda `legal_accepted_at` y `legal_version = '1.0'`, y `GET /api/me/export` los incluye.
- [x] La política, la DPIA y el registro de actividades usan las mismas bases jurídicas y la misma retención, y esa retención coincide con el código.
- [x] La política menciona la revisión humana con el derecho de oposición, el canal profesional y Langfuse, y cita el art. 15 para el acceso.
- [x] Smoke en el navegador: la portada muestra el aviso de IA; el registro no se envía sin la casilla; con la casilla se crea la cuenta; la primera conversación tiene un solo saludo.
- [x] Smoke en el navegador: un mensaje del asistente tiene `data-ai-generated="true"`.

---

## Decisiones

- **"Riesgo limitado" se mantiene como resumen, no como categoría.** El documento dice "no es de alto riesgo; le aplican las obligaciones de transparencia del art. 50", y explica que "riesgo limitado" es la etiqueta habitual para ese caso.
- **Marcar aunque Lexia no esté desplegada.** La obligación nace al introducir el sistema en el mercado. Implementarla ahora cuesta poco y forma parte de la historia de portfolio: el diseño ya cumple.
- **Metadatos, no marca de agua.** La marca de agua estadística en texto no es fiable (se pierde al parafrasear) y no hay un estándar. Los metadatos en la API, en MCP y en el HTML son legibles por máquina y verificables con tests. El documento lo justifica con "en la medida en que sea técnicamente viable" y anota revisarlo cuando la Comisión publique el código de buenas prácticas sobre marcado de contenido generado.
- **Contrato y no consentimiento como base principal.** El servicio no se puede prestar sin tratar la cuenta y las conversaciones. Con el consentimiento como base, retirarlo obligaría a dejar de prestar el servicio, y además el art. 7.4 RGPD impide condicionar un servicio a un consentimiento innecesario. La casilla del registro acepta los términos (contrato) y confirma que se leyó la política. No es una casilla de consentimiento.
- **Sin consentimiento explícito para categorías especiales.** Lexia no pide ni necesita datos del art. 9. Si aparecen de forma incidental en una consulta, el minimizador los reduce y la política pide no incluirlos. Pedir un consentimiento explícito haría pensar que Lexia los trata a propósito. El riesgo residual R3 de la DPIA se mantiene en "bajo-medio".
- **Markdown en `docs/legal/` como única fuente.** La web lo renderiza en lugar de copiarlo, así que el texto que se revisa en el repo es el mismo que se publica.

---

## Riesgos

- **Interpretación legal sin abogado.** El análisis es de un proyecto de portfolio, no un dictamen. El documento lo dice al principio, y cada conclusión cita el artículo en que se apoya para que se pueda contrastar.
- **El texto del Omnibus podría diferir de las fuentes secundarias.** El paso 1 lo verifica en EUR-Lex antes de escribir fechas.
- **Romper el registro.** El hook de aceptación toca el alta de usuarios. Los tests de integración cubren el caso con aceptación y el caso sin ella, y el smoke recorre el registro completo. Lexia no está desplegada, así que no hay usuarios afectados.
