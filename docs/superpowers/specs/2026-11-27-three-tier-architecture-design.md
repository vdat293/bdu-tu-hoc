# Thiết Kế Tái Cấu Trúc Hệ Thống 3 Tầng (1 Frontend – 1 Backend – 1 Database)

- **Ngày:** 2026-11-27
- **Nhánh thực hiện:** `refactor/three-tier-architecture`
- **Trạng thái:** Đã qua rà soát thiết kế — chờ phê duyệt

---

## 1. Bối Cảnh & Mục Tiêu (Intent & Why)

### 1.1. Lý do thực hiện
Dự án **BDU Tự Học** hiện vận hành theo mô hình 2 tầng gộp: một service `postgres` làm cơ sở dữ liệu và một service `bdu-hub` duy nhất đóng gói chung React SPA (`client/`), toàn bộ tài nguyên tĩnh (`public/`), Express API (`src/`), WebSocket realtime, các job nền, bộ công cụ .NET WordFmt (`bin/wordfmt/`) và Playwright Chromium trong cùng một `Dockerfile` và một `package.json`.

Mô hình gộp này gây ra nhiều bất tiện khi vận hành:
- Sửa đổi giao diện nhỏ cũng buộc phải rebuild lại cả Docker image backend nặng (chứa .NET 10 runtime, `postgresql-client` và Playwright Chromium).
- Dependency giữa Frontend (`react`, `vite`, `three`, `chart.js`) và Backend (`express`, `pg`, `ws`, `sharp`, `playwright`, `discord.js`) trộn lẫn trong cùng một `package.json`.
- Tồn tại các điểm dính chéo ngầm giữa tầng giao diện và tầng xử lý:
  - `client/src/` import trực tiếp 3 module từ `src/` (`feature-groups.js`, `grammar-answers.js`, `quiz-data.js`).
  - `src/utils/docx-graduation-cover.js` đọc logo trực tiếp từ `public/assets/images/logo-hao-quang-transparent.png`.
  - `src/services/killer-sudoku-realtime.service.js` đọc dữ liệu câu đố từ `public/killer-sudoku/js/puzzles.js`.
  - `AssetHistoryService` và `MetaController.getVersion` ở backend đọc trực tiếp `dist/client/` trên cùng filesystem container.

Mục tiêu của đợt tái cấu trúc là chuẩn hóa lại toàn bộ cấu trúc dự án trên nhánh mới thành kiến trúc **web 3 tầng tách bạch: 1 Frontend – 1 Backend – 1 Database**, giúp vận hành hệ thống chuẩn mực hơn, tách biệt rạch ròi trách nhiệm, dependency, Docker image và mạng nội bộ giữa các tầng (chạy tốt cả trên 1 VPS qua Docker Compose lẫn tách 3 máy trên AWS).

### 1.2. Mục tiêu cần đạt (Goals)
1. **Tách bạch 3 tầng ở cả 4 lớp:** cấu trúc thư mục mã nguồn (`frontend/`, `backend/`, `database/`, kèm `shared/`), khai báo dependency (`package.json` theo npm workspaces), Docker image (`frontend/Dockerfile`, `backend/Dockerfile`, `postgres:16-alpine`), và mạng nội bộ Docker (`frontend-net`, `backend-net`).
2. **Độc lập vòng đời build/deploy:** thay đổi giao diện chỉ cần rebuild và restart container `frontend` (nhẹ, nhanh), không làm gián đoạn hay rebuild container `backend`; hỗ trợ linh hoạt từ 1 VPS (`BACKEND_UPSTREAM=http://backend:3000`) đến tách riêng EC2 FE – EC2 BE – RDS/EC2 DB trên AWS.
3. **Một điểm vào duy nhất (Same-Origin):** container `frontend` (Nginx Alpine) là cửa ngõ duy nhất nhận traffic từ reverse proxy/ALB bên ngoài, trực tiếp phục vụ SPA/tĩnh và proxy các đường dẫn API/WebSocket/Media sang `BACKEND_UPSTREAM`.
4. **Dọn sạch phần cổng cũ & `/killer-sudoku`:** loại bỏ hoàn toàn 3 file cổng vanilla-JS cũ (`public/index.html`, `public/js/app.js`, `public/js/api.js`) để `frontend/public/` không xung đột với `publicDir: 'public'` của Vite, đồng thời loại bỏ hoàn toàn `/killer-sudoku` khỏi FE, BE, WebSocket, static và test.
5. **Bảo toàn tuyệt đối dữ liệu & tính liên tục vận hành:** giữ nguyên volume PostgreSQL `bdu-postgres-data`, tên service `postgres` và toàn bộ lịch sử migration `001..077` để tương thích với hệ thống đang chạy trên VPS.

### 1.3. Ngoài phạm vi (Non-goals)
- Không tách đa domain / CORS giữa FE và BE (giữ same-origin qua Nginx proxy của tầng FE).
- Không chuyển sang Kubernetes hay tách thành 3 Git repository độc lập.
- Không thay đổi kiến trúc WebSocket in-memory (service `backend` vẫn giữ `deploy.replicas: 1` với `CommunityRealtime` và `EntertainmentGameService`).
- Không thay đổi logic nghiệp vụ của các phân hệ hiện có (ngoại trừ việc gỡ bỏ `/killer-sudoku` và 3 file cổng vanilla-JS cũ).
- Không viết migration `DROP TABLE killer_sudoku_progress` trong đợt này; chỉ gỡ mã ứng dụng và giữ nguyên file migration lịch sử `063_killer_sudoku_progress.sql` để tránh lệch checksum/ledger trên database production.

