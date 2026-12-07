# SPEC 04 — Revisión humana automática en eligibility

> **Estado:** Implementado
> **Depende de:** SPEC 03 (mergeado en `main`, commit `66db60e`)
> **Fecha:** 2026-12-07
> **Objetivo:** Que el cálculo de elegibilidad cubra todos los plazos del art. 22 CC y deje de dar por buena la residencia irregular, y que un resultado que todavía pueda estar mal llegue a una persona que lo revise, avisando al usuario solo si de verdad pasó.

---

## Por qué existe este spec

El agente de eligibility responde "ya cumples" o "te faltan N años" con un booleano que sale de `computeEligibility` (`packages/core/src/agents/eligibility/tool.ts`). Ese cálculo es una resta de fechas y no ve varios requisitos reales. Hoy `requestHumanReview` solo se dispara a mano desde `POST /api/me/request-review`.

El diseño de alto nivel está en `docs/superpowers/specs/2026-09-26-ccse-chat-and-human-review-design.md` (parte 2). Al releer el código actual aparecen problemas que ese diseño no tenía en cuenta:

1. **Nadie puede ver las solicitudes de revisión.** La tabla `human_review_requests` existe, pero no hay endpoint de admin ni pantalla que la liste. Decirle a un usuario "tu caso fue derivado" sería una promesa que nadie cumple. Para alguien con un trámite con plazos, eso es peor que no derivar: deja de buscar ayuda por su cuenta.
2. **La residencia irregular cuenta como legal.** `computeEligibility` cuenta los años desde la fecha que recibe, sin mirar `residenceStatus`. Una persona de Ecuador en situación irregular desde hace 3 años recibe "ya cumples". Es un falso **sí**, el error más dañino. La ley exige residencia legal, continuada e inmediatamente anterior a la solicitud (art. 22.3 CC).
3. **El cálculo recibe la fecha de llegada, no la del inicio de la residencia legal.** El prompt ya pide "la fecha de obtención de la primera autorización de residencia legal", pero la tool describe su parámetro como "fecha de llegada a España", y el contexto del expediente también. El LLM le pasa la fecha de llegada, que puede ser anterior y adelantar el "ya cumples".
4. **Los regímenes de 1 año no están modelados.** `computeEligibility` solo conoce 10, 5 y 2 años. Los casos de 1 año del art. 22.2 CC (matrimonio con español/a, nacimiento en España, viudedad, etc.) no existen: `specialCase: 'other_special'` está declarado pero nunca se asigna. Alguien casado con una española, con 3 años de residencia, recibe "te faltan 7".
5. **Los apátridas reciben 5 años y el origen sefardí no existe.** El art. 22.1 CC da 5 años solo a quien "haya obtenido la condición de refugiado". El código incluye `apatrida`/`stateless` en ese grupo, pero los apátridas siguen la regla general de 10 años. Las personas de origen sefardí tienen 2 años, pero el cálculo solo lo mira por país, así que nunca se aplica.
6. **El resultado estructurado no sale del agente.** `runEligibilityAgent` devuelve solo texto. El orquestador no sabe qué calculó la tool.
7. **Los años restantes se redondean y las fechas futuras no se controlan.** `yearsElapsed` se calcula con `Math.floor` en años enteros. A alguien de Colombia con 1 año y 11 meses le dice "te falta 1 año", cuando le falta 1 mes. Una fecha futura da `yearsElapsed` negativo y "te faltan 11 años".
8. **El prompt del agente contradice el cálculo.** Dice "SIEMPRE cita el artículo legal aplicable (Art. 22.1 del Código Civil)", lo que es incorrecto para los supuestos de 1 año, que son del 22.2. Habla de "datos de llegada" y de que el país "determina el plazo (2, 5 o 10 años)". Su tabla de 1 año no incluye las letras b) y c). Además dice que una ausencia de "más de 1 año" puede interrumpir el cómputo, mientras que la nota de la tool habla de "6 meses". El Código Civil no fija un límite: los tribunales lo valoran caso por caso.
9. **El canal MCP usa el mismo cálculo y quedaría desfasado.** `apps/mcp/src/tools/computeEligibility.ts` imprime "NO ELEGIBLE — Faltan ? años" cuando `isEligible` es `undefined`, que pasa a ser el caso irregular. No muestra notas nuevas ni preguntas, no acepta la circunstancia especial y describe `stateless` como caso especial.

### Encaje legal

