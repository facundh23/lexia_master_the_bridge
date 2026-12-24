# Imagen de la API. También ejecuta las migraciones y los scripts de carga (ver SPEC 15).
# Contexto de build: la raíz del repo.
FROM node:20-bookworm-slim

RUN npm install -g pnpm@9.15.0
WORKDIR /app

# Primero solo los manifiestos: las dependencias se reinstalan solo si cambian.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY apps/api/package.json apps/api/
COPY packages/core/package.json packages/core/
COPY packages/db/package.json packages/db/
RUN pnpm install --frozen-lockfile

COPY packages packages
COPY apps/api apps/api
COPY scripts scripts

# Caché del modelo de embeddings, escribible por el usuario sin privilegios.
RUN mkdir -p /app/.cache/embeddings && chown -R node:node /app/.cache
ENV EMBEDDING_CACHE_DIR=/app/.cache/embeddings

USER node
WORKDIR /app/apps/api
EXPOSE 4000
# Con tsx: @lexia/core y @lexia/db exportan TypeScript, que node no puede cargar solo.
CMD ["node", "--import", "tsx", "src/index.ts"]
