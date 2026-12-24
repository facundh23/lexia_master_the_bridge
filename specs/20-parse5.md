# SPEC 20 — Corregir la vulnerabilidad de parse5

> **Estado:** En revisión (2026-12-24)
> **Objetivo:** Que `pnpm audit` y Trivy vuelvan a pasar en la CI.

## Por qué existe este spec

`parse5` 7.3.0 tiene un fallo de denegación de servicio (`GHSA-wp8c-jm64-5g84`, `CVE-2026-133245`), corregido en la 8.1.1. Llega a la web por `rehype-raw` > `hast-util-raw`, que se usa para mostrar las respuestas del chat.

## Alcance

1. `hast-util-raw` pasa de 9.1.0 a 9.2.2, que ya admite `parse5` 8, y `parse5` queda en 8.1.1. Solo cambia `pnpm-lock.yaml`: no hace falta un override ni una excepción.

**Nota:** `entities` 9, que usa `parse5`, declara Node ≥ 20.19 y la CI usa 20.18. La web compila y funciona con 20.18.0, pero conviene subir `.nvmrc` y la CI en otro spec.

## Criterios de aceptación

- [x] `pnpm audit --audit-level=high` termina sin errores.
- [x] El Markdown de prueba (tablas, HTML, enlaces e inyecciones) se muestra igual, salvo líneas en blanco sobrantes antes de las tablas.
- [ ] Trivy pasa en la CI.