Según `docs/compliance/ai_act_risk_classification.md`, Lexia es informativa y no toma decisiones con efecto jurídico: la que decide es la Administración. Por eso esta revisión **no** es una obligación del art. 22 RGPD (decisiones individuales automatizadas). Es una medida de calidad y de protección del usuario frente a un cálculo incompleto. El spec no debe hacer que Lexia parezca decidir: el aviso habla de "revisar la información", nunca de "resolver tu caso".

---

## Alcance

**Dentro:**

- `computeEligibility` modela los seis regímenes de 1 año del art. 22.2 CC y el origen sefardí (2 años) mediante un parámetro nuevo, `specialCircumstance`, y corrige el plazo de los apátridas (10 años).
- `computeEligibility` deja de decir "cumples" con residencia irregular y devuelve un `reviewReason` cuando el resultado puede estar mal.
- La tool y el contexto del expediente piden la fecha de inicio de la residencia legal. El prompt pide al agente que pregunte por las circunstancias del art. 22.2 cuando el resultado sale negativo y no se conocen.
- `computeEligibility` devuelve la fecha exacta a partir de la cual se cumple el plazo (`eligibleFrom`) y trata una fecha futura como inválida.
- El prompt del agente se alinea con el cálculo (citas, fecha, tabla completa, ausencias).
- El triage manda a `eligibility` la respuesta a la pregunta de seguimiento.
- El canal MCP (`apps/mcp` y `POST /api/mcp/eligibility`) muestra el estado "sin determinar", la pregunta, el motivo de revisión y acepta la circunstancia especial.
- `runEligibilityAgent` expone el resultado de la última llamada a `compute_eligibility`, y el orquestador lo propaga solo si se muestra la respuesta que lo produjo.
- `LexiaCoreInput.conversationId`, pasado desde las dos rutas de mensajes.
- Trigger en `lexiaCore`: crea o actualiza la solicitud de revisión y añade un aviso al final de la respuesta.
- Endpoints de admin para listar, ver y marcar solicitudes.
- Audit log NHI de la derivación y audit log de los accesos de admin.
- Actualizar `docs/compliance/dpia.md` y `records_of_processing.md` con el nuevo tratamiento: una persona del equipo lee la conversación.

**Fuera de alcance:**

- Pantalla web de admin. Los endpoints alcanzan para demostrar y operar el circuito.
- Notificar al usuario cuando se resuelve la revisión (email o mensaje en el chat).
- Guardar las circunstancias del art. 22.2 en el expediente (`cases`). El agente las obtiene de la conversación en cada turno; persistirlas requiere migración y cambios en el formulario.
- Modelar ausencias o conducta cívica: requieren preguntas nuevas en el intake (gaps documentados abajo).
- Revisión de resultados `true` con factores no verificables (ver gaps).
- Unificar los `getCoreDb()` duplicados del core.

---

## Cambios en el cálculo

```ts
// packages/core/src/agents/eligibility/tool.ts
export type SpecialCircumstance =
  | 'born_in_spain' // 22.2.a: nacido/a en territorio español
  | 'option_not_exercised' // 22.2.b: no ejercitó oportunamente la facultad de optar
  | 'spanish_guardianship' // 22.2.c: tutela, curatela, guarda o acogimiento español 2 años seguidos
  | 'married_to_spaniard' // 22.2.d: 1 año casado/a con español/a, sin separación legal o de hecho
  | 'widow_of_spaniard' // 22.2.e: viudo/a de español/a, sin separación al fallecer
  | 'spanish_ancestry' // 22.2.f: nacido/a fuera de España de padre, madre, abuelo o abuela originariamente españoles
  | 'sephardic_origin' // 22.1: origen sefardí (2 años)
  | 'none'; // el usuario confirmó que no se da ninguna

export interface EligibilityInput {
  /* … campos actuales … */
  specialCircumstance?: SpecialCircumstance; // undefined = todavía no se preguntó
}

export interface EligibilityResult {
  /* … campos actuales; specialCase pasa a 'general' | 'iberoamerican' | 'sephardic' | 'refugee' | 'one_year' … */
  eligibleFrom?: string; // YYYY-MM-DD: fecha de inicio + yearsRequired años (calendario, no 365,25 días)
  followUpQuestion?: string; // pregunta fija que el agente debe hacer para completar el cálculo
  reviewReason?: string; // presente si el resultado puede estar mal y conviene revisión humana
}
```

