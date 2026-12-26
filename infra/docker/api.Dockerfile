FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS base
WORKDIR /app

FROM base AS deps
# The runtime needs Node only. Keep Corepack and the compiler in the build stages.
RUN npm install -g corepack@0.36.0 && corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json ./apps/api/
COPY packages/ai-core/package.json ./packages/ai-core/
COPY packages/api-contracts/package.json ./packages/api-contracts/
COPY packages/codex-app-server-provider/package.json ./packages/codex-app-server-provider/
COPY packages/core/package.json ./packages/core/
COPY packages/dice-engine/package.json ./packages/dice-engine/
COPY packages/plugin-sdk/package.json ./packages/plugin-sdk/
COPY packages/system-sdk/package.json ./packages/system-sdk/

# Assemble the fingerprint inputs without any installed packages. This keeps
# the compiler's dependency tree out of the source layers on copy-based hosts.
FROM scratch AS sources
WORKDIR /app
COPY turbo.json tsconfig.base.json ./
COPY apps/api/tsconfig.json ./apps/api/
COPY apps/api/src ./apps/api/src
COPY packages ./packages
COPY plugins ./plugins
COPY infra/docker/api.Dockerfile ./infra/docker/api.Dockerfile
COPY infra/docker/stage-api.mjs ./infra/docker/stage-api.mjs
COPY apps/api/LICENSE ./apps/api/

# Both installs use the target Alpine platform, including Sharp's native packages.
# Source edits do not invalidate either lockfile and manifest layer.
FROM deps AS build
RUN pnpm install --frozen-lockfile
COPY --from=sources /app ./
RUN pnpm turbo run build --filter=@open-tabletop/api... \
 && node --input-type=module -e "import { computeApiSourceFingerprint } from './apps/api/dist/build-fingerprint.js'; process.stdout.write(computeApiSourceFingerprint('/app'))" > /app/api-build-fingerprint

FROM deps AS production
RUN pnpm install --prod --frozen-lockfile
RUN --mount=type=bind,from=build,source=/app,target=/compiled node /compiled/infra/docker/stage-api.mjs

FROM base AS runner
ENV NODE_ENV=production
COPY --from=production /app/apps/api ./apps/api
COPY --from=production /app/packages ./packages
COPY --chown=node:node --from=build /app/plugins ./plugins
COPY apps/api/demo-art ./apps/api/demo-art
COPY --chmod=644 LICENSE ./
COPY --from=build /app/api-build-fingerprint ./api-build-fingerprint
RUN chmod -R a+rX /app/apps/api /app/packages \
 && mkdir -p /app/storage/plugins /app/uploads && chown -R node:node /app/storage /app/uploads
COPY --from=production /app/node_modules ./node_modules
USER node
EXPOSE 4000
CMD ["node", "apps/api/dist/server.js"]
