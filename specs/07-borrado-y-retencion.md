# SPEC 07 — Borrado completo de la cuenta y plazos de retención

> **Estado:** Implementado
> **Depende de:** SPEC 06 (mergeado en `main`, commit `96c6312`)
> **Fecha:** 2026-12-08
> **Objetivo:** Cerrar el riesgo R11 de la DPIA. Al borrar la cuenta se borran también los datos que viven fuera de PostgreSQL, y los datos que se conservan por seguridad o calidad tienen un plazo que el código aplica de verdad.

---

## Por qué existe este spec

La DPIA v1.2 (riesgo R11) y la política de privacidad v1.0 dicen la verdad, pero lo que describen es una carencia:

- `DELETE /api/me/account` (`apps/api/src/routes/me.ts`) solo borra la fila de `users`. El borrado en cascada se lleva el resto de PostgreSQL, pero **los archivos subidos siguen en MinIO** bajo la clave `<userId>/<uuid>.<ext>`. La fila de `documents` desaparece, así que el archivo queda huérfano y nadie lo puede encontrar ni borrar desde la aplicación.
- **Las trazas de Langfuse** (`packages/core/src/observability/langfuse.ts`) llevan el `userId` y el texto ya redactado de la consulta y la respuesta. No se borran nunca. La retención automática de Langfuse solo existe en la edición Enterprise, y la API de borrado de trazas no existe en la v2 que usamos (comprobado en el paso 1: `DELETE /api/public/traces` devuelve 405 en la 2.95.11).
- **El audit log** (`audit_log`) no tiene plazo. Crece para siempre.
- **Las sesiones caducadas** y los **tokens de verificación caducados** se quedan en la base de datos. Las sesiones guardan IP y user-agent.
- **Chroma**: hoy ningún código indexa los documentos de usuario (se quedan en `pending`), así que no contiene datos de usuarios. `retrieve.ts` ya filtra por `userId`, así que en cuanto alguien añada la indexación habrá vectores de usuario sin borrar.

El art. 17 RGPD exige borrar sin dilación indebida, y el art. 5.1.e exige no conservar más tiempo del necesario. R11 es el único riesgo de la DPIA que sigue en "medio" por algo que se arregla con código.

## Alcance

**Dentro:**

1. Borrado de cuenta completo: PostgreSQL, objetos de MinIO con el prefijo `<userId>/`, vectores de Chroma con `userId` y trazas de Langfuse con `userId`.
2. Si un almacén externo falla durante el borrado, la cuenta se borra igual y lo pendiente queda en una cola que se reintenta.
3. Purga diaria por plazo: audit log, trazas de Langfuse, sesiones y verificaciones caducadas.
4. Worker programado (`apps/api/src/workers/retentionWorker.ts`) que ejecuta la purga y los reintentos.
5. Política de privacidad v1.1, DPIA v1.3 y registro de actividades v1.1 con los plazos reales; R11 pasa a bajo.

**Fuera:**

- Borrar un documento suelto (no existe ruta para ello; es otra funcionalidad).
- Indexar los documentos de usuario en Chroma.
- Borrar cuentas inactivas: la política dice "hasta que borres la cuenta" y no cambia.
- Copias de seguridad: no hay backups configurados en local; el runbook de recuperación se revisa cuando se despliegue.

## Diseño

### Plazos

| Dato                                 | Plazo                                 | Motivo                                                                     |
| ------------------------------------ | ------------------------------------- | -------------------------------------------------------------------------- |
| Audit log                            | 1 año desde el evento                 | Detectar e investigar incidentes (art. 32); el plazo que ya citaba la v0.1 |
| Trazas de Langfuse                   | 90 días desde la traza                | Depurar y medir calidad sobre datos recientes; más tiempo no aporta        |
| Sesiones caducadas                   | Se borran al día siguiente de caducar | Guardan IP y user-agent; una sesión caducada no sirve para nada            |
| Verificaciones caducadas             | Se borran al día siguiente de caducar | Tokens de un solo uso                                                      |
| Resto (cuenta, conversaciones, etc.) | Hasta borrar la cuenta (sin cambios)  | Ejecución del contrato                                                     |

Los plazos viven en una constante (`RETENTION` en `apps/api/src/privacy/retention.ts`) y la política cita los mismos números. Un test comprueba que coinciden, como ya se hace con `LEGAL_VERSION`.

El audit log se conserva tras borrar la cuenta hasta cumplir el año: su `actor_id` ya no apunta a ningún usuario y no guarda el texto de las consultas. Es la única excepción, y la política la explica.