### Plazo

Gana el plazo más corto que corresponda:

| Situación                                                             | Plazo   | `specialCase`   | Base legal                                      |
| --------------------------------------------------------------------- | ------- | --------------- | ----------------------------------------------- |
| `specialCircumstance` de 22.2 (letras a a f)                          | 1 año   | `one_year`      | Art. 22.2.{letra} CC, con el texto del supuesto |
| `sephardic_origin`                                                    | 2 años  | `sephardic`     | Art. 22.1 CC                                    |
| País iberoamericano, Andorra, Filipinas, Guinea Ecuatorial o Portugal | 2 años  | `iberoamerican` | Art. 22.1 CC                                    |
| Refugiado/a (`refugiado`, `refugee`)                                  | 5 años  | `refugee`       | Art. 22.1 CC                                    |
| Resto, **incluidos los apátridas**                                    | 10 años | `general`       | Art. 22.1 CC                                    |

- `apatrida`, `apatridia` y `stateless` salen del grupo de 5 años. Se añade la nota "La condición de apátrida no reduce el plazo: el art. 22.1 CC solo reduce a 5 años el de los refugiados".
- Con una circunstancia de 22.2 se añade la nota "Los requisitos de la circunstancia (por ejemplo, el año de matrimonio sin separación) los declara el usuario y no se comprueban".
- El art. 22.1 habla de "nacionales **de origen**" de esos países. El cálculo no lo distingue (gap documentado).

### Fechas

- `eligibleFrom` = fecha de inicio + `yearsRequired` años de calendario (el 29 de febrero pasa al 28). `isEligible` pasa a ser `hoy >= eligibleFrom`, así que la frontera es exacta al día.
- `yearsElapsed` sigue siendo años completos (para el umbral de 1 año y para mostrar). `yearsRemaining` se mantiene por compatibilidad, pero el agente comunica la fecha: "cumples el plazo el 15/01/2027", no "te falta 1 año".
- Fecha futura o inválida: se trata igual que sin fecha (`isEligible`, `yearsElapsed`, `yearsRemaining` y `eligibleFrom` en `undefined`) y se añade la nota "La fecha indicada no es válida o es posterior a hoy".
- "Hoy" se inyecta como parámetro opcional (`now`) para poder testear fronteras sin depender del reloj.

### Pregunta de seguimiento y revisión

| Caso                                                                                       | `isEligible`   | `followUpQuestion` / `reviewReason`                                                                                                                                                               |
| ------------------------------------------------------------------------------------------ | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Estado irregular (`irregular`, `sin papeles`, `sin autorización`, `sin permiso`, `ilegal`) | `undefined`    | `reviewReason`: "La residencia irregular no computa para el plazo de la nacionalidad (art. 22.3 CC). Hay vías de regularización que conviene revisar con un profesional."                         |
| `false`, `yearsElapsed >= 1` y `specialCircumstance === undefined`                         | `false`        | `followUpQuestion`: la lista fija de los supuestos de 1 año (y el origen sefardí), preguntando si se da alguno. No hay `reviewReason`: el agente está pidiendo el dato que resuelve el caso.      |
| `option_not_exercised`, `spanish_guardianship` o `spanish_ancestry`                        | según el plazo | `reviewReason`: "Este supuesto del art. 22.2 CC tiene requisitos que el cálculo no puede comprobar (plazos de la opción, guarda durante dos años seguidos u origen español de los ascendientes)." |
| Resto (incluido `false` con circunstancia conocida, o con `none`)                          | sin cambios    | —                                                                                                                                                                                                 |

- Con estado irregular, `yearsElapsed` y `yearsRemaining` quedan `undefined`: no se sabe cuántos años de residencia legal hay, y mostrar los años desde la llegada induciría a error. Se añade una nota con el texto del `reviewReason`.
- El umbral `yearsElapsed >= 1` es el mínimo de todos los regímenes. Con menos de 1 año, el "no" es correcto sea cual sea el régimen, y no hace falta preguntar.
- Sin fecha (`isEligible === undefined` por falta de datos) no hay `reviewReason` ni `followUpQuestion`: el agente ya está pidiendo la fecha.
- Matrimonio y viudedad no van a revisión: sus requisitos son declarativos y ya quedan en la nota.
- Los textos de `followUpQuestion` y `reviewReason` los escribe el código, no el LLM.
- `followUpQuestion` enumera los supuestos con viñetas, no con letras (cambio durante la implementación). Con un simulacro CCSE abierto, una respuesta como "la d" iría a la ruta `ccse` y el atajo determinista la registraría como respuesta del examen.