### 1.4. Tiêu chí thất bại cần tránh (Anti-goals)
- Làm mất dữ liệu PostgreSQL hoặc làm gãy biến môi trường `.env` (`DATABASE_URL`, `MIGRATION_DATABASE_URL`, `BACKUP_DATABASE_URL`) do đổi tên volume hoặc service DB.
- Container `frontend` có khả năng kết nối mạng trực tiếp tới `postgres` (vi phạm nguyên tắc cách ly 3 tầng).
- Container `backend` vẫn cài thừa dependency frontend hoặc vẫn giữ mã phục vụ SPA/HTML.
- Làm gãy luồng kiểm thử an toàn (`npm test`, `npm run ci`) hoặc làm mất cơ chế fail-closed chống chạy test nhầm vào `.env`/DB thật.

---

## 2. Các Phương Án Đã Cân Nhắc (Approaches)

### 2.1. Hướng giao tiếp FE – BE (Đã chốt: Hướng 1)
- **Hướng 1 — Cùng 1 domain, Nginx ở tầng FE reverse-proxy sang BE (Đã chọn):** Người dùng chỉ kết nối tới `frontend` (Nginx). Nginx trả React SPA và tài nguyên tĩnh, đồng thời chuyển tiếp `/api/*`, `/ws/*`, `/media/*`, `/deploy` qua mạng nội bộ sang `${BACKEND_UPSTREAM}` (mặc định `http://backend:3000`). Ưu điểm: không phát sinh CORS, WebSocket WSS/Upgrade và các luồng same-origin giữ nguyên ổn định, ẩn hoàn toàn `backend` và `postgres` khỏi Internet.
- **Hướng 2 — Tách 2 domain/origin riêng (Loại):** Đòi hỏi cấu hình CORS, `WS_ALLOWED_ORIGINS`, quản lý 2 điểm vào TLS/proxy và biến cấu hình API cross-origin trên FE mà không cần thiết cho mục tiêu vận hành hiện tại.

### 2.2. Cấu trúc tổ chức dự án (Đã chốt: Cách 1)
1. **Cách 1 — Monorepo 3 tầng bằng npm workspaces (`frontend/`, `backend/`, `database/`, `shared/`) (Đã chọn):**
   - Tách rạch ròi thư mục, `package.json`, `Dockerfile` cho từng tầng; dùng chung 1 `package-lock.json` và 1 workspace `@bdu/shared` cho 3 module JS thuần.
   - Đánh đổi: phải cập nhật đường dẫn import và đường dẫn file trong `tests/`, `scripts/` và `.github/workflows/ci.yml`.
2. **Cách 2 — Giữ nguyên cây thư mục cũ, chỉ tách 2 Dockerfile (Loại):**
   - Nhanh hơn nhưng dependency FE/BE vẫn trộn chung trong 1 `package.json`, cấu trúc thư mục gốc không gọn sạch đúng chuẩn 3 tầng.
3. **Cách 3 — 3 thư mục hoàn toàn độc lập không dùng npm workspace (Loại):**
   - Tốn công quản lý 3 `package-lock.json` riêng, phải nhân bản hoặc chuyển API cho 3 module dùng chung, dev local và CI phức tạp hơn.

---

## 3. Kiến Trúc Mục Tiêu 3 Tầng (Target Architecture)

### 3.1. Sơ đồ kết nối & cách ly mạng

```text
Internet / Cloudflare / ALB / Host Reverse Proxy (Caddy / Nginx)
                          │
                          ▼  (127.0.0.1:${FRONTEND_PORT:-3000} -> 80)
              ┌───────────────────────┐
              │   Tầng 1: frontend    │  (nginx:1.27-alpine)
              │  bdu-tu-hoc-frontend  │  Phục vụ SPA, /admin, /games, /admin-tool,
              └───────────┬───────────┘  /app-assets (cache volume), GET /api/version
                          │
                 network: frontend-net (hoặc Private Subnet AWS)
                          │  (proxy /api, /ws, /media, /deploy -> ${BACKEND_UPSTREAM})
                          ▼
              ┌───────────────────────┐
              │   Tầng 2: backend     │  (Node 22 + .NET 10 + Chromium + pg_dump)
              │   bdu-tu-hoc-backend  │  Express API, WS /ws/community, Jobs, WordFmt
              └───────────┬───────────┘  [Không publish port ra Internet]
                          │
                 network: backend-net (internal: true / Private Subnet AWS)
                          │  (TCP 5432 -> postgres:5432 / RDS)
                          ▼
              ┌───────────────────────┐
              │   Tầng 3: postgres    │  (postgres:16-alpine / AWS RDS)
              │     bdu-tu-hoc-db     │  Volume: bdu-postgres-data
              └───────────────────────┘  [Không publish port ra Internet]
```

