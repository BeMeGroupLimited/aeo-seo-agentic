# Engine image: one deployable, started as `api` or `worker`.
# Build context is the repository root (see infra/dev/compose.yaml).
# Node 22 runs the engine's TypeScript sources directly (type stripping). The
# admin UI is built in its own stage and only its static files are copied in;
# the API serves them at / (apps/engine/src/http/admin-static.ts).

# --- admin UI (static build; its dev dependencies never reach the runtime image)
FROM docker.io/library/node:22.23.5-slim AS admin
ENV PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH
RUN npm install --global --ignore-scripts pnpm@11.29.0
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/admin/package.json apps/admin/
RUN pnpm install --frozen-lockfile --filter admin...
COPY packages/contracts/src packages/contracts/src
COPY apps/admin apps/admin
RUN pnpm --filter admin build && rm -f apps/admin/dist/assets/*.map

# --- engine runtime
FROM docker.io/library/node:22.23.5-slim

ENV NODE_ENV=production \
    PNPM_HOME=/pnpm \
    PATH=/pnpm:$PATH
RUN npm install --global --ignore-scripts pnpm@11.29.0

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc tsconfig.base.json ./
COPY packages/contracts/package.json packages/contracts/
COPY apps/engine/package.json apps/engine/
RUN pnpm install --frozen-lockfile --prod --filter engine... \
 # The local embedder runs on onnxruntime-node; keep only the Linux binaries (drops about 220 MB).
 && rm -rf node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v*/darwin \
           node_modules/.pnpm/onnxruntime-node@*/node_modules/onnxruntime-node/bin/napi-v*/win32

COPY packages/contracts/src packages/contracts/src
COPY apps/engine/src apps/engine/src
COPY apps/engine/drizzle apps/engine/drizzle
COPY --from=admin /app/apps/admin/dist apps/admin/dist

# Embedding model weights are downloaded here on first use (mount a volume to keep them).
RUN mkdir -p /models && chown node:node /models
ENV EMBEDDINGS_CACHE_DIR=/models

USER node
WORKDIR /app/apps/engine
ENTRYPOINT ["node", "src/main.ts"]
CMD ["api"]