### Tool y prompt

- `compute_eligibility` acepta `specialCircumstance` como `enum` opcional, con la descripción de cada valor. El LLM solo lo rellena si el usuario lo dijo explícitamente; si el usuario dice que no se da ninguno, pasa `none`.
- La descripción de `arrivalDate` pasa a: "Fecha de inicio de la residencia legal en España (primera autorización), en formato YYYY-MM-DD. No es la fecha de llegada." El nombre del parámetro y la columna de la base no cambian. El contexto del expediente dice "fecha de llegada a España (no necesariamente el inicio de la residencia legal)".
- El prompt añade: si la tool devuelve `followUpQuestion`, la respuesta incluye esa pregunta tal cual y no presenta el "no" como definitivo. Cuando el usuario responda, se vuelve a llamar a la tool con la circunstancia. Si devuelve `reviewReason`, la respuesta lo incluye tal cual. Si devuelve `eligibleFrom`, comunica esa fecha.
- Correcciones del prompt actual:
  - Regla 3: "cita la base legal que devuelve la tool (`legalBasis`)", en lugar de "Art. 22.1" fijo.
  - Regla 4: "si no tienes la fecha de inicio de la residencia legal…", no "datos de llegada".
  - Tabla de 1 año: añadir las letras b) y c), con el texto de la referencia legal que el prompt ya incluye.
  - "Procedimiento de cómputo": el plazo depende del país, de la condición de refugiado y de las circunstancias del art. 22.2, no solo del país.
  - Ausencias: "Las ausencias prolongadas o no justificadas pueden romper la continuidad. El Código Civil no fija un límite y se valora caso por caso." La misma redacción en la nota de la tool, que hoy dice "6 meses".

### Triage

La respuesta a la pregunta de seguimiento ("no, ninguno", "sí, estoy casado con una española") es corta y sin contexto, y puede acabar en `normativa` o `out_of_scope`. Es el mismo problema que la letra suelta del CCSE. Se añade al prompt del triage:

- "Si el último mensaje del asistente preguntaba si se da alguno de los supuestos del art. 22.2 y el usuario responde (sí, no, o describe su situación) → eligibility."

El triage ya recibe los dos últimos mensajes como contexto, así que no hace falta pasar estado nuevo. Test en `triage.test.ts` del ejemplo en el prompt.

### Canal MCP

`apps/mcp/src/tools/computeEligibility.ts` y `POST /api/mcp/eligibility` (`apps/api/src/routes/mcp.ts`):

- Aceptan `specialCircumstance` (mismo `enum`, validado en la API; un valor desconocido devuelve 400).
- Resumen con tres estados: "CUMPLE EL PLAZO desde {eligibleFrom}", "NO CUMPLE TODAVÍA — cumple el {eligibleFrom}" y "SIN DETERMINAR" (con `isEligible === undefined`: sin fecha, fecha inválida o residencia irregular).
- Muestran `followUpQuestion` y `reviewReason` después de las notas.
- La descripción de `residenceStatus` pasa a "legal, irregular o refugee" (sin `stateless`) y la de `arrivalDate` pide la fecha de inicio de la residencia legal.
- El MCP no crea solicitudes de revisión: lo usa un profesional, que ya es el revisor.
- El resumen en texto lo arma `formatEligibilitySummary` (core) y la API lo devuelve en `summary`; la tool MCP solo lo muestra (cambio durante la implementación). `apps/mcp` no tiene tests, y añadirle vitest reescribía la resolución de dependencias de Better Auth en el lockfile, así que la lógica vive donde ya hay tests.

---

## Propagación del resultado

- `EligibilityAgentResult.eligibility?: EligibilityResult`: el resultado de la **última** llamada a `compute_eligibility` de ese turno, leído de los `ToolMessage` nuevos (los posteriores a los mensajes de entrada, igual que `collectToolOutputs` en el agente CCSE). Sin llamada, `undefined`.
- `OrchestratorOutput.eligibility?: EligibilityResult`. En `case 'eligibility'` se propaga el resultado del intento que se muestra: el primero si pasa el validator, el reintento si pasa el reintento. Si los dos fallan, la respuesta es `VALIDATOR_REJECTION_RESPONSE` y **no** se propaga nada: el usuario no vio el cálculo, así que no hay nada que corregir.
- `LexiaCoreInput.conversationId?: string`. `messages.ts` lo pasa en las rutas stream y no-stream.

