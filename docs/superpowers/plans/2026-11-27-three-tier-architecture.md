# Three-Tier Architecture (1 FE – 1 BE – 1 DB) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Restructure the BDU Tự Học monorepo on branch `refactor/three-tier-architecture` into a clean 3-tier architecture (`frontend/` Nginx + React SPA, `backend/` pure Express API + WS + WordFmt + jobs, `database/` PostgreSQL 16 + migrations, plus `shared/` pure JS workspace), removing `/killer-sudoku` and the 3 legacy vanilla-JS portal files while supporting both single-VPS Docker Compose and multi-EC2 AWS deployments.

**Architecture:** Use npm workspaces (`shared`, `frontend`, `backend`) with a single root `package-lock.json`, separate `frontend/Dockerfile` (`nginx:1.27-alpine` with `nginx.conf.template` parameterized by `${BACKEND_UPSTREAM}`) and `backend/Dockerfile` (Node 22 + .NET 10 + `postgresql-client` + Playwright Chromium), and 2 isolated Docker networks (`frontend-net` and `backend-net` `internal: true`).

**Tech Stack:** Node.js 22 (ESM, npm workspaces), React 19 + Vite 7 + Vitest 3 + ESLint 9, Express 4 + `ws` + `pg`, Nginx 1.27 Alpine (`envsubst` templates), PostgreSQL 16 Alpine, Docker Compose, GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-11-27-three-tier-architecture-design.md`

## Global Constraints

- Node.js `>=22.12 <25`, ESM (`"type": "module"`).
- Preserve PostgreSQL service name `postgres`, container `bdu-tu-hoc-db`, and named volume `bdu-postgres-data` in `docker-compose.yml`.
- Default `frontend` binds `127.0.0.1:${FRONTEND_PORT:-3000}:80`; `backend` and `postgres` publish NO host ports by default.
- `backend-net` MUST set `internal: true`; `frontend` MUST NOT attach to `backend-net`.
- Keep `backend` at `deploy.replicas: 1` (WebSocket room state is in-memory).
- Keep `database/migrations/063_killer_sudoku_progress.sql` intact (no destructive DB drop, no ledger drift).
- Preserve fail-closed behavior of `scripts/run-command.mjs` (POSIX-only) and `backend/src/config/load-env.js` (blocks direct unmanaged test runs and blocks `.env` loading when `NODE_ENV=test` / `BDU_TEST_MODE=1`). On Windows, verify safe Node tests individually with `NODE_ENV=test BDU_TEST_MODE=1 BDU_TEST_RUNNER=safe`, Vitest via `npx vitest run --config frontend/vitest.config.js`, and ESLint/Vite via `npm run lint:frontend` / `npm run build:client`.
- Leave `.aioenglish/` untouched on disk.

## Review Focus

- **`nginx:alpine` `envsubst` clobbering Nginx runtime variables:** Leaving `NGINX_ENVSUBST_FILTER` unset causes `20-envsubst-on-templates.sh` to strip `$uri`, `$http_upgrade`, `$host`, `$remote_addr`, `$proxy_add_x_forwarded_for` from `default.conf.template` → pinned in Task 5 & Task 6 (`tests/test-three-tier-structure.mjs`).
- **Legacy `public/index.html` overwriting React SPA entry:** If `public/index.html` survives into `frontend/public/` while `publicDir: 'public'` is enabled in `frontend/vite.config.js`, Vite overwrites `frontend/dist/index.html` → pinned in Task 4 & Task 6 (`tests/test-three-tier-structure.mjs`).
- **Backend `process.cwd()` drift:** Launching `backend/server.js` or backend scripts from either repo root or `backend/` must still resolve `.env`, `identity-items.json`, `bin/wordfmt/wordfmt.dll`, `profiles/`, `assets/wordfmt/logo-hao-quang-transparent.png`, and `database/migrations/` → pinned in Task 3 & Task 6 (`tests/test-three-tier-structure.mjs`, `tests/test-docx-graduation.js`, `tests/test-load-env-isolation.test.mjs`).
- **Docker 3-tier network or volume regression:** `frontend` joining `backend-net`, `backend-net` missing `internal: true`, `backend`/`postgres` publishing host ports, or renaming `bdu-postgres-data` → pinned in Task 5 & Task 6 (`tests/test-three-tier-structure.mjs`).
- **Broken relative imports or leftover `/killer-sudoku` references after moving files:** Any missed path or stale Killer Sudoku reference causes `ERR_MODULE_NOT_FOUND` or broken routes → pinned in Task 6 (`tests/test-import-resolution.js`, `tests/test-service-domain-paths.js`, `tests/test-manifest.test.mjs`, `tests/test-three-tier-structure.mjs`).

---

### Task 1: Workspace Skeleton (`shared/`, `frontend/package.json`, `backend/package.json`, root `package.json`)

**Files:**
- Create: `shared/package.json`, `frontend/package.json`, `backend/package.json`, `tests/test-three-tier-structure.mjs`
- Move & Modify: `src/config/feature-groups.js` → `shared/src/feature-groups.js`, `src/utils/grammar-answers.js` → `shared/src/grammar-answers.js`, `src/utils/quiz-data.js` → `shared/src/quiz-data.js`
- Modify: `package.json`, `package-lock.json`

**Interfaces:**
- Produces `@bdu/shared` exporting:
  - `@bdu/shared/feature-groups` (`./src/feature-groups.js`)
  - `@bdu/shared/grammar-answers` (`./src/grammar-answers.js`)
  - `@bdu/shared/quiz-data` (`./src/quiz-data.js`)
- Produces workspaces `@bdu/frontend` (`frontend/package.json`) and `@bdu/backend` (`backend/package.json`).

- [ ] **Step 1: Write initial failing structural test in `tests/test-three-tier-structure.mjs`**

Assert workspace configuration in `package.json`, `shared/package.json`, `frontend/package.json`, `backend/package.json`:
- Root `package.json` has `"workspaces": ["shared", "frontend", "backend"]`.
- `shared/package.json` has zero `dependencies`, zero `devDependencies`, and `exports` for `./feature-groups`, `./grammar-answers`, `./quiz-data`.
- `frontend/package.json` depends on `@bdu/shared`, `react`, `react-dom`, `react-router-dom`, `@tanstack/react-query`, `chart.js`, `three`, and has NO backend packages (`express`, `pg`, `ws`, `playwright`, `sharp`, `@aws-sdk/client-s3`, `discord.js`, `nodemailer`).
- `backend/package.json` depends on `@bdu/shared`, `express`, `express-rate-limit`, `pg`, `ws`, `@aws-sdk/client-s3`, `adm-zip`, `axios`, `cheerio`, `chess.js`, `discord.js`, `lru-cache`, `multer`, `nodemailer`, `playwright`, `sharp`, `tough-cookie`, and has NO frontend packages (`react`, `react-dom`, `react-router-dom`, `@tanstack/react-query`, `chart.js`, `three`, `vite`, `vitest`).
- `shared/src/feature-groups.js` contains neither `'/killer-sudoku'` nor `'/games/killer-sudoku'`.

- [ ] **Step 2: Run initial structural test to verify it fails**

Run (PowerShell):
`$env:NODE_ENV='test'; $env:BDU_TEST_MODE='1'; $env:BDU_TEST_RUNNER='safe'; node tests/test-three-tier-structure.mjs`
Expected: FAIL because `shared/package.json`, `frontend/package.json`, `backend/package.json` do not exist yet.

- [ ] **Step 3: Create `shared/`, `frontend/package.json`, `backend/package.json`, and update root `package.json`**

- Move the 3 shared modules via `git mv`:
  - `src/config/feature-groups.js` → `shared/src/feature-groups.js`
  - `src/utils/grammar-answers.js` → `shared/src/grammar-answers.js`
  - `src/utils/quiz-data.js` → `shared/src/quiz-data.js`
- In `shared/src/feature-groups.js`, remove `'/games/killer-sudoku'` from `ttcds.apiPrefixes` and `'/killer-sudoku'` from `ttcds.pagePrefixes`.
- Create `shared/package.json` (`"name": "@bdu/shared"`, `"private": true`, `"type": "module"`, `"exports"` map).
- Create `frontend/package.json` (`"name": "@bdu/frontend"`, `"private": true`, `"type": "module"`, `"scripts": { "dev": "vite --config vite.config.js", "build": "vite build --config vite.config.js", "preview": "vite preview --config vite.config.js", "lint": "eslint src vite.config.js vitest.config.js", "test": "vitest run --config vitest.config.js" }`, FE deps + devDeps).
- Create `backend/package.json` (`"name": "@bdu/backend"`, `"private": true`, `"type": "module"`, `"scripts": { "start": "node server.js", "dev": "node --watch server.js" }`, BE deps).
- Update root `package.json`: set `"workspaces": ["shared", "frontend", "backend"]`, keep `"engines": { "node": ">=22.12 <25" }`, move FE/BE deps into workspace manifests (keep `@gltf-transform/core` and `@gltf-transform/functions` in root `devDependencies` for `scripts/import-student-model.mjs`), update root scripts:
  - `start` → `node backend/server.js`
  - `dev` → `npm run db:migrate && node --watch backend/server.js`
  - `dev:server` → `node --watch backend/server.js`
  - `dev:client` → `npm run dev --workspace=@bdu/frontend`
  - `build:client` → `npm run build --workspace=@bdu/frontend`
  - `preview:client` → `npm run preview --workspace=@bdu/frontend`
  - `lint:frontend` → `npm run lint --workspace=@bdu/frontend`
  - `db:*`, `rankings:sync`, `odp:sync`, `vocab:*`, `grammar:*`, `practice-bank:import`, `bot*`, `fb:*` → `node backend/scripts/<script>`
  - Remove `--only tests/test-wordfmt-document-type-ui.js` from `test:wordfmt-graduation`.
- Run `npm install` to refresh `package-lock.json` and link `@bdu/shared` in `node_modules/`.

- [ ] **Step 4: Run workspace test to verify it passes**

Run (PowerShell):
`$env:NODE_ENV='test'; $env:BDU_TEST_MODE='1'; $env:BDU_TEST_RUNNER='safe'; node tests/test-three-tier-structure.mjs`
Expected: PASS on workspace dependency split and `@bdu/shared` exports.

- [ ] **Step 5: Commit**

```powershell
git add package.json package-lock.json shared frontend/package.json backend/package.json tests/test-three-tier-structure.mjs
git commit -m "chore(workspace): khởi tạo monorepo 3 tầng với @bdu/shared"
```

---

### Task 2: Database Tier (`database/`)

**Files:**
- Move: `migrations/*.sql` (76 files, `001`..`077`) → `database/migrations/*.sql`
- Create: `database/init/.gitkeep`, `database/README.md`

**Interfaces:**
- Produces `database/migrations/` containing all 76 SQL migrations (including unchanged `063_killer_sudoku_progress.sql`).

- [ ] **Step 1: Add database-tier assertions to `tests/test-three-tier-structure.mjs` and run to see failure**

Assert `database/migrations/` exists, contains `001_academic_rankings.sql`, `063_killer_sudoku_progress.sql`, `077_course_practice_bank.sql` (total 76 `.sql` files), root `migrations/` no longer exists, and `database/init/.gitkeep` + `database/README.md` exist. Run test → FAIL.

- [ ] **Step 2: Move migrations and document database tier**

- Run `git mv migrations database/migrations`.
- Create `database/init/.gitkeep`.
- Create `database/README.md` documenting: `npm run db:migrate`, `MIGRATIONS_DIR` / `MIGRATION_DATABASE_URL`, 3-role separation (runtime/migration/backup), and `db:backup` / `db:backup:verify` drill rules.

- [ ] **Step 3: Re-run `tests/test-three-tier-structure.mjs` to verify it passes**

Expected: PASS on database-tier assertions.

- [ ] **Step 4: Commit**

```powershell
git add database migrations tests/test-three-tier-structure.mjs
git commit -m "refactor(database): gom migrations vào tầng database/"
```

---

### Task 3: Backend Tier (`backend/`), Pure API Separation, and Backend Killer Sudoku Removal

**Files:**
- Move: `server.js` → `backend/server.js`, `src/` → `backend/src/`, `assets/` → `backend/assets/`, `bin/wordfmt/` → `backend/bin/wordfmt/`, `profiles/` → `backend/profiles/`, and 25 backend scripts (`db-*.js`, `discord-*.js`, `export-*.js`, `fb-import-*.js`, `fix-vocab-pos.js`, `import-grammar*.js`, `import-practice-bank.js`, `import-vocab.js`, `install-vps-metrics-agent.sh`, `migrate*.js`, `migration-ledger.mjs`, `odp-sync.js`, `postgres-utils.js`, `setup-dev-database.js`, `sync-rankings.js`, `vps-metrics-agent.py`) → `backend/scripts/`
- Copy: `public/assets/images/logo-hao-quang-transparent.png` → `backend/assets/wordfmt/logo-hao-quang-transparent.png`
- Delete: `backend/src/services/killer-sudoku.service.js`, `backend/src/services/killer-sudoku-realtime.service.js`, `backend/src/services/asset-history.service.js`
- Modify: `backend/server.js`, `backend/src/app.js`, `backend/src/jobs/index.js`, `backend/src/config/load-env.js`, `backend/src/services/wordfmt.service.js`, `backend/src/utils/docx-graduation-cover.js`, `backend/src/services/identity-admin.service.js`, `backend/src/services/identity-presentation.service.js`, `backend/src/services/facebook-import.service.js`, `backend/src/modules/meta/meta.controller.js`, `backend/src/modules/games/games.controller.js`, `backend/src/routes/games.routes.js`, `backend/src/modules/admin/action-translator.js`, `backend/src/modules/admin/interaction-telemetry.service.js`, `backend/src/modules/admin/traffic-insights.service.js`, `backend/src/services/service-lock.service.js`, `backend/src/utils/service-lock-guard.js`, `backend/src/modules/grammar/grammar.service.js`, `backend/src/modules/learning/quiz-set.service.js`, `backend/scripts/migrate.js`, `backend/scripts/migrate-baseline.js`, `backend/scripts/migration-fingerprint.js`, `backend/scripts/setup-dev-database.js`, `backend/scripts/import-*.js`, `backend/scripts/export-*.js`, `ecosystem.config.cjs`

**Interfaces:**
- Consumes `@bdu/shared/*` and `database/migrations/`.
- Produces pure HTTP/WS backend at `backend/server.js` + `backend/src/app.js` (`createApp()`).

- [ ] **Step 1: Move backend files into `backend/` via `git mv` and copy graduation logo**

Execute `git mv` for `server.js`, `src`, `assets`, `bin`, `profiles`, and the 25 backend scripts into `backend/`. Copy `public/assets/images/logo-hao-quang-transparent.png` into `backend/assets/wordfmt/logo-hao-quang-transparent.png`. Remove `backend/src/services/killer-sudoku.service.js`, `backend/src/services/killer-sudoku-realtime.service.js`, and `backend/src/services/asset-history.service.js` via `git rm`.

- [ ] **Step 2: Strip static/SPA/KillerSudoku from `backend/server.js`, `backend/src/app.js`, `backend/src/jobs/index.js`, games & admin modules**

- `backend/server.js`: remove `KillerSudokuRealtime` import and `KillerSudokuRealtime.attach(server)`.
- `backend/src/app.js`: remove `clientDistDir`, `clientIndexPath`, `hasReactClientBuild`, `AssetHistoryService`, `BduIdentityService`, `TtcdsService`, `/app-assets`, `/games`, `/admin-tool`, `/killer-sudoku` (`readCookieToken`, `requireTtcdsForSudokuEntry`), `/admin`, `express.static(public)`. Replace wildcard `app.get('*', ...)` with `app.use((req, res) => res.status(404).json({ result: false, message: 'Endpoint not found' }))`. Keep `trust proxy`, JSON/urlencoded limits, `attachRequestContext`, `TrafficService.middleware()`, `/media/r2/*` + `/media` 404, limiters, `/api/telemetry/events`, `createServiceLockGuard`, `app.use('/api', apiRoutes)`, `app.post('/deploy', ...)`, temp cleanup timer, and Global Error Handler.
- `backend/src/jobs/index.js`: remove `AssetHistoryService` import, `.start()`, and `.stop()`.
- `backend/src/modules/games/games.controller.js` & `backend/src/routes/games.routes.js`: remove `KillerSudokuService`, `getKillerSudokuProgress`, `saveKillerSudokuProgress`, and `/games/killer-sudoku/progress` routes.
- `backend/src/modules/admin/action-translator.js`: remove `'/killer-sudoku'` and `/api/games/killer-sudoku` translation entries.

- [ ] **Step 3: Fix `cwd`/path resolution and `@bdu/shared` imports in `backend/` & `ecosystem.config.cjs`**

- Update all backend `@bdu/shared` imports:
  - `backend/src/modules/admin/action-translator.js`, `interaction-telemetry.service.js`, `traffic-insights.service.js`, `backend/src/services/service-lock.service.js`, `backend/src/utils/service-lock-guard.js` → `@bdu/shared/feature-groups`.
  - `backend/src/modules/grammar/grammar.service.js`, `backend/scripts/import-grammar.js`, `backend/scripts/import-grammar-extra.js` → `@bdu/shared/grammar-answers`.
  - `backend/src/modules/learning/quiz-set.service.js` → `@bdu/shared/quiz-data`.
- Fix path resolution independent of `process.cwd()`:
  - `backend/src/config/load-env.js`: resolve `.env` from `process.cwd()` first, falling back to `path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..', '.env')`; preserve `isTestEnvironment()` and `isDirectTestEntry()`.
  - `backend/src/services/wordfmt.service.js`: `ROOT_DIR = path.resolve(__dirname, '../..')` (`backend/`), `TEMP_DIR = process.env.WORDFMT_TEMP_DIR ? path.resolve(process.env.WORDFMT_TEMP_DIR) : path.join(ROOT_DIR, 'temp')`, `PROFILES_DIR`, `DLL_PATH`.
  - `backend/src/utils/docx-graduation-cover.js`: read `new URL('../../assets/wordfmt/logo-hao-quang-transparent.png', import.meta.url)` with fallback `new URL('../../assets/wordfmt/bdu-cover-logo.png', import.meta.url)`.
  - `backend/src/services/identity-admin.service.js` & `identity-presentation.service.js`: read `new URL('../config/identity-items.json', import.meta.url)` instead of `process.cwd()`.
  - `backend/src/services/facebook-import.service.js`: resolve default `data/fb-profile` and `data/fb-import` against repo root (`path.resolve(__dirname, '../../..')`).
  - `backend/src/modules/meta/meta.controller.js`: `resolveBuildId()` returns `String(process.env.BUILD_ID || '').trim() || null` (remove `dist/client/build.json` read).
  - `backend/scripts/migrate.js`, `migrate-baseline.js`, `migration-fingerprint.js`, `setup-dev-database.js`: resolve `migrationsDir = path.resolve(process.env.MIGRATIONS_DIR || path.resolve(currentDir, '../../database/migrations'))`. Verify `backend/scripts/*.js` imports to `../src/...` and repo-root `data/` paths.
  - `ecosystem.config.cjs`: set `script: './backend/server.js'`.

- [ ] **Step 4: Verify Backend API separation & `cwd` independence**

Run (PowerShell):
1. `node --check backend/server.js; node --check backend/src/app.js`
2. Inline Node smoke check (with `NODE_ENV=test BDU_TEST_MODE=1 BDU_TEST_RUNNER=safe`) importing `createApp()` from `backend/src/app.js` and testing via `http`:
   - `GET /gpa` returns `404` JSON (`application/json`).
   - `GET /api/does-not-exist` returns `404` JSON.
   - `GET /api/games/killer-sudoku/progress` returns `404` (not `401`/`200`).
   - Importing `backend/src/services/identity-admin.service.js` and `backend/src/utils/docx-graduation-cover.js` from a temp `process.cwd()` succeeds and logo file exists at `backend/assets/wordfmt/logo-hao-quang-transparent.png`.
Expected: All assertions pass.

- [ ] **Step 5: Commit**

```powershell
git add backend ecosystem.config.cjs
git commit -m "refactor(backend): tách thuần API backend và gỡ bỏ killer-sudoku"
```

---

### Task 4: Frontend Tier (`frontend/`), Legacy Portal & Killer Sudoku Removal, Nginx Template & Asset History Entrypoint

**Files:**
- Move: `client/src/` → `frontend/src/`, `client/index.html` → `frontend/index.html`, `client/admin.html` → `frontend/admin.html`, `vite.config.js` → `frontend/vite.config.js`, `vitest.config.js` → `frontend/vitest.config.js`, `eslint.config.js` → `frontend/eslint.config.js`
- Move active `public/` into `frontend/public/`: `assets/`, `css/`, `games/`, `guides/`, `admin-tool.html`, `js/admin-tool.js`, `js/interactions.js`
- Delete: `public/killer-sudoku/`, `public/index.html`, `public/js/app.js`, `public/js/api.js`, `frontend/src/features/games/KillerSudokuPage.jsx`
- Modify: `frontend/src/app/navigation.js`, `frontend/src/app/routes.jsx`, `frontend/src/app/serviceGroups.js`, `frontend/src/layouts/AppLayout.jsx`, `frontend/src/admin/pages/LiveInteractionsPage.jsx`, `frontend/src/features/grammar/grammar-lib.js`, `frontend/src/features/learning/QuizSetComposerModal.jsx`, `frontend/vite.config.js`, `frontend/vitest.config.js`, `frontend/eslint.config.js`
- Create: `frontend/nginx.conf.template`, `frontend/docker-entrypoint.d/40-sync-asset-history.sh`

**Interfaces:**
- Consumes `@bdu/shared/*` and proxies `/api`, `/ws`, `/media`, `/deploy` to `${BACKEND_UPSTREAM}`.
- Produces static build in `frontend/dist/` (`index.html`, `admin.html`, `build.json`, `app-assets/`, `games/`, `admin-tool.html`, `css/`, `assets/`, `guides/`).

- [ ] **Step 1: Move `client/` & active `public/` assets to `frontend/`, delete legacy portal & `killer-sudoku`**

- `git mv client/src frontend/src; git mv client/index.html frontend/index.html; git mv client/admin.html frontend/admin.html`
- `git mv vite.config.js frontend/vite.config.js; git mv vitest.config.js frontend/vitest.config.js; git mv eslint.config.js frontend/eslint.config.js`
- `git mv` active `public/` subtrees (`assets`, `css`, `games`, `guides`, `admin-tool.html`, `js/admin-tool.js`, `js/interactions.js`) into `frontend/public/`.
- `git rm -r public/killer-sudoku`; `git rm public/index.html public/js/app.js public/js/api.js`; `git rm frontend/src/features/games/KillerSudokuPage.jsx`.
- Clean up empty `client/` (and stale `client/node_modules` if left behind) and empty `public/`.

- [ ] **Step 2: Update frontend imports, remove `/killer-sudoku` routes/nav, and configure Vite/Vitest/ESLint**

- Update shared imports:
  - `frontend/src/admin/pages/LiveInteractionsPage.jsx` → `@bdu/shared/feature-groups`.
  - `frontend/src/features/grammar/grammar-lib.js` → `@bdu/shared/grammar-answers`.
  - `frontend/src/features/learning/QuizSetComposerModal.jsx` → `@bdu/shared/quiz-data`.
- Remove `/killer-sudoku` entries from `frontend/src/app/navigation.js`, `frontend/src/app/routes.jsx`, `frontend/src/app/serviceGroups.js`, and `frontend/src/layouts/AppLayout.jsx` (also check CSS files under `frontend/src/` for any `.killer-sudoku-*` rules and clean if unused).
- Update `frontend/vite.config.js`:
  - `root: currentDir`, `publicDir: 'public'`, `build.outDir: 'dist'`, `assetsDir: 'app-assets'`.
  - `buildMetaPlugin()`: emit `build.json` as `{ result: true, build_id: BUILD_ID }`.
  - Dev middleware: rewrite `/admin` & `/admin/*` → `/admin.html`, `/games` & `/games/*` (without ext) → `/games/index.html`, `/admin-tool` & `/admin-tool/` → `/admin-tool.html`.
  - Dev `server.proxy`: keep ONLY `/api`, `/media`, `/deploy`, `/ws` (`ws: true`) targeting `http://127.0.0.1:3000`.
- Update `frontend/vitest.config.js` (`root: currentDir`, `include: ['../tests/frontend/**/*.test.{js,jsx}']`, `setupFiles: ['../tests/frontend/setup.js']`).
- Update `frontend/eslint.config.js` (`ignores: ['dist/**', 'node_modules/**', 'public/**']`, `files: ['src/**/*.{js,jsx}', 'vite.config.js', 'vitest.config.js']`).