### 3.2. Phân tách mạng & dịch vụ trong `docker-compose.yml` (1 VPS / Local)
- **`frontend-net` (bridge):** chỉ có `frontend` và `backend` (cùng `bdu-notifier-bot` nếu bật profile `bot` để gọi `INTERNAL_API_URL=http://backend:3000`).
- **`backend-net` (bridge, `internal: true`):** chỉ có `backend`, `postgres`, và các service phụ trợ (`bdu-notifier-bot`, `bdu-db-backup`) khi bật profile. `frontend` **tuyệt đối không** nằm trong `backend-net`.
- **Tên dịch vụ & bảo toàn dữ liệu:**
  - `postgres` (`container_name: bdu-tu-hoc-db`): giữ nguyên tên service `postgres` và named volume `bdu-postgres-data` để không phá vỡ chuỗi kết nối `DATABASE_URL`, `MIGRATION_DATABASE_URL`, `BACKUP_DATABASE_URL` và dữ liệu hiện có trên VPS. Không mở port ra host.
  - `backend` (`container_name: bdu-tu-hoc-backend`): `deploy.replicas: 1`, `stop_grace_period: 40s`, healthcheck gọi `http://127.0.0.1:3000/api/health`, `depends_on: postgres (service_healthy)`. Không mở port ra host.
  - `frontend` (`container_name: bdu-tu-hoc-frontend`): bind `127.0.0.1:${FRONTEND_PORT:-3000}:80`, truyền env `BACKEND_UPSTREAM=${BACKEND_UPSTREAM:-http://backend:3000}`, `depends_on: backend (service_healthy)`, mount volume `./data/client-assets:/var/cache/bdu-client-assets`, healthcheck `wget -qO- http://127.0.0.1/healthz`.
  - **Dịch vụ phụ trợ theo Compose `profiles`:**
    - `bdu-notifier-bot` gắn `profiles: ["bot"]`, build từ `backend/Dockerfile`, chạy `node backend/scripts/discord-bot.js`.
    - `bdu-db-backup` gắn `profiles: ["backup"]`, build từ `backend/Dockerfile`, chạy `node backend/scripts/db-backup-scheduler.js`.
    - Nhờ vậy `docker compose up -d` mặc định khởi chạy đúng 3 container của 3 tầng (`frontend`, `backend`, `postgres`).

### 3.3. Triển khai tách máy trên AWS (EC2 FE – EC2 BE – RDS / EC2 DB)
Nhờ tham số hóa `BACKEND_UPSTREAM` trong `frontend/nginx.conf.template`, cùng một bộ image Docker có thể chạy nguyên vẹn trên mô hình **3 máy/dịch vụ tách biệt trên AWS**:
- **EC2 Frontend (Public Subnet hoặc sau ALB/CloudFront):**
  - Chạy container từ `frontend/Dockerfile` (map `80:80` hoặc sau ALB TLS).
  - Truyền biến môi trường `BACKEND_UPSTREAM=http://<private-ip-ec2-be>:3000` (hoặc internal DNS/ALB nội bộ).
  - Security Group: chỉ nhận `80/443` từ Internet/ALB; outbound TCP `3000` tới Security Group của EC2 Backend.
- **EC2 Backend (Private Subnet):**
  - Chạy container từ `backend/Dockerfile` với `ports: ["3000:3000"]` (hoặc lắng nghe trên IP private của máy).
  - Security Group: **chỉ** cho phép inbound TCP `3000` từ Security Group của EC2 Frontend (không mở ra Internet).
  - Cấu hình `TRUST_PROXY=true`, `WS_TRUST_PROXY=true`, `DATABASE_URL=...`, và bật `DATABASE_SSL=true` nếu nối tới AWS RDS.
- **Database (Private Subnet — AWS RDS PostgreSQL 16 hoặc EC2 DB chạy `postgres:16-alpine`):**
  - Security Group: **chỉ** cho phép inbound TCP `5432` từ Security Group của EC2 Backend.
  - EC2 Frontend hoàn toàn không có tuyến mạng và không có credential chạm tới Database.

---

## 4. Cấu Trúc Thư Mục & Workspace

