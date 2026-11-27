# ==============================================================================
# BDU TỰ HỌC - FRONTEND DOCKERFILE (NGINX ALPINE)
# ==============================================================================

FROM node:22-bookworm-slim AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY frontend/package.json ./frontend/
COPY backend/package.json ./backend/
RUN npm ci --workspace=@bdu/frontend --workspace=@bdu/shared --include-workspace-root=false

COPY shared ./shared
COPY frontend ./frontend

ARG BUILD_ID=""
ENV BUILD_ID=$BUILD_ID
RUN npm run build --workspace=@bdu/frontend

FROM nginx:1.27-alpine AS runtime

ENV BACKEND_UPSTREAM=http://backend:3000
ENV NGINX_ENVSUBST_FILTER=^BACKEND_UPSTREAM$
ENV CLIENT_ASSET_HISTORY_ENABLED=true
ENV CLIENT_ASSET_HISTORY_DIR=/var/cache/bdu-client-assets/app-assets
ENV CLIENT_ASSET_HISTORY_DAYS=30

COPY --from=build /app/frontend/dist /usr/share/nginx/html
COPY frontend/nginx.conf.template /etc/nginx/templates/default.conf.template
COPY frontend/docker-entrypoint.d/40-sync-asset-history.sh /docker-entrypoint.d/40-sync-asset-history.sh
RUN sed -i 's/\r$//' /docker-entrypoint.d/40-sync-asset-history.sh \
  && chmod +x /docker-entrypoint.d/40-sync-asset-history.sh \
  && mkdir -p /var/cache/bdu-client-assets/app-assets

EXPOSE 80