- [ ] **Step 3: Create `frontend/nginx.conf.template` and `frontend/docker-entrypoint.d/40-sync-asset-history.sh`**

- `frontend/nginx.conf.template` (uses `root /usr/share/nginx/html;`, `absolute_redirect off;`):
  1. `location = /healthz` → `return 200 "ok\n";` (`text/plain`).
  2. `location = /api/version` → `try_files /build.json =404;` with `default_type application/json;` and `add_header Cache-Control "no-store" always;`.
  3. `location /api/` → `proxy_pass ${BACKEND_UPSTREAM};`, forwarded headers (`Host`, `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto $scheme`, `X-Forwarded-Host $http_host`), `client_max_body_size 25m;`, `proxy_buffering off;`, `proxy_read_timeout 600s;`.
  4. `location = /deploy` → `proxy_pass ${BACKEND_UPSTREAM};` + forwarded headers.
  5. `location /ws/` → `proxy_pass ${BACKEND_UPSTREAM};`, `proxy_http_version 1.1;`, `Upgrade $http_upgrade`, `Connection "upgrade"`, `proxy_read_timeout 3600s;`, `add_header Cache-Control "no-transform" always;`, `add_header X-Accel-Buffering "no" always;`.
  6. `location /media/` → `proxy_pass ${BACKEND_UPSTREAM};` + forwarded headers.
  7. `location ~ ^/app-assets/(.+)$` → `try_files /app-assets/$1 @asset_history;` with `Cache-Control: public, max-age=31536000, immutable` and `X-Content-Type-Options: nosniff`; `@asset_history` serves from `/var/cache/bdu-client-assets/$1` via `root /var/cache/bdu-client-assets` (or `alias /var/cache/bdu-client-assets/$1;`), returning `404` if missing.
  8. `location ~ ^/admin-tool/?$` → `try_files /admin-tool.html =404;` with `Cache-Control: no-cache, must-revalidate` and `X-Content-Type-Options: nosniff`.
  9. `location ^~ /games` → for extension paths, serve static with `Cache-Control: no-cache, no-store, must-revalidate` (`=404` if missing); for extensionless `/games`, `/games/`, `/games/*`, serve `/games/index.html` with `Cache-Control: no-store` (zero 301 redirects).
  10. `location ^~ /admin` → if path has file extension return `404`; else serve `/admin.html` with `Cache-Control: no-store`.
  11. Static extensions (`\.(?:html|js|css|sh|ps1)$` → `no-cache, must-revalidate`; other extensions → `public, max-age=3600`; missing → `404`).
  12. `location /` → `try_files $uri /index.html;` with `Cache-Control: no-store` on `index.html`.
