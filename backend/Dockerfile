# ==============================================================================
# BDU TỰ HỌC - BACKEND DOCKERFILE (PURE API + WS + WORDFMT + JOBS)
# Runtime image: Node.js 22 + .NET 10 + postgresql-client + Playwright Chromium.
# ==============================================================================

FROM node:22-bookworm-slim AS node-runtime

FROM mcr.microsoft.com/dotnet/runtime:10.0 AS runner
WORKDIR /app

COPY --from=node-runtime /usr/local /usr/local

ENV NODE_ENV=production
ENV PORT=3000
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

RUN apt-get update \
  && apt-get install -y --no-install-recommends postgresql-client \
  && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json ./
COPY shared/package.json ./shared/
COPY frontend/package.json ./frontend/
COPY backend/package.json ./backend/
RUN npm ci --workspace=@bdu/backend --workspace=@bdu/shared --include-workspace-root=false --omit=dev \
  && npx playwright install --with-deps chromium

COPY shared ./shared
COPY backend ./backend
COPY database/migrations ./database/migrations
COPY data/practice-banks ./data/practice-banks
COPY data/grammar-practice-extra ./data/grammar-practice-extra

ARG BUILD_ID=""
ENV BUILD_ID=$BUILD_ID

RUN node --version && dotnet --list-runtimes && pg_dump --version && pg_restore --version

EXPOSE 3000

CMD ["node", "backend/server.js"]