```text
bdu-tu-hoc/
├── package.json                 # Root npm workspaces: ["shared", "frontend", "backend"]
├── package-lock.json            # Lockfile duy nhất cho toàn monorepo
├── docker-compose.yml           # 3 tầng mặc định + profiles ["bot"], ["backup"]
├── docker-compose.test.yml      # Postgres + MinIO local phục vụ integration test
├── ecosystem.config.cjs         # PM2 fallback trỏ tới ./backend/server.js
├── .env.example                 # Bổ sung FRONTEND_PORT, BACKEND_UPSTREAM; giữ tương thích biến cũ
├── shared/                      # Workspace @bdu/shared (ESM thuần, 0 dependency ngoài)
│   ├── package.json
│   └── src/
│       ├── feature-groups.js    # Nguồn sự thật taxonomy tính năng (đã bỏ /killer-sudoku)
│       ├── grammar-answers.js   # Chấm đáp án ngữ pháp dùng chung FE/BE/import
│       └── quiz-data.js         # Parse/validate/grade quiz bdu-quiz/v1 dùng chung FE/BE
├── frontend/                    # Workspace @bdu/frontend
│   ├── package.json             # Chỉ dependency FE (React, Vite, Router, Query, Chart.js, Three, ESLint, Vitest, jsdom)
│   ├── Dockerfile               # Node 22 build Vite -> nginx:1.27-alpine
│   ├── nginx.conf.template      # Template Nginx dùng ${BACKEND_UPSTREAM}, SPA fallback, cache phân tầng, /api/version
│   ├── docker-entrypoint.d/
│   │   └── 40-sync-asset-history.sh
│   ├── vite.config.js           # publicDir: 'public', build ra frontend/dist/, dev proxy tới http://127.0.0.1:3000
│   ├── vitest.config.js         # Chạy ../tests/frontend/**/*.test.{js,jsx}
│   ├── eslint.config.js         # Lint frontend/src, vite.config.js, vitest.config.js
│   ├── index.html               # Portal React entry
│   ├── admin.html               # Admin Dashboard React entry
│   ├── src/                     # Toàn bộ client/src cũ (đã bỏ KillerSudoku & dùng @bdu/shared)
│   └── public/                  # Static còn dùng: assets/, css/, games/, guides/, admin-tool.html, js/admin-tool.js, js/interactions.js (đã xóa killer-sudoku/ và 3 file cổng cũ index.html, js/app.js, js/api.js)
├── backend/                     # Workspace @bdu/backend
│   ├── package.json             # Chỉ dependency BE (Express, pg, ws, R2 S3, Sharp, Playwright, Discord, Cheerio...)
│   ├── Dockerfile               # Node 22 + .NET 10 runtime + postgresql-client + Playwright Chromium
│   ├── server.js                # Bootstrap HTTP + CommunityRealtime + EntertainmentGameService + startJobs
│   ├── src/                     # Toàn bộ src cũ (API thuần, đã bỏ static/SPA, AssetHistoryService, KillerSudoku)
│   ├── assets/                  # assets/wordfmt/ (chứa bdu-cover-logo.png + logo-hao-quang-transparent.png)
│   ├── bin/wordfmt/             # Binary WordFmt .NET
│   ├── profiles/                # JSON profile WordFmt
│   └── scripts/                 # Script vận hành/CLI backend (migrate*, db-backup*, db-dump/restore, sync-rankings, odp-sync, discord-bot, import/export, fb-import, vps-metrics)
├── database/                    # Tầng Database
│   ├── migrations/              # Toàn bộ SQL migrations (001..077)
│   ├── init/                    # Script khởi tạo DB mới (tùy chọn, có .gitkeep)
│   └── README.md                # Tài liệu quản trị schema, role và backup/restore drill
├── scripts/                     # Test runner & repo tooling (run-safe-tests.mjs, run-explicit-suite.mjs, test-manifest.mjs, test-environment.mjs, run-command.mjs, inf1003-*, embed-guide-local.mjs, import-student-model.mjs)
├── tests/                       # Bộ test ở root (tests/frontend/* + Node unit/contract/integration tests)
├── data/                        # Dữ liệu runtime (gitignored) + seed data (practice-banks/, grammar-practice-extra/)
└── docs/
```

### Nguyên tắc gói `@bdu/shared`
- Chứa 3 file thuần JavaScript không phụ thuộc DOM, không phụ thuộc Node API hay DB:
  - `@bdu/shared/feature-groups` (`shared/src/feature-groups.js`)
  - `@bdu/shared/grammar-answers` (`shared/src/grammar-answers.js`)
  - `@bdu/shared/quiz-data` (`shared/src/quiz-data.js`)
- `shared/package.json` khai báo `"exports"` rõ ràng cho từng subpath trên và không có `dependencies`.
- Cả `frontend/package.json` và `backend/package.json` khai báo `"@bdu/shared": "*"` để npm workspaces resolve nhất quán cả khi chạy local, chạy test, lẫn trong từng `Dockerfile`.

---

## 5. Thiết Kế Chi Tiết Từng Tầng

### 5.1. Tầng 1 — Frontend (`frontend/`)

#### Dọn bỏ 3 file cổng vanilla-JS cũ
- Xóa hẳn `public/index.html`, `public/js/app.js`, và `public/js/api.js` (không chuyển sang `frontend/public/`).
- Chỉ giữ trong `frontend/public/` các tài nguyên đang dùng thật: `assets/`, `css/`, `games/`, `guides/`, `admin-tool.html`, `js/admin-tool.js`, và `js/interactions.js`.
- Nhờ không còn `public/index.html`, `frontend/vite.config.js` có thể dùng chuẩn `publicDir: 'public'` của Vite mà không bị ghi đè mất entry `frontend/index.html` của React SPA.

#### Build & Dev (`frontend/vite.config.js`)
- `root` là thư mục `frontend/`, `publicDir: 'public'`, `build.outDir: 'dist'`, `build.assetsDir: 'app-assets'`.
- `buildMetaPlugin()` giữ nguyên nhiệm vụ:
  - Nhúng `<meta name="bdu-build" content="${BUILD_ID}" />` vào HTML.
  - Gắn `?v=${BUILD_ID}` vào các `<link href="/css/...css">`.
  - Xuất file `frontend/dist/build.json` với payload `{ "result": true, "build_id": "<BUILD_ID>" }` để endpoint `GET /api/version` trả đúng cấu trúc mà `useBuildUpdate.js` và healthcheck mong đợi.
- Dev server (port `5173`):
  - Giữ `adminDevRewritePlugin` cho `/admin` và `/admin/*`, bổ sung middleware dev rewrite cho `/games`, `/games/*` về `/games/index.html` và `/admin-tool` về `/admin-tool.html` giống hành vi Nginx production.
  - Proxy sang `http://127.0.0.1:3000` chỉ cho các đường dẫn thuộc tầng Backend: `/api`, `/ws`, `/media`, `/deploy`.