- `frontend/docker-entrypoint.d/40-sync-asset-history.sh` (`#!/bin/sh`, `set -eu`): when `CLIENT_ASSET_HISTORY_ENABLED` != `false`, copy missing files from `/usr/share/nginx/html/app-assets` to `${CLIENT_ASSET_HISTORY_DIR:-/var/cache/bdu-client-assets}` and prune files older than `${CLIENT_ASSET_HISTORY_DAYS:-30}` days via `find ... -type f -mtime "+$DAYS" -delete`.

- [ ] **Step 4: Run frontend lint and production build to verify**

Run: `npm run lint:frontend; if ($LASTEXITCODE -eq 0) { npm run build:client }`
Verify built artifacts:
- `frontend/dist/index.html` contains `<div id="root"></div>` (and NOT legacy `tab-confession`).
- `frontend/dist/build.json` parses as JSON with `result === true` and non-empty string `build_id`.
- `frontend/dist/admin.html`, `frontend/dist/games/index.html`, `frontend/dist/admin-tool.html`, `frontend/dist/css/style.css`, and `frontend/dist/app-assets/` all exist.

- [ ] **Step 5: Commit**

```powershell
git add frontend client public vite.config.js vitest.config.js eslint.config.js
git commit -m "refactor(frontend): tách frontend sang Vite + Nginx và dọn cổng cũ"
```

