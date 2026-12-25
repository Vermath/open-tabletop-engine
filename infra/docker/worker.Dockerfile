FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS base
WORKDIR /app

FROM base AS deps
# The runtime needs Node only. Keep Corepack and the compiler in the build stages.
RUN npm install -g corepack@0.36.0 && corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/worker/package.json ./apps/worker/
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY turbo.json tsconfig.base.json ./
COPY apps/worker/tsconfig.json ./apps/worker/
COPY apps/worker/src ./apps/worker/src
RUN pnpm turbo run build --filter=@open-tabletop/worker...

FROM base AS runner
ENV NODE_ENV=production
RUN mkdir -p /app/apps/worker/dist
COPY --chmod=644 LICENSE ./
COPY --chmod=644 apps/worker/LICENSE apps/worker/package.json ./apps/worker/
COPY --chmod=644 --from=build /app/apps/worker/dist/index.js ./apps/worker/dist/index.js
USER node
CMD ["node", "apps/worker/dist/index.js"]
