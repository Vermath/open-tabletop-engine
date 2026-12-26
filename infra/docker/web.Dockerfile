FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS base
WORKDIR /app
# Node.js 25+ no longer bundles Corepack, so install it explicitly.
RUN npm install -g corepack@0.36.0 && corepack enable

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml turbo.json tsconfig.base.json ./
COPY apps ./apps
COPY packages ./packages
COPY plugins ./plugins
COPY infra/docker/api.Dockerfile ./infra/docker/api.Dockerfile
COPY infra/docker/stage-api.mjs ./infra/docker/stage-api.mjs
RUN pnpm install --frozen-lockfile

FROM deps AS build
ARG VITE_API_URL=
ENV VITE_API_URL=$VITE_API_URL
# Vite preserves modes on public files. A private checkout can otherwise
# leave the manifest and icons unreadable to nginx's unprivileged workers.
RUN pnpm turbo run build --filter=@open-tabletop/web... \
 && chmod -R a+rX apps/web/dist

FROM nginx:1.29-alpine@sha256:5616878291a2eed594aee8db4dade5878cf7edcb475e59193904b198d9b830de
COPY infra/docker/nginx.conf /etc/nginx/templates/default.conf.otte
COPY --chmod=755 infra/docker/render-web-nginx-config.sh /docker-entrypoint.d/15-render-otte-nginx-config.sh
COPY --from=build /app/apps/web/dist /usr/share/nginx/html
EXPOSE 80
