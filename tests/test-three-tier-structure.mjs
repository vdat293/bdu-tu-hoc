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
for (const dep of ['@aws-sdk/client-s3', '@bdu/shared', 'adm-zip', 'axios', 'cheerio', 'chess.js', 'discord.js', 'express', 'express-rate-limit', 'lru-cache', 'multer', 'nodemailer', 'pg', 'playwright', 'sharp', 'tough-cookie', 'ws']) {
  assert.ok(backendPkg.dependencies?.[dep], `backend missing dependency ${dep}`);
}
for (const forbidden of ['react', 'react-dom', 'react-router-dom', '@tanstack/react-query', 'chart.js', 'three', 'vite', 'vitest']) {
  assert.equal(backendPkg.dependencies?.[forbidden], undefined, `backend must not depend on ${forbidden}`);
  assert.equal(backendPkg.devDependencies?.[forbidden], undefined, `backend devDeps must not depend on ${forbidden}`);
}

const featureGroupsSource = fs.readFileSync(path.join(ROOT, 'shared/src/feature-groups.js'), 'utf8');
assert.doesNotMatch(featureGroupsSource, /killer-sudoku/, 'shared feature-groups must not contain killer-sudoku');

console.log('✅ Task 1 workspace & shared checks passed.');

// Task 2: Database tier
const dbMigrationsDir = path.join(ROOT, 'database', 'migrations');
assert.equal(fs.existsSync(dbMigrationsDir), true, 'database/migrations must exist');
assert.equal(fs.existsSync(path.join(ROOT, 'migrations')), false, 'root migrations/ must be moved to database/migrations/');
const migrationFiles = fs.readdirSync(dbMigrationsDir).filter((f) => f.endsWith('.sql')).sort();
assert.equal(migrationFiles.length, 76, `expected 76 SQL migrations, got ${migrationFiles.length}`);
assert.ok(migrationFiles.includes('001_academic_rankings.sql'), 'missing 001_academic_rankings.sql');
assert.ok(migrationFiles.includes('063_killer_sudoku_progress.sql'), '063_killer_sudoku_progress.sql must stay intact');
assert.ok(migrationFiles.includes('077_course_practice_bank.sql'), 'missing 077_course_practice_bank.sql');
assert.equal(fs.existsSync(path.join(ROOT, 'database', 'init', '.gitkeep')), true, 'database/init/.gitkeep must exist');
assert.equal(fs.existsSync(path.join(ROOT, 'database', 'README.md')), true, 'database/README.md must exist');
console.log('✅ Task 2 database tier checks passed.');

// Task 3: Backend pure API & cwd independence
const logoPath = path.join(ROOT, 'backend', 'assets', 'wordfmt', 'logo-hao-quang-transparent.png');
assert.equal(fs.existsSync(logoPath), true, 'backend/assets/wordfmt/logo-hao-quang-transparent.png must exist');
assert.equal(fs.existsSync(path.join(ROOT, 'backend', 'src', 'services', 'killer-sudoku.service.js')), false);
assert.equal(fs.existsSync(path.join(ROOT, 'backend', 'src', 'services', 'killer-sudoku-realtime.service.js')), false);
assert.equal(fs.existsSync(path.join(ROOT, 'backend', 'src', 'services', 'asset-history.service.js')), false);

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
  for (const reqPath of ['/gpa', '/api/does-not-exist', '/api/games/killer-sudoku/progress', '/media/missing.png']) {
    const res = await fetch(`http://127.0.0.1:${port}${reqPath}`);
    assert.equal(res.status, 404, `${reqPath} on pure backend must return 404 (got ${res.status})`);
    assert.match(res.headers.get('content-type') || '', /application\/json/, `${reqPath} must return JSON 404`);
  }
} finally {
  await new Promise((resolve) => srv.close(resolve));
}
console.log('✅ Task 3 backend pure API & path checks passed.');

// Task 4: Frontend tier, legacy portal removal, killer-sudoku removal, and dist build contract
for (const deletedPath of [
  'frontend/public/index.html',
  'frontend/public/js/app.js',
  'frontend/public/js/api.js',
  'frontend/public/killer-sudoku',
  'frontend/src/features/games/KillerSudokuPage.jsx'
]) {
  assert.equal(fs.existsSync(path.join(ROOT, deletedPath)), false, `${deletedPath} must not exist`);
}
for (const requiredDist of [
  'frontend/dist/index.html',
  'frontend/dist/admin.html',
  'frontend/dist/build.json',
  'frontend/dist/games/index.html',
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
