# Subprocesadores — Lexia

**Versión:** 1.0
**Fecha:** 2026-12-08 (v0.1.0: 2026-05-14)

Lista según el código actual. La política de privacidad (`docs/legal/privacy_policy.md`, sección 4) publica la misma información.

## En uso

| Subprocesador  | País           | Finalidad                                                              | Transferencia internacional | Mecanismo                                       |
| -------------- | -------------- | ---------------------------------------------------------------------- | --------------------------- | ----------------------------------------------- |
| Anthropic, PBC | Estados Unidos | Modelo de lenguaje de todos los agentes (Claude Haiku 4.5 por defecto) | Sí                          | Cláusulas contractuales tipo (DPA de Anthropic) |

Se ejecutan en la infraestructura de Lexia y no son terceros: PostgreSQL, Chroma (buscador vectorial), MinIO (archivos), Langfuse (trazas) y el modelo de embeddings local (`EMBEDDING_PROVIDER=local`, el valor por defecto).

## Opcionales (no se usan en la configuración por defecto)

| Subprocesador | Cuándo se usaría                                  | Requisito antes de activarlo                              |
| ------------- | ------------------------------------------------- | --------------------------------------------------------- |
| OpenAI, LLC   | Solo con `EMBEDDING_PROVIDER=openai` (embeddings) | DPA, evaluación de la transferencia y alta en la política |

El código no tiene un modelo de lenguaje de respaldo de OpenAI. La versión 0.1.0 de este documento y la DPIA v1.1 lo daban por hecho.

## Previstos para producción

| Subprocesador               | Finalidad              | Pendiente                                                           |
| --------------------------- | ---------------------- | ------------------------------------------------------------------- |
| Hetzner Online GmbH (UE)    | Hosting                | Contrato de encargo del tratamiento                                 |
| Backblaze (región UE)       | Copias de seguridad    | Confirmar región UE y DPA                                           |
| Proveedor de email por SMTP | Emails de verificación | Elegir proveedor con procesamiento en la UE (hoy, MailHog en local) |

## Pendiente antes de producción

- [ ] Firmar o verificar el DPA con Anthropic y documentar la evaluación de la transferencia.
- [ ] Elegir el proveedor de email y añadirlo a la política de privacidad.
- [ ] Contratos con Hetzner y Backblaze.