---

### Task 5: Dockerfiles, 3-Tier `docker-compose.yml`, `.env.example`, `.dockerignore`, and CI

**Files:**
- Create: `frontend/Dockerfile`, `backend/Dockerfile`
- Delete: `Dockerfile`
- Modify: `docker-compose.yml`, `.dockerignore`, `.env.example`, `.github/workflows/ci.yml`

**Interfaces:**
- `frontend/Dockerfile` expects build context `.` and exposes port `80` with `ENV BACKEND_UPSTREAM=http://backend:3000` and `ENV NGINX_ENVSUBST_FILTER=^BACKEND_UPSTREAM$`.
- `backend/Dockerfile` expects build context `.` and exposes port `3000`, running `CMD ["node", "backend/server.js"]`.

- [ ] **Step 1: Create `frontend/Dockerfile` and `backend/Dockerfile`, remove root `Dockerfile`**

- `frontend/Dockerfile`:
  - `FROM node:22-bookworm-slim AS build`: `WORKDIR /app`, copy `package.json`, `package-lock.json`, `shared/package.json`, `frontend/package.json`, `backend/package.json`, run `npm ci --workspace=@bdu/frontend --workspace=@bdu/shared --include-workspace-root=false`, copy `shared/` & `frontend/`, accept `ARG BUILD_ID=""` + `ENV BUILD_ID=$BUILD_ID`, run `npm run build --workspace=@bdu/frontend`.
  - `FROM nginx:1.27-alpine AS runtime`: set `ENV BACKEND_UPSTREAM=http://backend:3000`, `ENV NGINX_ENVSUBST_FILTER=^BACKEND_UPSTREAM$`, `ENV CLIENT_ASSET_HISTORY_ENABLED=true`, `ENV CLIENT_ASSET_HISTORY_DAYS=30`, copy `frontend/dist/` → `/usr/share/nginx/html/`, `frontend/nginx.conf.template` → `/etc/nginx/templates/default.conf.template`, `frontend/docker-entrypoint.d/40-sync-asset-history.sh` → `/docker-entrypoint.d/40-sync-asset-history.sh`, `chmod +x /docker-entrypoint.d/40-sync-asset-history.sh`, `EXPOSE 80`.
