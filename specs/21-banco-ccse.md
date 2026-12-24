# SPEC 21 — Banco de preguntas CCSE revisado y con año

> **Estado:** En revisión (2026-12-24)
> **Depende de:** SPEC 03
> **Objetivo:** Que el simulacro se parezca al examen real, use solo preguntas revisadas por una persona y se pueda actualizar cada año sin rehacerlo.

## Por qué existe este spec

- Son 50 preguntas y cada simulacro usa 25: se repiten enseguida. Ninguna está revisada (`verifiedByHuman: false`) y se muestran igual.
- Tienen cuatro opciones. El examen real tiene tres, o verdadero y falso en la tarea 2.
- Se eligen al azar, sin el reparto del examen: 10, 3, 2, 3 y 7 preguntas por tarea.
- Cargar el seed dos veces duplica el banco.

## Alcance

1. **Banco de 150 preguntas** en `packages/db/seeds/ccse/questions.json`: 60, 18, 12, 18 y 42 por tarea, las mismas proporciones que el manual de 2027 (120, 36, 24, 36 y 84). Las 50 anteriores se adaptan y se añaden 100. Son de práctica: no se copiaron del manual.
2. **Año de revisión** (`reviewedFor`). El simulacro solo usa las aprobadas para `CCSE_BANK_YEAR`. Si hay menos de 25, no se ofrece.
3. **`pnpm ccse:review`**: muestra cada pregunta con su respuesta y su fuente, y guarda la decisión.
4. **`pnpm ccse:seed`** se puede repetir: crea, actualiza y retira, sin borrar filas que usen los simulacros guardados.
5. **Reparto por tarea** en la página y en el chat.
6. Aviso en `/quiz`: las preguntas son de práctica, no las oficiales.

**Fuera:** pantalla de administración, explicaciones y mapas de la tarea 3.

## Cómo se comprobaron las fuentes

Las preguntas nuevas que citan la Constitución se contrastaron con el texto consolidado (última actualización: 20/05/2026). También los artículos citados del Estatuto de los Trabajadores, la Ley Orgánica de Educación, la Ley 7/1985, la Ley Orgánica 4/2015, la Ley Orgánica 4/2000 y la Ley 20/2011. **No se contrastaron** con el texto las demás normas ni las que citan el temario: hay que mirarlas con más cuidado en la revisión.

## Revisión anual (diciembre)

1. Descargar el manual nuevo del Instituto Cervantes.
2. Subir `CCSE_BANK_YEAR` en `packages/db/src/ccseBank.ts`.
3. En `questions.json`, pasar `reviewedFor` al año nuevo en las que tienen `"changes": false`.
4. Corregir o quitar las que tienen `"changes": true` y aprobarlas con `pnpm ccse:review`.
5. Desplegar y ejecutar `pnpm ccse:seed`.

Si un dato cambia a mitad de año, se corrige la pregunta, se pone `reviewedFor` en `null`, se revisa y se vuelve a cargar.

## Al desplegar

- Hay una migración: columnas `slug`, `exam_task` y `valid_year`.
- **El simulacro queda no disponible** hasta que haya 25 preguntas aprobadas y cargadas.
- `PATCH /api/admin/ccse/questions/:id` sirve para retirar una pregunta con urgencia, pero la siguiente carga aplica lo que diga el archivo.

## Criterios de aceptación

- [x] Un simulacro de 25 tiene 10, 3, 2, 3 y 7 preguntas por tarea.
- [x] Una pregunta sin aprobar no aparece.
- [x] Cargar dos veces no duplica.
- [ ] Una persona revisó las 150 contra el manual de 2027.