#### Production Runtime (`frontend/Dockerfile` & `frontend/nginx.conf.template`)
- **Multi-stage Dockerfile:**
  - Stage `build` (`node:22-bookworm-slim`): copy `package.json`, `package-lock.json`, `shared/package.json`, `frontend/package.json`, `backend/package.json` (để `npm ci` khớp lockfile workspace, cài cho `@bdu/frontend` và `@bdu/shared`), copy `shared/` và `frontend/`, chạy `npm run build --workspace=@bdu/frontend`.
  - Stage `runtime` (`nginx:1.27-alpine`):
    - Thiết lập mặc định `ENV BACKEND_UPSTREAM=http://backend:3000` và **`ENV NGINX_ENVSUBST_FILTER=^BACKEND_UPSTREAM$`** để script `20-envsubst-on-templates.sh` có sẵn của `nginx:alpine` **chỉ** thay thế `${BACKEND_UPSTREAM}` khi container khởi động, giữ nguyên toàn bộ biến runtime của Nginx (`$uri`, `$http_upgrade`, `$host`, `$remote_addr`, `$proxy_add_x_forwarded_for`, `$scheme`).
    - Copy `frontend/dist/` vào `/usr/share/nginx/html/`.
    - Copy `frontend/nginx.conf.template` vào `/etc/nginx/templates/default.conf.template`.
    - Copy `frontend/docker-entrypoint.d/40-sync-asset-history.sh` vào `/docker-entrypoint.d/` (quyền thực thi `+x`).
- **Quy tắc định tuyến trong `frontend/nginx.conf.template` (đúng thứ tự ưu tiên):**
  1. `location = /healthz`: trả `200 "ok"` (`text/plain`) cho Docker healthcheck.
  2. `location = /api/version`: phục vụ trực tiếp file `/usr/share/nginx/html/build.json` với `default_type application/json;` và `add_header Cache-Control "no-store" always;`. Khi cập nhật FE, `build_id` mới có hiệu lực ngay mà không cần restart Backend.
  3. `location /api/`: `proxy_pass ${BACKEND_UPSTREAM};`, giữ nguyên `Host`, `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto`, `X-Forwarded-Host`; `client_max_body_size 25m;` (đáp ứng upload WordFmt/ảnh); `proxy_buffering off;` và `proxy_read_timeout 600s;` để SSE (live log survey/english/enrollment) không bị đệm.
  4. `location = /deploy`: `proxy_pass ${BACKEND_UPSTREAM};` (bảo toàn endpoint deploy INF1003).
  5. `location /ws/`: `proxy_pass ${BACKEND_UPSTREAM};`, `proxy_http_version 1.1`, header `Upgrade $http_upgrade`, `Connection "upgrade"`, `proxy_read_timeout 3600s`, kèm `add_header Cache-Control "no-transform" always;` và `add_header X-Accel-Buffering "no" always;` (tránh CDN/WAF nén hỏng frame WebSocket).
  6. `location /media/`: `proxy_pass ${BACKEND_UPSTREAM};` (stream `/media/r2/*` hoặc trả JSON 404 từ Backend, tuyệt đối không fallback về HTML).
  7. `location /app-assets/`: `try_files $uri @asset_history;` với `Cache-Control: public, max-age=31536000, immutable` và `X-Content-Type-Options: nosniff`. Location `@asset_history` tìm tiếp trong `/var/cache/bdu-client-assets/` rồi mới trả `404` nếu không tồn tại.
  8. `location = /admin-tool` và `location = /admin-tool/`: phục vụ `/usr/share/nginx/html/admin-tool.html` với `Cache-Control: no-cache, must-revalidate`.
  9. `location ^~ /games`: tắt `absolute_redirect off;`, không tự 301 `/games` → `/games/`, phục vụ file tĩnh trong `/games/` với `Cache-Control: no-cache, no-store, must-revalidate`, và fallback đường dẫn không có phần mở rộng về `/games/index.html` (`Cache-Control: no-store`).
  10. `location ^~ /admin`: nếu đường dẫn có phần mở rộng file lạ (`\.[^/]+$`) thì trả `404`, ngược lại phục vụ `/usr/share/nginx/html/admin.html` (`Cache-Control: no-store`).
  11. Tài nguyên tĩnh có phần mở rộng (`.css`, `.js`, `.html`, `.sh`, `.ps1` dùng `Cache-Control: no-cache, must-revalidate`; ảnh/font/model `.glb`/vendor khác dùng `Cache-Control: public, max-age=3600`; file thiếu trả `404`).
  12. `location /`: `try_files $uri /index.html;` với `Cache-Control: no-store` trên `index.html`.
- **Giữ chunk cũ ở tầng FE (`docker-entrypoint.d/40-sync-asset-history.sh`):**
  - Chuyển trách nhiệm giữ chunk cũ của `AssetHistoryService` sang entrypoint script khi container Nginx khởi động: nếu `CLIENT_ASSET_HISTORY_ENABLED != false`, copy các file mới trong `/usr/share/nginx/html/app-assets/` sang `/var/cache/bdu-client-assets/` (chỉ copy file chưa tồn tại) và xóa các file trong `/var/cache/bdu-client-assets/` cũ hơn `CLIENT_ASSET_HISTORY_DAYS` ngày (mặc định 30).