- `backend/Dockerfile`:
  - `FROM node:22-bookworm-slim AS node-runtime`
  - `FROM mcr.microsoft.com/dotnet/runtime:10.0 AS runner`: copy Node `/usr/local`, install `postgresql-client`, copy workspace manifests (`package.json`, `package-lock.json`, `shared/package.json`, `frontend/package.json`, `backend/package.json`), run `npm ci --workspace=@bdu/backend --workspace=@bdu/shared --include-workspace-root=false --omit=dev && npx playwright install --with-deps chromium`, copy `shared/`, `backend/`, `database/migrations/`, `data/practice-banks/`, `data/grammar-practice-extra/`, run smoke check `node --version && dotnet --list-runtimes && pg_dump --version && pg_restore --version`, `EXPOSE 3000`, `CMD ["node", "backend/server.js"]`.
- `git rm Dockerfile`.

- [ ] **Step 2: Update `docker-compose.yml`, `.dockerignore`, `.env.example`, `.github/workflows/ci.yml`**

- `docker-compose.yml`:
  - Networks: `frontend-net: { driver: bridge }` and `backend-net: { driver: bridge, internal: true }`.
  - `postgres`: `image: postgres:16-alpine`, `container_name: bdu-tu-hoc-db`, `volumes: [bdu-postgres-data:/var/lib/postgresql/data]`, `networks: [backend-net]`, NO `ports`.
  - `backend`: builds `context: .`, `dockerfile: backend/Dockerfile`, `container_name: bdu-tu-hoc-backend`, `deploy.replicas: 1`, `depends_on: postgres (service_healthy)`, `networks: [frontend-net, backend-net]`, NO `ports`, mounts `./temp:/app/backend/temp`, `./data/inf1003-scripts:/app/data/inf1003-scripts:ro`, `./data/vps-telemetry:/app/data/vps-telemetry:ro`, `./data/backups:/app/data/backups`, `healthcheck` `http://127.0.0.1:3000/api/health`, `stop_grace_period: 40s`.
  - `frontend`: builds `context: .`, `dockerfile: frontend/Dockerfile`, `container_name: bdu-tu-hoc-frontend`, `ports: ["127.0.0.1:${FRONTEND_PORT:-3000}:80"]`, `environment: [BACKEND_UPSTREAM=${BACKEND_UPSTREAM:-http://backend:3000}, CLIENT_ASSET_HISTORY_ENABLED=${CLIENT_ASSET_HISTORY_ENABLED:-true}, CLIENT_ASSET_HISTORY_DAYS=${CLIENT_ASSET_HISTORY_DAYS:-30}]`, `volumes: ["./data/client-assets:/var/cache/bdu-client-assets"]`, `depends_on: backend (service_healthy)`, `networks: [frontend-net]` ONLY, `healthcheck` `wget -qO- http://127.0.0.1/healthz`.
  - `bdu-notifier-bot`: `profiles: ["bot"]`, `dockerfile: backend/Dockerfile`, `networks: [backend-net, frontend-net]`, `INTERNAL_API_URL=http://backend:3000`, `command: ["node", "backend/scripts/discord-bot.js"]`.
  - `bdu-db-backup`: `profiles: ["backup"]`, `dockerfile: backend/Dockerfile`, `networks: [backend-net]`, `command: ["node", "backend/scripts/db-backup-scheduler.js"]`.
