import assert from 'node:assert/strict';
import fs from 'node:fs';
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
