import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

// Task 1: Workspace skeleton & dependency isolation
const rootPkg = readJson('package.json');
assert.deepEqual(rootPkg.workspaces, ['shared', 'frontend', 'backend'], 'root package.json must define 3 workspaces');

const sharedPkg = readJson('shared/package.json');
assert.equal(sharedPkg.name, '@bdu/shared');
assert.equal(Object.keys(sharedPkg.dependencies || {}).length, 0, '@bdu/shared must have 0 dependencies');
assert.equal(Object.keys(sharedPkg.devDependencies || {}).length, 0, '@bdu/shared must have 0 devDependencies');
assert.deepEqual(sharedPkg.exports, {
  './feature-groups': './src/feature-groups.js',
  './grammar-answers': './src/grammar-answers.js',
  './quiz-data': './src/quiz-data.js'
});

const frontendPkg = readJson('frontend/package.json');
assert.equal(frontendPkg.name, '@bdu/frontend');
for (const dep of ['@bdu/shared', '@tanstack/react-query', 'chart.js', 'react', 'react-dom', 'react-router-dom', 'three']) {
  assert.ok(frontendPkg.dependencies?.[dep], `frontend missing dependency ${dep}`);
}
for (const forbidden of ['express', 'pg', 'ws', 'playwright', 'sharp', '@aws-sdk/client-s3', 'discord.js', 'nodemailer']) {
  assert.equal(frontendPkg.dependencies?.[forbidden], undefined, `frontend must not depend on ${forbidden}`);
  assert.equal(frontendPkg.devDependencies?.[forbidden], undefined, `frontend devDeps must not depend on ${forbidden}`);
}

const backendPkg = readJson('backend/package.json');
assert.equal(backendPkg.name, '@bdu/backend');
for (const dep of ['@aws-sdk/client-s3', '@bdu/shared', 'adm-zip', 'axios', 'cheerio', 'discord.js', 'express', 'express-rate-limit', 'lru-cache', 'multer', 'nodemailer', 'pg', 'playwright', 'sharp', 'tough-cookie', 'ws']) {
  assert.ok(backendPkg.dependencies?.[dep], `backend missing dependency ${dep}`);
}
assert.equal(backendPkg.dependencies?.['chess.js'], undefined, 'backend must not depend on chess.js');
assert.equal(backendPkg.devDependencies?.['chess.js'], undefined, 'backend devDeps must not depend on chess.js');
for (const forbidden of ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query', 'chart.js', 'three', 'vite', 'vitest']) {
  assert.equal(backendPkg.dependencies?.[forbidden], undefined, `backend must not depend on ${forbidden}`);
  assert.equal(backendPkg.devDependencies?.[forbidden], undefined, `backend devDeps must not depend on ${forbidden}`);
}

const featureGroupsSource = fs.readFileSync(path.join(ROOT, 'shared/src/feature-groups.js'), 'utf8');
assert.doesNotMatch(featureGroupsSource, /killer-sudoku/, 'shared feature-groups must not contain killer-sudoku');
assert.doesNotMatch(featureGroupsSource, /entertainment/, 'shared feature-groups must not contain entertainment');

console.log('✅ Task 1 workspace & shared checks passed.');

// Task 2: Database tier
const dbMigrationsDir = path.join(ROOT, 'database', 'migrations');
assert.equal(fs.existsSync(dbMigrationsDir), true, 'database/migrations must exist');
assert.equal(fs.existsSync(path.join(ROOT, 'migrations')), false, 'root migrations/ must be moved to database/migrations/');
const migrationFiles = fs.readdirSync(dbMigrationsDir).filter((f) => f.endsWith('.sql')).sort();
assert.equal(migrationFiles.length, 83, `expected 83 SQL migrations, got ${migrationFiles.length}`);
assert.ok(migrationFiles.includes('001_academic_rankings.sql'), 'missing 001_academic_rankings.sql');
assert.ok(migrationFiles.includes('063_killer_sudoku_progress.sql'), '063_killer_sudoku_progress.sql must stay intact');
assert.ok(migrationFiles.includes('077_course_practice_bank.sql'), 'missing 077_course_practice_bank.sql');
assert.ok(migrationFiles.includes('078_practice_bank_variants.sql'), 'missing 078_practice_bank_variants.sql');
assert.ok(migrationFiles.includes('084_inf1003_bai3_ami_order.sql'), 'missing 084_inf1003_bai3_ami_order.sql');
assert.equal(fs.existsSync(path.join(ROOT, 'database', 'init', '.gitkeep')), true, 'database/init/.gitkeep must exist');
assert.equal(fs.existsSync(path.join(ROOT, 'database', 'README.md')), true, 'database/README.md must exist');
console.log('✅ Task 2 database tier checks passed.');

