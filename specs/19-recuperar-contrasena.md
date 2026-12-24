# SPEC 19 — Recuperar la contraseña

> **Estado:** En revisión (2026-12-24)
> **Depende de:** SPEC 17 en producción (sin correo no llega el enlace)
> **Objetivo:** Que quien olvida su contraseña pueda volver a entrar sin ayuda.

## Alcance

1. **API:** correo con un enlace que vale una hora y una sola vez. Cambiar la contraseña cierra las sesiones abiertas y pasa el control de contraseñas filtradas (HIBP).
2. **Web:** "¿Olvidaste tu contraseña?" en el acceso, `/recuperar` y `/restablecer`.
3. **Sin revelar cuentas:** la respuesta es la misma exista o no el email.
4. **Límite:** 10 solicitudes por hora e IP.

**Fuera:** cambiar la contraseña con la sesión iniciada.

## Criterios de aceptación

- [x] Tests: cuenta inexistente, destino externo, contraseña filtrada, cierre de sesiones, un solo uso y límite.
- [ ] Prueba con correo real en producción.
