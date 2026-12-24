# SPEC 22 — Historial de simulacros y práctica de errores

> **Estado:** En revisión (2026-12-24)
> **Depende de:** SPEC 21 (rama `spec-21-banco-ccse`)
> **Objetivo:** Que cada persona vea sus simulacros anteriores, qué falló, y pueda practicar solo eso.

## Por qué existe este spec

Los intentos ya se guardan por usuario, pero ninguna pantalla los muestra. Además, un intento guarda el número de la opción elegida y no el texto: si el banco cambia (SPEC 21), el historial mostraría una respuesta que la persona no dio.

## Alcance

1. **Copia de la pregunta en cada intento** (texto, opciones, respuesta correcta, categoría y fuente). La corrección y el historial leen la copia.
2. **"Mis simulacros"** (`/quiz/historial`): los 50 últimos intentos terminados.
3. **Detalle** (`/quiz/historial/[id]`): todas las preguntas, con la opción de ver solo los errores.
4. **"Practicar mis errores":** hasta 10 preguntas falladas. Una pregunta sale tras dos aciertos seguidos, en simulacros o prácticas, y vuelve si se falla otra vez. Solo se usan preguntas aprobadas para el año del banco.

**Fuera:** progreso por tarea, límite de tiempo y práctica de errores en el chat.

## Decisiones

- Un intento abierto no tiene detalle: mostraría las respuestas correctas. Responde 404, igual que uno ajeno.
- La práctica no se aprueba ni se suspende.
- Las respuestas dadas en el chat también cuentan para los errores.

## Al desplegar

La migración `0012` está editada a mano: copia las preguntas a los intentos que ya existen antes de hacer obligatorias las columnas. En esos intentos se guarda el texto actual del banco, no el que se mostró: **hay que migrar antes de cargar el banco nuevo** (`pnpm ccse:seed`).

## Privacidad

No hay datos personales nuevos: la política ya recoge "preguntas, respuestas y resultado", que se conservan hasta borrar la cuenta. `GET /api/me/export` no incluye los simulacros, como dice la política; conviene añadirlos en otro spec.

## Criterios de aceptación

- [x] Una persona no puede ver los intentos de otra.
- [x] El detalle no cambia aunque cambie el banco.
- [x] Una pregunta fallada sale de la práctica tras dos aciertos seguidos.
- [x] La migración conserva los intentos existentes.