### 5.2. Tầng 2 — Backend (`backend/`)

#### Tách thuần API & Media (`backend/src/app.js`)
- `createApp()` chỉ xử lý tầng ứng dụng backend:
  - Giữ: `trust proxy`, `express.json`/`urlencoded` (`10mb`), `attachRequestContext`, `TrafficService.middleware()`, `/media/r2/*` + 404 catch-all `/media`, rate limiters (`/api/login`, `/api/rankings`, `/api/odp`, `/api/telemetry/events`, `/api`), `createServiceLockGuard`, `app.use('/api', apiRoutes)`, `app.post('/deploy', ...)`, temp cleanup timer (`WordFmtService.cleanOldTempFiles()`), và Global Error Handler.
  - Thay fallback SPA `app.get('*', sendFile(index.html))` bằng JSON 404 catch-all (`{ result: false, message: 'Endpoint not found' }`).
  - Gỡ bỏ hoàn toàn: mọi cấu hình `clientDistDir`, `hasReactClientBuild`, `/app-assets`, `AssetHistoryService`, `public/`, `/games`, `/admin-tool`, `/admin`, và toàn bộ nhánh `/killer-sudoku`.

#### Chuẩn hóa đường dẫn nội bộ Backend (độc lập với `process.cwd()`)
Để backend chạy đúng bất kể khởi động từ repo root (`node backend/server.js`) hay từ trong `backend/` (`npm --workspace=@bdu/backend start`, Docker `/app/backend`):
- `backend/src/config/load-env.js`: ưu tiên đọc `.env` ở `process.cwd()`, nếu không có thì fallback lên repo root (`path.resolve(__dirname, '../../..', '.env')`); giữ nguyên cơ chế fail-closed với `isTestEnvironment()` và `isDirectTestEntry()`.
- `backend/src/services/wordfmt.service.js`: xác định `BACKEND_ROOT = path.resolve(__dirname, '../..')`; trỏ `DLL_PATH = path.join(BACKEND_ROOT, 'bin', 'wordfmt', 'wordfmt.dll')`, `PROFILES_DIR = path.join(BACKEND_ROOT, 'profiles')`, `TEMP_DIR = process.env.WORDFMT_TEMP_DIR ? path.resolve(process.env.WORDFMT_TEMP_DIR) : path.join(BACKEND_ROOT, 'temp')`.
- `backend/src/utils/docx-graduation-cover.js`: copy `logo-hao-quang-transparent.png` vào `backend/assets/wordfmt/` và đọc qua `new URL('../../assets/wordfmt/logo-hao-quang-transparent.png', import.meta.url)` (fallback `bdu-cover-logo.png`), không đọc chéo sang `frontend/public/`.
- `backend/src/services/identity-admin.service.js` và `identity-presentation.service.js`: đọc `identity-items.json` qua `new URL('../config/identity-items.json', import.meta.url)` thay vì `process.cwd()`.
- `backend/src/modules/meta/meta.controller.js`: `getVersion()` đọc từ `process.env.BUILD_ID` (fallback `null`), bỏ đọc `dist/client/build.json`.
- `backend/src/jobs/index.js`: gỡ `AssetHistoryService.start()` / `stop()`.
- `backend/scripts/migrate.js`, `migrate-baseline.js`, `migration-fingerprint.js`: đọc thư mục migration từ `process.env.MIGRATIONS_DIR || path.resolve(__dirname, '../../database/migrations')`.

#### `backend/Dockerfile`
- Giữ nền `node:22-bookworm-slim` + `mcr.microsoft.com/dotnet/runtime:10.0`, cài `postgresql-client` và Playwright Chromium.
- Cài dependency **chỉ cho workspace backend & shared** (`--omit=dev`), không cài React/Vite/Three/Chart.js.
- Copy `shared/`, `backend/`, `database/migrations/` (và thư mục `data/practice-banks/`, `data/grammar-practice-extra/` nếu chạy script import trong container). Tuyệt đối không copy `frontend/` hay chạy `vite build`.
- Thiết lập `WORKDIR /app` (chạy `CMD ["node", "backend/server.js"]`) và smoke-check `node --version && dotnet --list-runtimes && pg_dump --version && pg_restore --version`.
- Trong `docker-compose.yml`, mount volume `./temp:/app/backend/temp` (hoặc đặt `WORDFMT_TEMP_DIR=/app/temp`), `./data/backups:/app/data/backups`, `./data/inf1003-scripts:/app/data/inf1003-scripts:ro`, `./data/vps-telemetry:/app/data/vps-telemetry:ro`.

### 5.3. Tầng 3 — Database (`database/`)
- Gom toàn bộ `migrations/*.sql` (001..077) sang `database/migrations/`.
- Tạo `database/init/` (mặc định có `.gitkeep`) để có thể gắn vào `/docker-entrypoint-initdb.d` nếu khởi tạo cụm DB mới từ đầu.
- Tạo `database/README.md` chuẩn hóa hướng dẫn: migrate (`npm run db:migrate`), phân quyền 3 role tách biệt (`runtime`, `migration`, `backup`), và quy trình backup/restore drill.
- Trong `docker-compose.yml`: service `postgres` (`postgres:16-alpine`), volume `bdu-postgres-data:/var/lib/postgresql/data`, chỉ gắn network `backend-net`.