- `.dockerignore`: ignore `frontend/dist`, `frontend/node_modules`, `backend/node_modules`, `.aioenglish`, `docs`, `.agents`, `.superpowers`, and `data/*` while un-ignoring `!data/practice-banks/` and `!data/grammar-practice-extra/`.
- `.env.example`: document `FRONTEND_PORT=3000` and `BACKEND_UPSTREAM=http://backend:3000`.
- `.github/workflows/ci.yml`: upload `frontend/dist` artifact in `verify`; in `docker` job, build both `frontend/Dockerfile` and `backend/Dockerfile` (`context: .`, `push: false`, `load: false`).

- [ ] **Step 3: Validate Compose config**

Run `docker compose config` and `docker compose --profile bot --profile backup config` (if Docker CLI is available; otherwise verify syntax in Task 6 structural checks).

- [ ] **Step 4: Commit**

```powershell
git add frontend/Dockerfile backend/Dockerfile Dockerfile docker-compose.yml .dockerignore .env.example .github/workflows/ci.yml
git commit -m "chore(docker): tách Dockerfile 2 tầng và mạng 3 tầng docker-compose"
```

---

### Task 6: Migrate Test Suite, Clean Legacy/Killer-Sudoku Tests, and Complete 3-Tier Contract Tests

**Files:**
- Delete: `tests/test-legacy-security-contract.js`, `tests/test-clan-document-share-ui.js`, `tests/test-confession-ui.js`, `tests/test-leaderboard-ui.js`, `tests/test-profile-render.js`, `tests/test-wordfmt-document-type-ui.js`, `tests/test-killer-sudoku-progress.js`, `tests/test-asset-history.js`
- Modify: `scripts/test-manifest.mjs`, `scripts/run-safe-tests.mjs`, `scripts/run-explicit-suite.mjs`, `scripts/embed-guide-local.mjs`, `scripts/import-student-model.mjs`, `tests/test-import-resolution.js`, `tests/test-service-domain-paths.js`, `tests/test-manifest.test.mjs`, `tests/frontend/routing-contract.test.js`, `tests/e2e-routing-smoke.js`, `tests/test-three-tier-structure.mjs`, and all remaining path-referencing tests under `tests/` (including the 10 mixed tests: `test-achievements.js`, `test-broadcast.js`, `test-community-features.js`, `test-identity-catalog-crud.js`, `test-learning-hub.js`, `test-new-identity-titles.js`, `test-no-mock-data.js`, `test-ranking-frames.js`, `test-session-toast.js`, `test-wordfmt-advanced-options.js`)