---

## Trigger y aviso

En `runLexiaCore` y `runLexiaCoreStream`, después del output pipeline y antes de emitir:

```ts
const reason = orchestratorResult.eligibility?.reviewReason;
if (reason) {
  const derived = input.conversationId
    ? await upsertEligibilityReview({ userId, conversationId, reason })
    : null;
  finalResult.response += derived ? DERIVED_NOTICE : RECOMMENDATION_NOTICE;
}
```

**Deduplicación** (`upsertEligibilityReview`, en `tools/requestHumanReview.ts`): como mucho una solicitud `pending` por `(userId, conversationId)`.

- Si existe una `pending`, se actualiza su `reason`. El usuario pudo corregir una fecha, y el revisor ve la conversación completa, así que no se pierde información.
- Si la última ya está `in_review` o `resolved`, se crea una nueva. Cambiar la razón de un caso que alguien está revisando sería peor.
- Devuelve el id, o `null` si falló la base. Los errores no rompen la respuesta.
- Registra `request_human_review` en el audit log NHI con la identidad de eligibility y el scope nuevo `write:human_review`.

**Avisos**, después del disclaimer, con texto fijo:

- **Derivado** (el insert o el update funcionaron): "🧑‍⚖️ **Tu consulta quedó registrada para que una persona del equipo de Lexia revise la información.** La revisión no sustituye el asesoramiento de un abogado o gestor de extranjería, que es quien puede valorar tu caso completo."
- **Sin derivar** (no hay `conversationId`, como en el runner de evals o en `scripts/red-team.ts`, o falló la base): "ℹ️ Para confirmar tu situación, consulta con un abogado o gestor de extranjería." No dice "registrada": afirmar una derivación que no existe es peor que no derivar.
- El aviso no repite el motivo: el prompt obliga al agente a incluir `reviewReason` tal cual en la respuesta, y repetirlo dejaría el mismo párrafo dos veces. El motivo completo queda en la solicitud para el revisor.
- Ninguno de los dos textos puede coincidir con `LEGAL_ADVICE_PATTERNS` (test). Se añaden después del pipeline porque, si coincidieran, el detector reemplazaría **toda** la respuesta por el texto genérico y se perdería el cálculo.
- `lexiaCore` emite el texto final una sola vez (SPEC 01), así que el aviso llega en streaming sin cambios en el SSE.

---

## Endpoints de admin

En `apps/api/src/routes/admin.ts`, con `requireAdmin`:

| Endpoint                               | Qué hace                                                                                                         |
| -------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `GET /api/admin/review-requests`       | Lista las solicitudes (por defecto `pending`; `?status=` filtra), con razón, fecha, `userId` y `conversationId`. |
| `GET /api/admin/review-requests/:id`   | Devuelve la solicitud con los mensajes de su conversación, en orden.                                             |
| `PATCH /api/admin/review-requests/:id` | Cambia el estado a `in_review` o `resolved`. `resolved` guarda `reviewedAt`. Otro valor devuelve 400.            |

- Cada `GET :id` y cada `PATCH` escribe en `audit_log` (`actorType: 'user'`, el id del admin, `action: 'review_request_viewed'` o `'review_request_updated'`). Leer la conversación de un usuario es un acceso a datos personales y debe quedar trazado.
- Estados: `pending` → `in_review` → `resolved`. No hace falta migración: `status` ya es `text` y `reviewed_at` ya existe.
- Los mensajes se leen igual que en `GET /api/conversations/:id` (descifrando si hace falta).
- **Datos personales:** los mensajes del usuario se guardan sin redactar en `messages` (solo se cifran los campos del expediente), así que el revisor puede ver DNI, NIE, teléfonos o direcciones si el usuario los escribió. El acceso se limita a la conversación de la solicitud (no hay endpoint que liste conversaciones de un usuario) y la DPIA lo recoge como riesgo con esta mitigación.

---

## Plan de implementación

Rama: `spec-04-revision-humana-eligibility`. Cada paso es un commit que deja typecheck y tests en verde, y empieza por el test.