---

## 6. Phạm Vi Gỡ Bỏ Hoàn Toàn `/killer-sudoku`

Toàn bộ tài nguyên, endpoint và bài test của `/killer-sudoku` được xóa sạch trong đợt tái cấu trúc này:

1. **Frontend:**
   - Xóa toàn bộ thư mục `public/killer-sudoku/` (không đưa sang `frontend/public/`).
   - Xóa `client/src/features/games/KillerSudokuPage.jsx` (và CSS liên quan nếu chỉ dùng cho trang này).
   - Gỡ mục `/killer-sudoku` khỏi `frontend/src/app/navigation.js`, `frontend/src/app/routes.jsx`, `frontend/src/app/serviceGroups.js`, và `frontend/src/layouts/AppLayout.jsx`.
2. **Shared:**
   - Xóa `'/games/killer-sudoku'` và `'/killer-sudoku'` khỏi nhóm `ttcds` trong `shared/src/feature-groups.js`.
3. **Backend:**
   - Xóa `src/services/killer-sudoku.service.js` và `src/services/killer-sudoku-realtime.service.js`.
   - Gỡ `KillerSudokuRealtime.attach(server)` khỏi `backend/server.js`.
   - Gỡ `readCookieToken`, `requireTtcdsForSudokuEntry` và các route `/killer-sudoku*` khỏi `backend/src/app.js`.
   - Gỡ `getKillerSudokuProgress` và `saveKillerSudokuProgress` khỏi `backend/src/modules/games/games.controller.js` cùng 2 route `/games/killer-sudoku/progress` trong `backend/src/routes/games.routes.js`.
   - Gỡ rule dịch hành động `/killer-sudoku` và `/api/games/killer-sudoku` khỏi `backend/src/modules/admin/action-translator.js`.
4. **Tests:**
   - Xóa `tests/test-killer-sudoku-progress.js` và gỡ khỏi `scripts/test-manifest.mjs`.
   - Cập nhật `tests/frontend/routing-contract.test.js` bỏ `/killer-sudoku` khỏi danh sách route kiểm tra.
5. **Database:**
   - **Giữ nguyên** `database/migrations/063_killer_sudoku_progress.sql` trong lịch sử migration để không làm sai lệch migration ledger trên DB production.

---

## 7. Vận Hành, CI/CD & Kiểm Thử

### 7.1. Phát triển cục bộ (Local Development)
- `npm run dev:server`: chạy `node --watch backend/server.js` (cổng `3000`).
- `npm run dev:client`: chạy `npm run dev --workspace=@bdu/frontend` (Vite cổng `5173`, proxy `/api`, `/ws`, `/media`, `/deploy` về `127.0.0.1:3000`).
- `npm run dev`: chạy `npm run db:migrate && npm run dev:server`.
- Các script tiện ích (`db:migrate`, `db:backup`, `rankings:sync`, `odp:sync`, `bot`...) giữ nguyên tên lệnh ở root `package.json` và ủy quyền sang `backend/scripts/...`.

### 7.2. Triển khai Production (Docker Compose & AWS đa máy)
- Dựng đủ 3 tầng mặc định trên 1 VPS: `docker compose up -d --build` (khởi chạy `postgres`, `backend`, `frontend`).
- Cập nhật riêng giao diện: `docker compose up -d --build frontend` (không rebuild/restart `backend`).
- Triển khai tách máy trên AWS: chạy `frontend` trên EC2 FE với `BACKEND_UPSTREAM=http://<private-ip-ec2-be>:3000`, chạy `backend` trên EC2 BE mở TCP `3000` chỉ cho Security Group FE, và nối tới RDS/EC2 DB trong Private Subnet (chỉ mở TCP `5432` cho Security Group BE).
- Chạy migration/backup/drill: `docker compose run --rm backend npm run db:migrate`, `docker compose run --rm backend npm run db:backup -- --pre-deploy`.
- Bật service phụ trợ khi cần: `docker compose --profile bot up -d bdu-notifier-bot` và `docker compose --profile backup up -d bdu-db-backup`.

### 7.3. CI (`.github/workflows/ci.yml`)
- Job `verify`: giữ chuỗi `npm ci` → `npm run lint:frontend` → `npm run test:frontend` → `npm run test:node` → `npm run build:client` (upload artifact `frontend/dist`).
- Job `docker`: build độc lập cả **2 image** (`frontend/Dockerfile` và `backend/Dockerfile`, dùng build context `.` tại root) để phát hiện sớm lỗi build ở từng tầng.

### 7.4. Kiểm thử & Bảo đảm chất lượng (Tách smoke độc lập FE / BE)
- **Vị trí `tests/`:** giữ thư mục `tests/` và test runner (`scripts/run-safe-tests.mjs`, `scripts/run-explicit-suite.mjs`, `scripts/test-manifest.mjs`) tại root để không làm gián đoạn các contract test kiểm tra chéo giữa FE, BE và shared.
- **Cập nhật đường dẫn:** cập nhật toàn bộ đường dẫn `import` và đọc file trong `tests/` sang cấu trúc mới (`backend/src/...`, `frontend/src/...`, `shared/src/...`, `database/migrations/...`).
- **Xử lý 15 `SAFE_NODE_TESTS` đang đọc bộ cổng cũ (`public/index.html`, `public/js/app.js`, `public/js/api.js`):**
  - Xóa các bài test chỉ dùng để kiểm tra giao diện/mã nguồn cổng vanilla-JS cũ đã bị gỡ (như `test-legacy-security-contract.js` và các assert đọc DOM/JS cũ).
  - Các assert về quy tắc nghiệp vụ/bảo mật/không mock data vẫn còn giá trị sẽ được chuyển sang kiểm tra trực tiếp trên React (`frontend/src/`) hoặc module Backend (`backend/src/`), đồng thời cập nhật `scripts/test-manifest.mjs` sạch sẽ.