### Borrado de cuenta

Nuevo módulo `apps/api/src/privacy/erasure.ts`:

```ts
interface ExternalStores {
  deleteUploads(userId: string): Promise<void>; // MinIO: listObjects(prefix) + removeObjects
  deleteVectors(userId: string): Promise<void>; // Chroma: collection.delete({ where: { userId } })
  deleteTraces(userId: string): Promise<void>; // Langfuse: SQL en su base de datos (ver abajo)
}

eraseAccount(userId, stores): Promise<{ pending: string[] }>;
```

Orden:

1. Borra la fila de `users` en PostgreSQL (la cascada hace el resto). Si esto falla, la petición falla y no se toca nada más.
2. Llama a los tres almacenes externos por separado. Si uno falla, se inserta una fila en la tabla nueva `pending_erasures` (`user_id`, `store`, `attempts`, `last_error`, `created_at`) y se sigue con los demás.
3. Escribe en el audit log `account.deleted` con la lista de almacenes pendientes (sin datos personales).

`DELETE /api/me/account` responde 204 en cuanto PostgreSQL ha borrado la cuenta, aunque quede algo pendiente: la persona ya no puede entrar y el resto se completa en el siguiente pase del worker. `user_id` en `pending_erasures` no tiene clave foránea, porque el usuario ya no existe.

Los clientes reales se construyen en `apps/api/src/privacy/stores.ts`. Los tests los sustituyen por dobles, como ya se hace con el LLM.

### Purga por plazo

`apps/api/src/privacy/retention.ts` exporta `runRetention(now, stores)`, que:

1. Borra filas de `audit_log` con `created_at < now - 1 año`.
2. Borra `sessions` y `verifications` con `expires_at < now - 1 día`.
3. Borra en Langfuse las trazas anteriores a `now - 90 días` (misma transacción que el borrado por usuario).
4. Reintenta las filas de `pending_erasures`: si el almacén responde, borra la fila; si no, suma un intento y guarda el error. Al quinto fallo escribe `erasure.stuck` en el audit log para que un admin lo mire.
5. Devuelve los recuentos, y el worker los registra en el log.

Cada paso es independiente: si Langfuse está caído, la purga de PostgreSQL se hace igual.

### Worker

`apps/api/src/workers/retentionWorker.ts`, igual que `scripts/reminder-worker.ts`: `node-cron` a las 03:00 todos los días y una ejecución al arrancar; con `--once` ejecuta una vez y termina. Vive en `apps/api` y no en `scripts/` porque `node-cron` y los clientes ya son dependencias de la API. Script nuevo: `pnpm retention`.

### Borrado en Langfuse v2

Langfuse v2 guarda las trazas en su propio PostgreSQL. `observations`, `scores`, `trace_media`, `observation_media` y `dataset_run_items` apuntan a `traces` por `trace_id`, pero sin clave foránea, así que no hay cascada. El borrado es una transacción que, siempre dentro del proyecto de la app, que se obtiene de la tabla `api_keys` a partir de `LANGFUSE_PUBLIC_KEY` (si la clave no existe, falla y el borrado queda pendiente; un id fijo podría borrar cero trazas sin avisar):

1. Selecciona los ids de las trazas afectadas (por `user_id`, o por `timestamp < corte`).
2. Borra las filas de esas cinco tablas con esos `trace_id`.
3. Borra las trazas.

La conexión es una variable nueva, `LANGFUSE_DATABASE_URL`. En `docker-compose.dev.yml` la base de datos de Langfuse se publica solo en `127.0.0.1:5433`.

Todo esto vive en una sola función de `stores.ts`. Si Langfuse se actualiza a una versión con API de borrado, se cambia esa función y nada más.

### Langfuse sin configurar

Si falta `LANGFUSE_DATABASE_URL`, `deleteTraces` y la purga de trazas no hacen nada y no cuentan como fallo: no hay trazas que borrar.

## Plan de implementación