**Interfaces:**
- Registers `test-three-tier-structure.mjs` in `SAFE_NODE_TESTS`.
- Guarantees every test in `SAFE_NODE_TESTS`, `tests/frontend/`, `lint:frontend`, and `build:client` passes against the new 3-tier paths.

- [ ] **Step 1: Remove deleted legacy/Sudoku/asset-history tests and update test runners + root repo scripts**

- `git rm` the 8 deleted test files.
- Update `scripts/test-manifest.mjs`: remove those 8 files from `SAFE_NODE_TESTS` and `LEGACY_DEFAULT_TESTS`; add `'test-three-tier-structure.mjs'` to `SAFE_NODE_TESTS`.
- Update `scripts/run-safe-tests.mjs`: point Vitest `--config` to `'frontend/vitest.config.js'` (using root `node_modules/vitest/vitest.mjs`).
- Update `scripts/embed-guide-local.mjs` and `scripts/import-student-model.mjs` to target `frontend/public/...` (instead of `public/...`).

- [ ] **Step 2: Update test paths across `tests/` and rewrite `tests/e2e-routing-smoke.js` + `tests/frontend/routing-contract.test.js`**

- Update `tests/test-import-resolution.js`: set `SCAN_ROOTS = ['shared/src', 'backend/src', 'backend/scripts', 'frontend/src', 'frontend/public/js', 'frontend/public/games/js', 'tests', 'scripts']` and `SCAN_FILES = ['backend/server.js']`.
- Update `tests/test-service-domain-paths.js`: replace `'src'` → `'backend/src'`, `'client'` → `'frontend'`, `'server.js'` → `'backend/server.js'`.
- Update all `../src/...`, `../server.js`, `../client/...`, `../migrations/...`, `../public/...`, `../scripts/...` references across `tests/*.js`, `tests/*.mjs`, and `tests/frontend/*` to `../backend/src/...`, `../backend/server.js`, `../frontend/...`, `../database/migrations/...`, `../shared/src/...`, `../backend/scripts/...`.
- In the 10 mixed tests, remove assertions on deleted `public/index.html`, `public/js/app.js`, `public/js/api.js` (keeping all backend/CSS/`frontend/src/` assertions intact; e.g., in `test-no-mock-data.js` keep `BduService` & `SurveyService` checks and check `frontend/src/` for `'14 Sao'`; in `test-session-toast.js` check `frontend/public/css/` and `frontend/src/`).
- Update `tests/frontend/routing-contract.test.js` to drop `'/killer-sudoku'`.
- Rewrite `tests/e2e-routing-smoke.js` as Backend API smoke: imports `backend/server.js`, checks `GET /api/health` (or `/api/status`), `GET /api/version` (with `BUILD_ID` set), `GET /api/does-not-exist` → `404` JSON, `GET /media/does-not-exist` → `404` JSON, `GET /gpa` → `404` JSON, then closes server + `closeDatabase()`.

