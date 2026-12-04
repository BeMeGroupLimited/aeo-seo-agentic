# One image for every site. The site (database, public origin) is chosen at
# runtime by env vars; nothing site-specific or secret is baked into dist/.
FROM docker.io/library/node:22.23.5-slim AS build
WORKDIR /app
RUN npm install --global --ignore-scripts pnpm@11.29.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile
COPY astro.config.mjs tsconfig.json ./
COPY seed ./seed
COPY public ./public
COPY src ./src
RUN pnpm run build && pnpm prune --prod

FROM docker.io/library/node:22.23.5-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4321
COPY --from=build /app/package.json ./package.json
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
USER node
EXPOSE 4321
CMD ["node", "./dist/server/entry.mjs"]