1. ~~**Comprobar Langfuse v2.**~~ Hecho: el borrado por API no existe en la 2.95.11 (405). Se borra en su base de datos (ver Decisiones).
2. **Tabla `pending_erasures`.** Esquema y migración.
3. **Borrado de cuenta.** Tests primero en `apps/api` (Postgres real, almacenes dobles): borra la cuenta y llama a los tres almacenes con su `userId`; si uno falla responde 204 y deja una fila pendiente; si PostgreSQL falla no llama a ninguno; audita `account.deleted`. Luego `erasure.ts`, `stores.ts` y la ruta.
4. **Purga.** Tests primero: borra audit log de hace más de un año y conserva el de ayer; borra sesiones y verificaciones caducadas y conserva las vigentes; borra trazas antiguas y sus observaciones y puntuaciones, sin tocar otro proyecto ni las recientes; reintenta pendientes y audita `erasure.stuck` al quinto fallo; un almacén caído no para el resto. Luego `retention.ts`.
5. **Worker.** `apps/api/src/workers/retentionWorker.ts` y el script `pnpm retention`.
6. **Prueba real.** Con los contenedores: crear una cuenta, subir un archivo, generar una traza en el chat, borrar la cuenta y comprobar en MinIO y en Langfuse que no queda nada. Parar MinIO, repetir y comprobar que la fila pendiente se resuelve al ejecutar el worker con MinIO levantado.
7. **Documentos.** Política v1.1 (plazos y borrado completo), DPIA v1.3 (R11 a bajo, nota de versión), registro de actividades v1.1, test de coherencia de plazos.

## Criterios de aceptación

- [x] `pnpm typecheck`, `pnpm test` y `pnpm format:check` pasan en la CI.
- [x] Al borrar la cuenta no queda en MinIO ningún objeto con el prefijo `<userId>/`, ni en Langfuse ninguna traza con su `userId` (comprobado en la prueba real).
- [x] Si un almacén externo falla, la cuenta se borra igual (204), queda una fila en `pending_erasures` y el worker la resuelve cuando el almacén vuelve.
- [x] La purga borra el audit log de más de un año, las trazas de más de 90 días y las sesiones y verificaciones caducadas, y conserva lo demás.
- [x] Un almacén caído no impide el resto de la purga.
- [x] La política, la DPIA y el registro de actividades dan los mismos plazos que `RETENTION`, y un test lo comprueba.
- [x] R11 queda en riesgo residual bajo en la DPIA.

## Verificación (paso 6)

Prueba real el 2026-12-08 con PostgreSQL, MinIO, Chroma y Langfuse 2.95.11 locales: crear cuenta, subir un archivo, enviar un mensaje al chat y borrar la cuenta.

| Pasada                 | Antes de borrar                    | Después de borrar                      | Resultado                                                            |
| ---------------------- | ---------------------------------- | -------------------------------------- | -------------------------------------------------------------------- |
| Todo levantado         | 1 objeto, 1 traza, 2 observaciones | 0, 0, 0                                | `account.deleted` con `pending: []`                                  |
| MinIO parado al borrar | 1 objeto, 1 traza, 2 observaciones | Cuenta y trazas borradas, objeto sigue | `pending: ["uploads"]`; el worker lo borra al volver MinIO (0 filas) |

Hallazgos de la prueba, ya corregidos:

- **El proyecto de Langfuse no era `lexia-core`.** El proyecto local se creó antes de esa variable de inicialización, así que un id fijo borraba cero trazas sin avisar. Ahora el proyecto sale de `api_keys` por la clave pública y, si no aparece, el borrado falla y queda pendiente.
- **La subida fallaba en un MinIO nuevo** (`NoSuchBucket`): la ruta no creaba el bucket. Corregido con su test.

## Decisiones

- **La cuenta se borra aunque falle un almacén externo.** La alternativa (no borrar nada hasta que todo responda) deja a la persona con la cuenta viva por un fallo ajeno. Una cola con reintentos cumple el "sin dilación indebida" y deja rastro.
- **El audit log se conserva un año tras borrar la cuenta.** Borrarlo con la cuenta permitiría a un atacante borrar su rastro borrando su cuenta. El interés legítimo en la seguridad lo justifica, y no guarda el contenido de las consultas.
- **Borrado de Langfuse en su base de datos.** La retención de Langfuse es de la edición Enterprise, y la API de borrado no existe en la v2. Actualizar a la v4 añade ClickHouse, Redis y un worker (unos 16 GB de RAM recomendados) a un proyecto que no está desplegado. La v2 ya no cambia su esquema, así que depender de él es estable. Decidido con el usuario el 2026-12-08.

## Riesgos

- **Esquema interno de Langfuse.** Si se actualiza Langfuse, el SQL deja de valer. Un test de integración contra el contenedor real lo detectaría, y la función se cambia por la API de borrado.
- **Borrar todo el prefijo de MinIO.** Una clave mal construida podría borrar de más. El prefijo siempre acaba en `/` y los tests comprueban que no toca objetos de otro usuario.
