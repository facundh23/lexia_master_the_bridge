# SPEC 23 — Registro por invitación

> **Estado:** En revisión (2026-12-24)
> **Objetivo:** Que en la prueba cerrada solo puedan crear cuenta las personas invitadas.

## Por qué existe este spec

El registro está abierto: cualquiera con el enlace puede crear una cuenta y, cuando el chat esté activo, consumir créditos de la API.

## Alcance

1. **`ALLOWED_EMAILS`**: lista de emails separados por comas. Solo ellos y los de `ADMIN_EMAILS` pueden crear cuenta. Vacía, el registro queda abierto, como hasta ahora.
2. El control está en la creación del usuario (`databaseHooks`), no en la ruta, para que no se pueda esquivar.
3. A los demás se les muestra que Lexia está en prueba cerrada.

**Fuera:** códigos o enlaces de invitación, lista de espera y panel para gestionar la lista.

## Decisiones

- La lista solo afecta al registro. Quitar un email **no** cierra una cuenta que ya existe.
- La verificación por correo sigue siendo obligatoria: poner el email de una persona invitada no alcanza para entrar.
- La respuesta permite saber si un email está en la lista. Se acepta porque el registro está limitado a 10 intentos por hora e IP.

## Cómo invitar a alguien

1. Añadir su email a `ALLOWED_EMAILS` en `.env.production`.
2. Aplicarlo: `docker compose --env-file .env.production -f docker-compose.prod.yml up -d api`.
3. Enviarle el enlace y pedirle que use ese mismo email.

Para abrir el registro, dejar la variable vacía y repetir el paso 2.

## Criterios de aceptación

- [x] Un email que no está en la lista no puede crear cuenta, tampoco con variantes de la ruta.
- [x] Una cuenta anterior sigue funcionando.
- [x] Sin lista, el registro funciona como antes.
