# SPEC 18 — La IP real del cliente detrás de Caddy

> **Estado:** En revisión (2026-12-24)
> **Objetivo:** Que los límites de peticiones se apliquen por persona.

## Por qué existe este spec

Los límites usan `request.ip`. Detrás de Caddy, esa IP es siempre la del proxy: todas las personas comparten 5 inicios de sesión cada 15 minutos, 10 registros por hora y 100 peticiones por minuto.

## Alcance

1. `trustProxy` en producción, solo para la red privada de Docker, desde la que llega Caddy. Una IP pública escrita por el cliente en `X-Forwarded-For` no cuenta.
2. Fuera de producción no cambia nada.

**Fuera:** poner otro proxy (por ejemplo, Cloudflare) delante de Caddy. Habría que configurar Caddy para que confíe en él, o los límites volverían a compartirse.

## Criterios de aceptación

- [x] Agotar el límite desde una IP no bloquea a otra.
- [x] Una IP falsa en la cabecera se ignora.
