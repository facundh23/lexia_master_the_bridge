# SPEC 15 — Imágenes de producción

> **Estado:** En revisión (2026-12-24)
> **Objetivo:** Que `docker compose -f docker-compose.prod.yml build` funcione y que la base quede migrada antes de arrancar la API.

## Por qué existe este spec

`docker-compose.prod.yml` usa `apps/api/Dockerfile` y `apps/web/Dockerfile`, y ninguno de los dos está en el repo. Además, Caddy no recibe `DOMAIN`, que el Caddyfile usa como dirección del sitio, y nada aplica las migraciones.

## Alcance

1. **Dockerfile de la API**, que también sirve para las migraciones y los scripts. Ejecuta TypeScript con `tsx` porque `@lexia/core` y `@lexia/db` exportan `.ts`.
2. **Dockerfile de la web.** `next.config.mjs` fija el destino de `/api` al compilar, así que la URL interna se pasa como argumento de build.
3. **Servicio `migrate`**: aplica las migraciones y termina. La API espera a que acabe bien.
4. **`EMBEDDING_CACHE_DIR`** y un volumen para el modelo de embeddings, que se descarga en la primera búsqueda.
5. **`DOMAIN`** en el servicio de Caddy.
6. **CI:** construye las imágenes y migra una base vacía.

**Fuera:** imágenes más pequeñas (`output: standalone`), publicarlas en un registro y el despliegue automático.

## Primera puesta en marcha

Con `.env.production` completo y el resto de specs de despliegue (16 a 18) mergeados:

```bash
export COMPOSE_ENV_FILES=.env.production
docker compose -f docker-compose.prod.yml up -d --build

# Una sola vez. El corpus se puede volver a cargar; las preguntas CCSE se duplicarían.
docker compose -f docker-compose.prod.yml exec -w /app api pnpm exec tsx scripts/ingest-corpus.ts
docker compose -f docker-compose.prod.yml exec -w /app api pnpm exec tsx packages/db/seeds/ccse_questions.ts
```

## Criterios de aceptación

- [ ] El job `docker-build` de la CI pasa.
- [ ] En un servidor, la portada responde por HTTPS.