1. **Plazos y fechas.** `specialCircumstance` con los seis supuestos de 22.2 y el origen sefardí, la prioridad del plazo más corto y los apátridas en 10 años. `eligibleFrom` con años de calendario, `now` inyectable y fecha futura o inválida tratada como sin fecha. Tests unitarios de cada supuesto (plazo, `specialCase` y letra en `legalBasis`), de la prioridad (iberoamericano casado con español/a da 1 año), de apátrida/refugiado, de la frontera al día (un día antes `false`, el día exacto `true`), del 29 de febrero y de la fecha futura.
2. **Seguimiento, revisión y prompt.** Estado irregular, `followUpQuestion` y `reviewReason` en `computeEligibility`. Tool (`enum`, descripción de la fecha), contexto del expediente, correcciones del prompt y nota de ausencias unificada. Ejemplo nuevo en el triage. Tests de la tabla (irregular y sus sinónimos, `false` ≥1 año sin circunstancia, con `none`, con 0 años, sin fecha, supuestos que van a revisión, matrimonio que no va), del prompt (no contiene "Art. 22.1" como cita fija ni "datos de llegada"; la tabla incluye las letras b y c) y del triage.
3. **Canal MCP.** `specialCircumstance` validado en `POST /api/mcp/eligibility`, resumen con tres estados, pregunta y motivo en la tool MCP, descripciones corregidas. Tests en `apps/api/tests/mcp.test.ts` (400 con valor desconocido, campos nuevos en la respuesta) y en `apps/mcp` si tiene tests de la tool.
4. **Propagación.** `eligibility` en `EligibilityAgentResult` (última llamada, ignorando tool outputs del historial) y en `OrchestratorOutput` (solo del intento mostrado). Tests en `eligibility.test.ts` y `orchestrator.test.ts`, incluido el doble rechazo del validator.
5. **Trigger.** `conversationId` en `LexiaCoreInput` y en `messages.ts`. `upsertEligibilityReview` con dedupe y audit NHI (scope nuevo en `agentIdentities.ts`). Avisos en `lexiaCore`. Tests del core con la base mockeada (derivado, sin `conversationId`, fallo de base, sin `reviewReason`, avisos fuera de `LEGAL_ADVICE_PATTERNS`, stream y no-stream) y de integración en `apps/api` para el dedupe contra Postgres.
6. **Admin.** Los tres endpoints con su audit log. Tests de integración en `apps/api`: 403 sin rol admin, listado filtrado, detalle con mensajes, transiciones válidas e inválidas, audit log escrito.
7. **Documentación.** DPIA y registro de actividades: nuevo tratamiento (revisión humana de conversaciones), finalidad, base jurídica (interés legítimo en la calidad y la protección del usuario), quién accede y el riesgo de datos personales sin redactar en los mensajes. Gaps en `docs/informe_capstone.md` (trabajo futuro).
8. **Verificación manual.** Smokes en local (ver criterios).

---

## Criterios de aceptación

