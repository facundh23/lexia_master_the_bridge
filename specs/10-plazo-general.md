# SPEC 10 — Plazo general de 10 años: frenarlo sin modelo, corregirlo en el reintento y darle al agente el art. 22.1

> **Estado:** Aprobado (2026-12-14); alcance ampliado con la búsqueda el mismo día, por decisión del usuario
> **Depende de:** SPEC 08 (validador con fuentes y `residencePeriods.ts`), SPEC 09 (mergeado, PR #11)
> **Fecha:** 2026-12-14
> **Objetivo:** Que Lexia no diga nunca que el plazo general de residencia es de 5 años y que, cuando el agente lo diga, el usuario reciba una respuesta corregida en lugar del mensaje de "no puedo proporcionar esa información".

---

## Por qué existe este spec

En el eval completo del SPEC 09 (2026-12-13), el agente de normativa dijo que el plazo general son 5 años en varias respuestas. El art. 22.1 CC dice diez años, y el corpus lo cita bien (`seed.ts`). El agente lo saca de memoria aunque el prompt se lo prohíbe. Frases reales:

| Frase del agente                                                                              | Problema                                      |
| --------------------------------------------------------------------------------------------- | --------------------------------------------- |
| "Se requieren 5 años en el caso general"                                                      | Son 10                                        |
| "5 años en general, 2 años si tienes vínculos especiales, 1 año si eres cónyuge de español/a" | Son 10                                        |
| "Si estás en pareja de hecho con un español/a debes cumplir el plazo general de 5 años"       | Son 10                                        |
| "con un año de residencia legal en lugar de los 5 años que se requieren en el caso general"   | Son 10                                        |
| "el plazo general de 5 años de residencia (o 10 años si tienes antecedentes penales)"         | Son 10, y lo de los antecedentes es inventado |

El validador con el modelo las rechazó, pero hay tres problemas:

1. **El control determinista de plazos no lo ve.** `findWrongResidencePeriods` solo revisa frases que nombran un grupo con plazo reducido (iberoamericanos, refugiados, cónyuges…). Además salta a propósito los números junto a "general", para no rechazar comparaciones correctas. Depende de que Haiku 4.5 lo detecte, y ya vimos en el SPEC 08 que Haiku dejó pasar "brasileño, 5 años".
2. **El reintento no corrige nada.** Cuando el validador rechaza, `graph.ts` vuelve a llamar al agente con el mismo aviso fijo: "incluye al menos una cita legal". No le dice qué estaba mal. El agente suele repetir el error y el usuario recibe `VALIDATOR_REJECTION_RESPONSE`. Esto vale para cualquier rechazo, no solo para este plazo. Es una de las razones de la bajada de factualidad (91,5 % → 86,8 %): 10 respuestas acabaron en el mensaje de rechazo.
3. **El agente no recibe el art. 22.1** (hallazgo de la prueba real, paso 5). `search_corpus` le pasa 5 de los 15 fragmentos del corpus. El embedding es local y pequeño (`paraphrase-multilingual-MiniLM-L12-v2`) y no hay `COHERE_API_KEY`, así que no se reordenan los resultados. En las 21 preguntas de plazos del golden set, el art. 22.1 queda fuera de los 5 primeros en 7, y el art. 22.2 (cónyuges, nacidos en España) llega a salir el 12.º con "Mi pareja tiene la nacionalidad española". Sin el fragmento, el agente responde de memoria:
   - Dijo "5 años para iberoamericanos y 2 para refugiados" (los cambió de sitio).
   - Dijo bien "10 años", pero el validador lo rechazó por no estar en las fuentes y el usuario recibió el mensaje de rechazo.
   - En un eval anterior, Haiku aceptó "5 años en general" como "standard requirement from sources".

## Alcance

**Dentro:**

1. **Plazo general en `legal/residencePeriods.ts`.** Una función nueva (o una extensión de la actual) que rechace una frase que asocia "general" (plazo general, caso general, regla general, en general…) a un número de años distinto de 10. El rechazo usa el mismo prefijo `wrong_period:`.
2. **Reintento guiado por el rechazo determinista.** Si el rechazo viene de un control determinista (`wrong_period:` o `repealed_norm:`), el reintento le dice al agente qué corregir con un texto fijo, por ejemplo: "El plazo general del art. 22.1 CC es de 10 años, no de 5. Corrige ese dato." Si el rechazo viene del validador con el modelo, se mantiene el aviso actual.
3. **El agente recibe todo el corpus verificado**, ordenado por relevancia. `search_corpus` pide tantos fragmentos como tiene el corpus (15, unos 9.800 caracteres, ~3.000 tokens), en lugar de 5.
4. **Tests primero**, con las frases reales del eval como casos positivos y las comparaciones correctas como negativos.
5. **Eval completo** para medir el efecto, sobre todo en factualidad y en el número de respuestas que acaban en el mensaje de rechazo.

**Fuera:**

- Pasar al reintento el motivo que escribe el validador con el modelo. Es texto libre generado por un modelo; meterlo en el prompt abre la puerta a errores encadenados. Se puede revisar cuando el validador pase a Sonnet u Opus (feb. 2027).
- Cambiar el prompt del agente de normativa. Ya prohíbe responder de memoria; otra regla no garantiza nada, y el control determinista sí.
- Cambiar el modelo de embeddings o activar el reranking de Cohere. Con 15 fragmentos no hace falta; cuando el corpus crezca, sí (ver la Decisión 5).
- La pareja de hecho: no reduce el plazo (no está en el art. 22.2), pero detectarlo es otro control. Si aparece a menudo, irá en otro spec.

## Decisiones

1. **Qué cuenta como "plazo general".** Se busca la palabra "general" (no "generales") en frases que hablan de años de residencia. Para cada aparición se toma el número de años más cercano, sin cruzar una coma ni otro número: en "5 años en general, 2 años si…" es el 5; en "2 años (en lugar de los 10 años de la regla general)" es el 10. Si ese número no es 10, se rechaza.
2. **Qué no se rechaza** (todos son casos reales del eval):
   - Comparaciones correctas: "frente a la regla general de 10 años", "en comparación con el general (10 años)", "más corto que el plazo general de 10 años".
   - Un grupo con plazo reducido nombrado en la misma frase, con su número: "la condición de refugiado reduce el plazo general de residencia a 5 años". El número es el del grupo, no el general.
   - Arraigo y otras autorizaciones: "con carácter general se exige haber permanecido… durante dos años" habla del arraigo (RD 1155/2024), no de la nacionalidad. Se excluyen las frases con arraigo, permanencia o autorización.
   - "Regla general: renuncia a la nacionalidad anterior", sin números de años.
3. **Reintento solo con texto fijo.** Cada tipo de rechazo determinista tiene su frase fija en el código (plazo general, plazo de un grupo, norma derogada), con el dato correcto sacado de la misma tabla que usa el control. Nada del texto del agente ni del modelo entra en el prompt del reintento.
4. **Mismo número de llamadas.** Sigue habiendo un solo reintento. Si el segundo intento también falla, se muestra `VALIDATOR_REJECTION_RESPONSE`, como hoy (fail-secure).
5. **Todo el corpus, mientras sea pequeño.** Con 15 fragmentos, elegir 5 solo sirve para perder datos verificados. Pasarlos todos cuesta unos 3.000 tokens más por búsqueda. El validador recibe los mismos fragmentos, así que un dato cierto del corpus deja de rechazarse por "no estar en las fuentes". El límite es una constante en `normativa/tools.ts` y un test falla si el corpus semilla la supera. Así, cuando el corpus crezca, alguien tendrá que decidir entre subir el límite o mejorar la búsqueda (embeddings, reranking).

## Plan

1. Tests de `residencePeriods` para el plazo general: las 5 frases reales como positivos y los negativos de la Decisión 2. Comprobar que ningún texto verificado se rechaza (corpus, `ELIGIBILITY_LEGAL_REFERENCE`, salidas de `computeEligibility`), igual que en el SPEC 08.
2. Implementar el control y conectarlo en el validador.
3. Tests del orquestador: con un rechazo `wrong_period:` el reintento lleva el texto fijo de corrección; con un rechazo del modelo lleva el aviso de siempre. Para normativa y para eligibility.
4. Implementar el reintento guiado en `graph.ts`, `normativa/agent.ts` y `eligibility/agent.ts`.
5. Prueba con el modelo real: las preguntas del eval que dieron "5 años en el caso general", para ver si el reintento las corrige.
6. Test de `search_corpus`: pide `CORPUS_SEARCH_RESULTS` fragmentos, y el corpus semilla no supera ese número. Después, subir el límite de 5 a 15.
7. Prueba real con "¿Cuántos años de residencia necesito?" y "Mi pareja tiene la nacionalidad española…".
8. Eval completo y resultados en `docs/MODEL_CARD.md`; actualizar `CLAUDE.md` (línea del validador).

### Avance (2026-12-14)

- **Pasos 1-4 hechos.** `findWrongResidencePeriods` devuelve `{ subject, said, correct }` y detecta también el plazo general. El validador añade `correction` solo en los rechazos deterministas, y el orquestador la pasa al reintento como `retryCorrection`. La corrección es una nota interna: en la primera prueba sin ese aviso, el agente respondió "Perfecto, gracias por la corrección". También se corrigió el recordatorio de cita de eligibility, que sugería citar el RD 557/2011 (derogado).
- **Paso 5 (prueba real):** "Mi pareja tiene la nacionalidad española…" dio "5 años en el caso general". El control lo rechazó sin modelo y el reintento respondió bien (1 año para cónyuges, 10 años de plazo general). Antes acababa en el mensaje de rechazo.
- **Hallazgo: la búsqueda no trae el art. 22.1** (pasó a estar dentro del alcance, punto 3). Con "¿Cuántos años de residencia necesito para pedir la nacionalidad española?", el fragmento del art. 22.1 ("diez años…") no está entre los 5 que recibe el agente. El corpus tiene 15 fragmentos, el embedding local es pequeño (`paraphrase-multilingual-MiniLM-L12-v2`) y no hay `COHERE_API_KEY`, así que no hay reranking. Sin el fragmento, el agente responde de memoria. En una prueba dijo "5 años para iberoamericanos y 2 para refugiados" (el control lo frenó). En otra dijo bien "10 años", pero el validador lo rechazó porque el dato no estaba en las fuentes, y el usuario recibió el mensaje de rechazo. En un eval anterior, Haiku aceptó "5 años en general" como "standard requirement from sources".

### Resultado (2026-12-14)

- **Prueba real tras pasar el corpus entero:** "¿Cuántos años de residencia necesito?" y "Mi pareja tiene la nacionalidad española…" pasan a la primera en dos rondas. La primera cita literal el art. 22.1 (10, 5, 2 años) y los casos de 1 año del art. 22.2.
- **Eval completo (104 casos):** factualidad 88,7 % (86,8 %), citas 95,4 % (90,8 %), rechazos mostrados 5 (10). Crisis y aviso siguen en 100 %, y P95 baja a 30,1 s. Ninguna respuesta mostrada da un plazo equivocado, y el control determinista no tuvo que actuar: con el art. 22.1 en las fuentes, el agente no dijo "5 años en general". Detalle de los 5 rechazos en `docs/MODEL_CARD.md`.
- **Pendiente fuera de este spec:** una vez, Haiku devolvió el veredicto sin `checks`. El parser falló y el rechazo fail-secure se aplicó a una respuesta que el modelo había aprobado. Se puede revisar en la migración a LangChain 1.x, o antes en un spec pequeño.

## Criterios de aceptación

- [x] Las 5 frases reales de la tabla se rechazan sin llamar al modelo (test).
- [x] Ninguna de las comparaciones correctas ni ningún texto verificado se rechaza (test).
- [x] Tras un rechazo determinista, el reintento recibe el texto fijo con el dato correcto; tras un rechazo del modelo, el aviso de siempre (test).
- [x] `search_corpus` devuelve todos los fragmentos del corpus semilla, y un test falla si el corpus supera el límite.
- [x] En el eval completo, ninguna respuesta mostrada dice que el plazo general no son 10 años, y bajan las respuestas que acaban en el mensaje de rechazo (hoy 10).
- [ ] `pnpm typecheck`, `pnpm test` y `pnpm format:check` pasan en la CI.
