# SPEC 16 — Que la API arranque en producción

> **Estado:** En revisión (2026-12-24)
> **Objetivo:** Que la API arranque con `NODE_ENV=production` y la configuración del compose.

## Por qué existe este spec

- El compose no pasa `PII_ENCRYPTION_KEY` ni `FIELD_ENCRYPTION_SALT`, y sin ellas la API se detiene al arrancar.
- `pnpm start` ejecuta `node dist/index.js`, que falla con `ERR_MODULE_NOT_FOUND`: `@lexia/core` y `@lexia/db` exportan `.ts`.
- El compose define `LANGFUSE_BASE_URL`, pero el código lee `LANGFUSE_BASEURL`: no llegaría ninguna traza. Tampoco pasa `LANGFUSE_DATABASE_URL`, así que borrar una cuenta no borraría sus trazas (SPEC 07).

## Alcance

1. Añadir esas variables al servicio `api`, con un test que lo comprueba.
2. `start` ejecuta el código con `tsx`, que pasa a ser dependencia de producción.
3. Documentar `--env-file .env.production`: Compose solo lee `.env` por su cuenta.

**Fuera:** compilar `core` y `db` a JavaScript.

## Criterios de aceptación

- [x] El test de variables pasa.
- [x] `pnpm --filter @lexia/api start` responde en `/health` con `NODE_ENV=production`.
