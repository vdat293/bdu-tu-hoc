import assert from 'node:assert/strict';
import http from 'node:http';
import { closeDatabase } from '../backend/src/db/database.js';

const port = Number(process.env.PORT || 3098);
process.env.PORT = String(port);
if (!process.env.BUILD_ID) {
  process.env.BUILD_ID = 'smoke-test';
}

const server = (await import('../backend/server.js')).default;

function get(reqPath, headers = { Accept: 'application/json' }) {
  return new Promise((resolve, reject) => {
    const req = http.get(`http://127.0.0.1:${port}${reqPath}`, { headers }, (res) => {
      let body = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => resolve({
        status: res.statusCode,
        type: res.headers['content-type'],
        cacheControl: res.headers['cache-control'],
        body
      }));
    });
    req.on('error', reject);
  });
}

await new Promise((resolve) => setTimeout(resolve, 250));

try {
  const health = await get('/api/health');
  assert.ok([200, 503].includes(health.status), `/api/health must respond with JSON status (got ${health.status})`);
  assert.match(health.type || '', /application\/json/);

  const version = await get('/api/version');
  assert.equal(version.status, 200, '/api/version must return 200');
  assert.match(version.type || '', /application\/json/);
  assert.match(version.cacheControl || '', /no-store/);
  assert.equal(JSON.parse(version.body)?.build_id, process.env.BUILD_ID);

  const api404 = await get('/api/does-not-exist');
  assert.equal(api404.status, 404);
  assert.match(api404.type || '', /application\/json/);

  const media404 = await get('/media/definitely-missing.png', { Accept: '*/*' });
  assert.equal(media404.status, 404);
  assert.match(media404.type || '', /application\/json/);

  // Backend thuần không còn phục vụ SPA HTML cho các route giao diện
  const spaRoute = await get('/gpa', { Accept: 'text/html' });
  assert.equal(spaRoute.status, 404, '/gpa on pure backend must return 404 JSON');
  assert.match(spaRoute.type || '', /application\/json/);

  const sudokuRoute = await get('/api/games/killer-sudoku/progress');
  assert.equal(sudokuRoute.status, 404, 'killer-sudoku endpoint must be removed');

  const entertainmentRoute = await get('/api/entertainment/games');
  assert.equal(entertainmentRoute.status, 404, 'entertainment games endpoint must be removed');

  console.log('✓ Backend API routing smoke passed (/api/health, /api/version, 404 JSON on /api/*, /media/*, /gpa)');
} finally {
  await new Promise((resolve) => server.close(resolve));
  await closeDatabase();
}