- **Tách kiểm tra routing E2E sang 2 lớp độc lập (không cần bật Docker trong `test:e2e`):**
  - **Backend API smoke (`npm run test:e2e` / `tests/e2e-routing-smoke.js`):** khởi động `backend/server.js`, xác minh `/api/health`, `/api/version` (khi có `BUILD_ID`), `/api/does-not-exist` trả `404` JSON, `/media/does-not-exist` trả `404` JSON, và các đường dẫn non-API như `/gpa` trả `404` JSON (khẳng định Backend không còn phục vụ SPA/HTML).
  - **Frontend, Nginx & 3-tier contract check (trong `npm run test:node` + `npm run build:client`):**
    - Kiểm tra `frontend/nginx.conf.template` (thứ tự `location`, `proxy_pass ${BACKEND_UPSTREAM}`, header cache phân tầng, không 301 `/games`, WebSocket `no-transform` & Upgrade, `/api/version` từ `build.json`, fallback `@asset_history`), `frontend/Dockerfile` (`NGINX_ENVSUBST_FILTER`), và `frontend/docker-entrypoint.d/40-sync-asset-history.sh`.
    - Kiểm tra sản phẩm sau `npm run build:client` (`frontend/dist/index.html`, `admin.html`, `build.json`, `games/index.html`, `admin-tool.html`, `css/style.css`, `app-assets/`).
    - Kiểm tra cách ly 3 tầng: `docker-compose.yml` tách `frontend-net` và `backend-net (internal: true)`, `frontend` không nằm trong `backend-net`, `backend` và `postgres` không publish port host, `frontend/package.json` và `backend/package.json` không dính dependency chéo, không còn dấu vết `/killer-sudoku` hay cổng vanilla-JS cũ.
- Chạy xác minh đầy đủ `npm run lint:frontend`, `npm run test:frontend`, `npm run test:node`, `npm run build:client`, và `docker compose config` sau khi tái cấu trúc.

---

## 8. Các Quyết Định Mặc Định (Agent's Calls) & Phần Để Lại Cho Người Triển Khai

### 8.1. Các quyết định mặc định đề xuất trong thiết kế
1. **Nhánh làm việc:** tạo nhánh `refactor/three-tier-architecture` từ `main` sạch; các chỉnh sửa `practice-bank` + `migrations/078_practice_bank_variants.sql` đang dở trên `main` được lưu an toàn vào `git stash`, còn `.aioenglish/` giữ nguyên trên đĩa.
2. **Tương thích VPS & DB:** giữ nguyên tên service `postgres`, volume `bdu-postgres-data`, và mặc định `frontend` bind `127.0.0.1:${FRONTEND_PORT:-3000}:80` để reverse proxy host hiện tại không cần đổi port hay làm mất dữ liệu DB.
3. **Bảo toàn migration ledger:** giữ nguyên `database/migrations/063_killer_sudoku_progress.sql` trong lịch sử migration thay vì xóa hoặc drop bảng cũ ngay.
4. **Dịch vụ phụ trợ qua `profiles`:** giữ `bdu-notifier-bot` và `bdu-db-backup` trong `docker-compose.yml` dưới `profiles` (`bot`, `backup`) để mặc định `docker compose up -d` chạy đúng 3 container cốt lõi (`frontend`, `backend`, `postgres`).
5. **Vị trí thư mục `tests/`:** giữ `tests/` ở repo root vì nhiều contract test đối chiếu đồng thời giữa `frontend/`, `backend/` và `shared/`.
6. **`GET /api/version` tại Nginx FE:** phục vụ trực tiếp `build.json` từ container `frontend` để các bản vá giao diện tự thông báo "có bản mới" ngay mà không phụ thuộc vào vòng đời restart `backend`.
7. **Tham số hóa `BACKEND_UPSTREAM` trong Nginx:** dùng `frontend/nginx.conf.template` với `BACKEND_UPSTREAM=http://backend:3000` và `NGINX_ENVSUBST_FILTER=^BACKEND_UPSTREAM$` để một image FE chạy được cả trên Docker Compose 1 VPS lẫn tách máy EC2 FE – EC2 BE trên AWS.

### 8.2. Phần để lại cho người triển khai (Left to the Builder)
- Thứ tự di chuyển file bằng `git mv` để giữ lịch sử Git sạch nhất có thể.
- Chi tiết tinh chỉnh gzip, buffer size và header bảo mật phụ trợ trong `frontend/nginx.conf.template`.
- Cách triển khai chi tiết shell script trong `frontend/docker-entrypoint.d/40-sync-asset-history.sh`.
- Cập nhật tài liệu vận hành tương ứng trong `README.md` và `.env.example` sau khi chuyển đổi xong.