// Task 3: Backend pure API & cwd independence
const logoPath = path.join(ROOT, 'backend', 'assets', 'wordfmt', 'logo-hao-quang-transparent.png');
assert.equal(fs.existsSync(logoPath), true, 'backend/assets/wordfmt/logo-hao-quang-transparent.png must exist');
assert.equal(fs.existsSync(path.join(ROOT, 'backend', 'src', 'services', 'killer-sudoku.service.js')), false);
assert.equal(fs.existsSync(path.join(ROOT, 'backend', 'src', 'services', 'killer-sudoku-realtime.service.js')), false);
assert.equal(fs.existsSync(path.join(ROOT, 'backend', 'src', 'services', 'asset-history.service.js')), false);
for (const deletedBackendGame of [
  'backend/src/routes/games.routes.js',
  'backend/src/modules/games',
  'backend/src/services/games',
  'backend/src/services/entertainment-game.service.js',
  'backend/src/config/game-titles.js'
]) {
  assert.equal(fs.existsSync(path.join(ROOT, deletedBackendGame)), false, `${deletedBackendGame} must not exist`);
}

if (!process.env.ENGLISH_ANSWERS_PATH) {
  process.env.ENGLISH_ANSWERS_PATH = path.join(os.tmpdir(), 'bdu-three-tier-test-english-answers.json');
}
const { createApp } = await import('../backend/src/app.js');
const { IdentityPresentationService } = await import('../backend/src/services/identity-presentation.service.js');
const { default: http } = await import('node:http');
const origCwd = process.cwd();
try {
  process.chdir(os.tmpdir());
  const frames = await IdentityPresentationService.listFrameCatalog();
  assert.ok(Array.isArray(frames) && frames.length > 0, 'listFrameCatalog must resolve identity-items.json regardless of cwd');
} finally {
  process.chdir(origCwd);
}
const app = createApp();
const srv = http.createServer(app);
await new Promise((resolve) => srv.listen(0, '127.0.0.1', resolve));
const { port } = srv.address();
try {
  for (const reqPath of ['/gpa', '/api/does-not-exist', '/api/games/killer-sudoku/progress', '/api/entertainment/games', '/media/missing.png']) {
    const res = await fetch(`http://127.0.0.1:${port}${reqPath}`);
    assert.equal(res.status, 404, `${reqPath} on pure backend must return 404 (got ${res.status})`);
    assert.match(res.headers.get('content-type') || '', /application\/json/, `${reqPath} must return JSON 404`);
  }
} finally {
  srv.closeAllConnections?.();
  await new Promise((resolve) => srv.close(resolve));
}
console.log('✅ Task 3 backend pure API & path checks passed.');

// Task 4: Frontend tier, legacy portal removal, killer-sudoku removal, and dist build contract
for (const deletedPath of [
  'frontend/public/index.html',
  'frontend/public/js/app.js',
  'frontend/public/js/api.js',
  'frontend/public/killer-sudoku',
  'frontend/public/games',
  'frontend/src/features/games/KillerSudokuPage.jsx'
]) {
  assert.equal(fs.existsSync(path.join(ROOT, deletedPath)), false, `${deletedPath} must not exist`);
}
for (const requiredDist of [
  'frontend/dist/index.html',
  'frontend/dist/admin.html',
  'frontend/dist/build.json',
  'frontend/dist/admin-tool.html',
  'frontend/dist/css/style.css',
  'frontend/dist/app-assets'
]) {
  assert.equal(fs.existsSync(path.join(ROOT, requiredDist)), true, `${requiredDist} must exist after build`);
}
const distIndex = fs.readFileSync(path.join(ROOT, 'frontend/dist/index.html'), 'utf8');
assert.match(distIndex, /<div id="root"><\/div>/, 'frontend/dist/index.html must be React SPA');
assert.match(distIndex, /<meta name="bdu-build"/, 'frontend/dist/index.html must carry build meta');
assert.doesNotMatch(distIndex, /tab-confession/, 'frontend/dist/index.html must not be overwritten by legacy HTML');
const distBuild = readJson('frontend/dist/build.json');
assert.equal(distBuild.result, true);
assert.ok(typeof distBuild.build_id === 'string' && distBuild.build_id.length > 0, 'build.json must contain non-empty build_id');
console.log('✅ Task 4 frontend tier & build checks passed.');

// Task 5 & 6: Dockerfiles, 3-tier Compose isolation, Nginx template, asset history, and zero killer-sudoku
const compose = fs.readFileSync(path.join(ROOT, 'docker-compose.yml'), 'utf8');
assert.match(compose, /frontend-net:\s*\n\s*driver:\s*bridge/);
assert.match(compose, /backend-net:\s*\n\s*driver:\s*bridge\s*\n\s*internal:\s*true/);
assert.match(compose, /bdu-postgres-data:/);
assert.match(compose, /127\.0\.0\.1:\$\{FRONTEND_PORT:-3000\}:80/);
assert.match(compose, /replicas:\s*1/);
assert.match(compose, /profiles:\s*\["bot"\]/);
assert.match(compose, /profiles:\s*\["backup"\]/);