- [ ] **Step 3: Complete `tests/test-three-tier-structure.mjs` covering all 5 Review Focus contracts**

Add assertions verifying:
1. `docker-compose.yml`: defines `frontend-net` and `backend-net` (`internal: true`); `frontend` connects only to `frontend-net` and binds `127.0.0.1:${FRONTEND_PORT:-3000}:80`; `backend` & `postgres` publish NO host ports and keep `bdu-postgres-data` + `replicas: 1`; `bdu-notifier-bot` has `profiles: ["bot"]`; `bdu-db-backup` has `profiles: ["backup"]`.
2. `frontend/Dockerfile` & `frontend/nginx.conf.template`: `NGINX_ENVSUBST_FILTER=^BACKEND_UPSTREAM$`, `BACKEND_UPSTREAM` default `http://backend:3000`, `location = /api/version`, `location /api/`, `location = /deploy`, `location /ws/` (`no-transform` + `Upgrade`), `location /media/`, `location /app-assets/` (`@asset_history`), `location ^~ /games` (`absolute_redirect off`), `location ^~ /admin`, `location /` (`no-store`), and `frontend/docker-entrypoint.d/40-sync-asset-history.sh` checks `CLIENT_ASSET_HISTORY_ENABLED` and `CLIENT_ASSET_HISTORY_DAYS`.
3. `backend/Dockerfile`: does NOT copy `frontend/` or run `vite build`; runs `node backend/server.js`.
4. Zero `/killer-sudoku` across `frontend/src`, `frontend/public`, `backend/src`, `backend/server.js`, `shared/src`; zero `public/index.html`, `public/js/app.js`, `public/js/api.js`.
5. `backend/assets/wordfmt/logo-hao-quang-transparent.png` exists and `backend/src/utils/docx-graduation-cover.js` + `backend/src/services/identity-admin.service.js` do not rely on `process.cwd()`.

- [ ] **Step 4: Run full verification across lint, Vitest, Vite build, and every `SAFE_NODE_TESTS` entry**

Run:
1. `npm run lint:frontend`
2. `npx vitest run --config frontend/vitest.config.js`
3. `npm run build:client`
4. Loop over every entry in `SAFE_NODE_TESTS` from `scripts/test-manifest.mjs` with `$env:NODE_ENV='test'; $env:BDU_TEST_MODE='1'; $env:BDU_TEST_RUNNER='safe'` and assert 0 failures.
5. Run `tests/e2e-routing-smoke.js` (with `NODE_ENV=test BDU_TEST_MODE=1 BDU_TEST_RUNNER=explicit BUILD_ID=smoke-test` — verify exit 0 if DB not required, or note explicitly).
Expected: 100% PASS with 0 broken imports or skipped checks.

- [ ] **Step 5: Commit**

```powershell
git add scripts tests
git commit -m "test: cập nhật toàn bộ test suite theo kiến trúc 3 tầng"
```

---

### Task 7: Documentation (`README.md`) & Final Verification

**Files:**
- Modify: `README.md`

**Interfaces:**
- Documents the final 3-tier repo layout, local dev commands, Docker Compose 3-tier + profiles usage, and AWS EC2 FE – EC2 BE – RDS/EC2 DB deployment.

- [ ] **Step 1: Update `README.md`**

Update architecture/structure sections, local dev commands (`dev:server`, `dev:client`, `build:client`, `test*`), Docker Compose 3-tier section (`frontend`, `backend`, `postgres`, `--profile bot`, `--profile backup`), and add AWS multi-EC2 deployment section (`BACKEND_UPSTREAM`, Security Groups, `DATABASE_SSL`). Remove `/killer-sudoku` references from `README.md` if any.

- [ ] **Step 2: Run final verification sweep**

Run `npm run lint:frontend`, `npx vitest run --config frontend/vitest.config.js`, `npm run build:client`, all `SAFE_NODE_TESTS`, and `git status --short` (confirming only `?? .aioenglish/` untracked).

- [ ] **Step 3: Commit**

```powershell
git add README.md
git commit -m "docs: cập nhật README theo kiến trúc 3 tầng"
```