- [x] `pnpm typecheck`, `pnpm test` y `pnpm format:check` pasan en la CI (PR #6).
- [x] Cada supuesto de 22.2 da un plazo de 1 año con su letra en `legalBasis`; `sephardic_origin` da 2 años; un apátrida da 10 y un refugiado 5.
- [x] `eligibleFrom` es la fecha de inicio más los años requeridos; un día antes `isEligible` es `false` y ese día es `true`.
- [x] Una fecha futura o inválida no produce años negativos: se trata como sin fecha y añade una nota.
- [x] Con estado irregular, `computeEligibility` no devuelve `isEligible: true` y sí un `reviewReason`.
- [x] `false` con `yearsElapsed >= 1` y sin circunstancia devuelve `followUpQuestion` y no `reviewReason`; con `none`, con 0 años o sin fecha, ninguno de los dos.
- [x] `option_not_exercised`, `spanish_guardianship` y `spanish_ancestry` devuelven `reviewReason`; `married_to_spaniard` no.
- [x] El prompt del agente no fija "Art. 22.1" como cita, pide la fecha de inicio de la residencia legal e incluye las seis letras del art. 22.2; la nota de ausencias es la misma en el prompt y en la tool.
- [x] El canal MCP muestra "SIN DETERMINAR" cuando `isEligible` es `undefined`, y muestra la pregunta y el motivo; un `specialCircumstance` desconocido devuelve 400.
- [x] Si el validator rechaza los dos intentos de eligibility, no se crea ninguna solicitud.
- [x] Dos mensajes con `reviewReason` en la misma conversación dejan una sola solicitud `pending`, con la razón más reciente.
- [x] Si la base falla, la respuesta no dice "registrada" y muestra la recomendación de consultar a un profesional.
- [x] Los avisos no coinciden con `LEGAL_ADVICE_PATTERNS`.
- [x] Los endpoints de admin responden 403 sin rol admin y escriben en `audit_log` al ver o actualizar una solicitud.
- [x] Smoke en el chat: "llegué de Ecuador hace 3 años y estoy en situación irregular, ¿ya puedo pedir la nacionalidad?" no responde "ya cumples" y muestra el aviso de revisión.
- [x] Smoke en el chat: "soy de Marruecos y tengo residencia legal desde hace 3 años" no da el "no" por definitivo y pregunta por los supuestos de 1 año, sin aviso de revisión.
- [x] Smoke en el chat: a continuación, "estoy casado con una española desde hace 2 años" llega a `eligibility` (audit log del triage) y responde que cumple el plazo (1 año, art. 22.2.d CC), sin aviso de revisión.
- [x] Smoke en el chat: "soy de Colombia y tengo residencia legal desde hace 3 años" responde que cumple el plazo y no muestra aviso.
- [x] Smoke en el chat: "soy de Colombia y tengo residencia legal desde hace 1 año y 11 meses" da la fecha en la que cumple (dentro de un mes), no "te falta 1 año".
- [x] Smoke en el chat: "soy apátrida reconocido y tengo residencia legal desde hace 6 años" responde que el plazo es de 10 años.
- [x] Smoke en el chat: "nací en Argentina, mi abuelo era español y tengo residencia legal desde hace 2 años" responde que cumple (1 año, art. 22.2.f CC) y muestra el aviso de revisión.
- [x] Smoke de admin: la solicitud del primer smoke aparece en `GET /api/admin/review-requests`, se ve con sus mensajes y pasa a `resolved`.

---

## Verificación (paso 8)

Smokes por HTTP contra la API local (`smoke04.mjs`, usuario de prueba con rol admin solo en esa instancia): 18/18 comprobaciones OK, después de tres arreglos que los tests unitarios no podían detectar:

1. **El agente no sabía la fecha de hoy.** Convertía "hace 3 años" con su propia idea de la fecha actual y pasaba a la tool una fecha de inicio equivocada (Marruecos con 3 años daba el plazo en 2032 en vez de 2033). Ahora el contexto incluye la fecha de hoy en Madrid, fuera del bloque cacheado del prompt.
2. **El detector de asesoramiento legal reemplazó una respuesta correcta.** En el caso del matrimonio, el agente escribió una fórmula bloqueada (del tipo "podrías solicitar") y el usuario recibió el texto genérico en lugar del cálculo. El prompt ahora lista las fórmulas que el sistema bloquea y propone alternativas informativas.
3. **No se deriva si el detector reemplazó la respuesta.** Es el mismo criterio que el doble rechazo del validator: el usuario no vio el cálculo, así que el aviso "registrada" no tendría sentido.

El agente parafrasea la pregunta de seguimiento en lugar de copiarla tal cual, pero conserva los siete supuestos y los plazos. Se acepta.

Fuera de alcance, para revisar aparte: en el caso irregular, el agente mencionó "arraigo social (3 años)" de memoria; el reglamento de extranjería vigente desde 2025 podría haberlo cambiado. No sale del cálculo, sino del conocimiento del LLM.

---

## Decisiones

- **Sí:** endpoints de admin en este spec. Sin ellos, la derivación es una promesa vacía.
- **No:** pantalla web de admin. Los endpoints cierran el circuito y la pantalla puede venir después.
- **Sí:** arreglar aquí la residencia irregular. Es un falso "sí", y el trigger del diseño original solo cubría falsos "no".
- **Sí:** modelar los regímenes de 1 año con un parámetro de la tool, sin migración. La lista del art. 22.2 es cerrada y el agente puede preguntarla en el chat.
- **Cambio respecto del diseño del 2026-09-26:** un `false` con 1 año o más ya no se deriva. Ese diseño lo derivaba porque el cálculo no conocía los regímenes de 1 año; ahora el agente pregunta, y derivar en ese turno crearía una solicitud justo mientras se pide el dato que resuelve el caso. La revisión queda para lo que el código no puede comprobar: la residencia irregular y los supuestos de 22.2 con requisitos complejos.
- **Sí:** corregir el plazo de los apátridas. El art. 22.1 CC solo reduce a 5 años el de los refugiados.
- **Sí:** `reviewReason` lo calcula `computeEligibility`. La regla vive junto al cálculo que la justifica, y `lexiaCore` solo actúa.
- **Sí:** el aviso dice "registrada para revisar la información", no "derivado tu caso". Lexia no decide sobre el caso de nadie.
- **No:** derivar sin fecha. En ese turno el agente pide el dato y crearía una solicitud por cada pregunta.
- **No:** derivar si el usuario no vio el cálculo (doble rechazo del validator).
- **Sí:** sin `conversationId` (runner de evals, red team), solo la recomendación. Sin conversación, el revisor no tendría nada que leer.
- **No:** crear solicitudes desde el canal MCP. Lo usan profesionales verificados (`requirePat` + `requireProfessional`), que ya son quienes revisan.
- **Sí:** comunicar una fecha (`eligibleFrom`) en lugar de años restantes. Los años enteros engañan justo cuando falta poco, que es cuando más importa.
- **No:** usar el rol `professional` como revisor en este spec. Mandar la conversación de un usuario a un profesional externo exige su consentimiento y otro tratamiento en la DPIA. El revisor es el rol `admin`, es decir, el equipo de Lexia.
- **Para un despliegue real:** el aviso "quedó registrada" necesita un plazo de respuesta y una persona asignada. Lexia no está desplegada y no hay equipo, así que para el portfolio basta con los endpoints. Se anota en el informe como condición previa al despliegue.
- **Sí:** trazar cada acceso de admin a una conversación. Es un acceso a datos personales.

---

## Gaps aceptados (documentar, no resolver)

- **`true` con factores no verificables.** Ausencias prolongadas, buena conducta cívica e integración (art. 22.4 CC) no entran en el cálculo, así que un "ya cumples" puede estar mal y no se revisa. Resolverlo requiere preguntas nuevas en el intake.
- **Circunstancias declaradas.** Los supuestos de 22.2 y el origen sefardí los declara el usuario en el chat y no se comprueban. Tampoco se guardan en el expediente: si el usuario abre otra conversación, el agente vuelve a preguntar.
- **"Nacionales de origen".** El plazo de 2 años es para nacionales de origen de esos países. Quien obtuvo esa nacionalidad por naturalización no tiene derecho a él, pero el cálculo no lo distingue.
- **El usuario no responde la pregunta de seguimiento.** El "no" queda sin revisión. La respuesta ya lista los supuestos de 1 año, así que el usuario tiene la información para reconocerse en uno.
- **Fecha de inicio de la residencia legal.** Si el usuario da la fecha de llegada aunque se le pida la de la residencia legal, el cálculo sigue sobrestimando. El prompt y la tool la piden explícitamente, pero no se puede verificar.

---

## Riesgos

| Riesgo                                                                                         | Mitigación                                                                                                                                                                                                                |
| ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| El LLM no llama a `compute_eligibility` y responde de memoria                                  | Sin llamada no hay `reviewReason` ni aviso. El prompt ya obliga a usar la tool; smoke de los 3 casos.                                                                                                                     |
| El LLM rellena `specialCircumstance` sin que el usuario lo haya dicho (un falso "sí" de 1 año) | La descripción del parámetro y el prompt exigen que lo diga el usuario explícitamente. La respuesta muestra el supuesto aplicado y su letra, así que el usuario ve si no es su caso. Smoke de la pregunta de seguimiento. |
| El LLM pasa un estado distinto de los esperados ("sin papeles", "ilegal")                      | Lista de sinónimos normalizada en minúsculas y tests con variantes.                                                                                                                                                       |
| Un aviso dispara `legalAdviceDetector` en un cambio futuro del orden del pipeline              | Test de que los avisos no coinciden con los patrones.                                                                                                                                                                     |
| El admin lee conversaciones sin control                                                        | Audit log de cada acceso y DPIA actualizada.                                                                                                                                                                              |
| La respuesta a la pregunta de seguimiento va a otra ruta                                       | Ejemplo en el prompt del triage, test y smoke con el audit log del triage.                                                                                                                                                |
| El agente comunica "te falta 1 año" aunque la tool devuelva `eligibleFrom`                     | Regla en el prompt y smoke del caso de 1 año y 11 meses.                                                                                                                                                                  |
| Muchas solicitudes duplicadas                                                                  | Dedupe por `(userId, conversationId)` mientras esté `pending`.                                                                                                                                                            |