// Verify frontend service has ONLY frontend-net (never backend-net) and postgres/backend expose NO host ports
const frontendBlock = compose.match(/\n  frontend:\r?\n([\s\S]*?)\n  bdu-notifier-bot:/)?.[1] || '';
assert.match(frontendBlock, /frontend-net/);
assert.doesNotMatch(frontendBlock, /backend-net/);
const postgresBlock = compose.match(/\n  postgres:\r?\n([\s\S]*?)\n  backend:/)?.[1] || '';
assert.doesNotMatch(postgresBlock, /^\s+ports:/m);
const backendBlock = compose.match(/\n  backend:\r?\n([\s\S]*?)\n  frontend:/)?.[1] || '';
assert.doesNotMatch(backendBlock, /^\s+ports:/m);

const feDockerfile = fs.readFileSync(path.join(ROOT, 'frontend/Dockerfile'), 'utf8');
assert.match(feDockerfile, /ENV BACKEND_UPSTREAM=http:\/\/backend:3000/);
assert.match(feDockerfile, /ENV NGINX_ENVSUBST_FILTER=\^BACKEND_UPSTREAM\$/);
assert.match(feDockerfile, /40-sync-asset-history\.sh/);

const beDockerfile = fs.readFileSync(path.join(ROOT, 'backend/Dockerfile'), 'utf8');
assert.doesNotMatch(beDockerfile, /COPY frontend(?:\s|\/src)|vite build|build:client/);
assert.match(beDockerfile, /CMD \["node", "backend\/server\.js"\]/);
assert.equal(fs.existsSync(path.join(ROOT, 'Dockerfile')), false, 'root Dockerfile must be removed');

const nginxTemplate = fs.readFileSync(path.join(ROOT, 'frontend/nginx.conf.template'), 'utf8');
for (const expected of [
  'absolute_redirect off;',
  'location = /healthz',
  'location = /api/version',
  'try_files /build.json =404;',
  'location ^~ /api/',
  'client_max_body_size 32m;',
  'proxy_pass ${BACKEND_UPSTREAM};',
  'location = /deploy',
  'location ^~ /ws/',
  'add_header Cache-Control "no-transform" always;',
  'add_header X-Accel-Buffering "no" always;',
  'location ^~ /media/',
  'location ^~ /app-assets/',
  'location @asset_history',
  'location = /admin',
  'location ^~ /admin/',
  'location = /index.html',
  'try_files $uri /index.html;'
]) {
  assert.ok(nginxTemplate.includes(expected), `nginx.conf.template missing: ${expected}`);
}
assert.doesNotMatch(nginxTemplate, /location\s+\^~\s+\/admin(?:\s|\{)/, 'must not match /admin-tool.html under /admin prefix');
assert.doesNotMatch(nginxTemplate, /location\s+(?:=\s+|\^~\s+)?\/games/, 'nginx.conf.template must not contain /games locations');

const adminToolHtml = fs.readFileSync(path.join(ROOT, 'frontend/public/admin-tool.html'), 'utf8');
assert.doesNotMatch(adminToolHtml, /\/js\/api\.js/, 'admin-tool.html must not load removed /js/api.js');
const adminToolJs = fs.readFileSync(path.join(ROOT, 'frontend/public/js/admin-tool.js'), 'utf8');
assert.match(adminToolJs, /\bconst\s+BduApi\s*=\s*\{/, 'admin-tool.js must bundle self-contained BduApi client');

const backupBlock = compose.match(/\n  bdu-db-backup:\r?\n([\s\S]*?)\nnetworks:/)?.[1] || '';
assert.match(backupBlock, /backend-net/, 'bdu-db-backup needs backend-net for postgres');
assert.match(backupBlock, /frontend-net/, 'bdu-db-backup needs non-internal egress network for R2');

const packagerPy = fs.readFileSync(path.join(ROOT, 'scripts/package-inf1003-thi-gk.py'), 'utf8');
assert.match(packagerPy, /frontend\/public\/guides\/inf1003\/scripts/);

const assetHistorySh = fs.readFileSync(path.join(ROOT, 'frontend/docker-entrypoint.d/40-sync-asset-history.sh'), 'utf8');
assert.match(assetHistorySh, /CLIENT_ASSET_HISTORY_ENABLED/);
assert.match(assetHistorySh, /CLIENT_ASSET_HISTORY_DAYS/);
assert.match(assetHistorySh, /\/var\/cache\/bdu-client-assets\/app-assets/);

function walkCodeFiles(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkCodeFiles(full, out);
    else if (/\.(js|jsx|mjs|html|css)$/.test(entry.name)) out.push(full);
  }
  return out;
}
for (const dir of ['shared/src', 'frontend/src', 'frontend/public', 'backend/src']) {
  for (const file of walkCodeFiles(path.join(ROOT, dir))) {
    const content = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(content, /killer[-_]?sudoku/i, `stale killer-sudoku reference in ${path.relative(ROOT, file)}`);
  }
}

console.log('✅ Task 5 & 6 three-tier Docker, Nginx, and cleanup checks passed.');
