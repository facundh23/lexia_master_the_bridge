# SPEC 17 — Correo en producción

> **Estado:** En revisión (2026-12-24)
> **Objetivo:** Que el correo de verificación llegue y que su enlace abra el dominio real. Sin verificar el correo no se puede iniciar sesión.

## Por qué existe este spec

- `mailer.ts` no lee `SMTP_USER` ni `SMTP_PASS`, no usa TLS en el puerto 465 y acepta cualquier certificado.
- El compose no pasa ninguna variable SMTP: la API intentaría enviar a `localhost:1025`.
- Tampoco pasa `BETTER_AUTH_URL`: los enlaces apuntarían a `http://localhost:4000`.

## Alcance

1. `smtpOptions`: con credenciales, TLS obligatorio y certificado válido; sin ellas, igual que hoy (Mailhog).
2. Variables SMTP y `BETTER_AUTH_URL` en el compose.
3. `scripts/reminder-worker.ts` usa el mismo transporte.

**Fuera:** configurar el dominio en el proveedor (SPF, DKIM) y ejecutar `reminder-worker` en producción.

## Criterios de aceptación

- [x] Tests de `smtpOptions` y de las variables del compose.
- [ ] Con las credenciales reales, llega el correo y el enlace inicia sesión.
