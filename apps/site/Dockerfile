# The production EmDash site template: one image for every site. The site is
# chosen at runtime by env vars; nothing site-specific or secret is baked in.
#   PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE  the site's own database
#   EMDASH_SITE_URL                             the client's public origin
#   SITE_PROFILE_JSON                           the site profile (THEME.md)
#   SITE_PROFILE_URL                            optional live profile endpoint
FROM docker.io/library/node:22.23.5-slim AS build
WORKDIR /app
RUN npm install --global --ignore-scripts pnpm@11.29.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile
COPY astro.config.mjs tsconfig.json ./
COPY seed ./seed
COPY src ./src
COPY scripts ./scripts
RUN pnpm run build && pnpm prune --prod

FROM docker.io/library/node:22.23.5-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
# The start script validates the site profile before the server starts.
COPY --from=build /app/scripts/start.ts ./scripts/start.ts
COPY --from=build /app/src/lib/profile-schema.ts ./src/lib/profile-schema.ts
USER node
EXPOSE 4321
CMD ["node", "./scripts/start.ts"]
