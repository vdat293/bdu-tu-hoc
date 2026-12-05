import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { loadMigrationFiles, runMigrations } from '../backend/scripts/migration-ledger.mjs';
import { TrafficService } from '../backend/src/services/traffic.service.js';
import { TtcdsStudentService } from '../backend/src/services/ttcds-student.service.js';
import { PermissionService } from '../backend/src/services/permission.service.js';
import { CommunityService } from '../backend/src/services/community.service.js';
import { TrafficInsightsService } from '../backend/src/modules/admin/traffic-insights.service.js';
import { InteractionTelemetryService } from '../backend/src/modules/admin/interaction-telemetry.service.js';

const ROOT = path.resolve(new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));
const MIGRATIONS_DIR = path.join(ROOT, 'database', 'migrations');
const BACKEND_SRC_DIR = path.join(ROOT, 'backend', 'src');

async function walkJsFiles(dir) {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...await walkJsFiles(fullPath));
    } else if (entry.name.endsWith('.js') || entry.name.endsWith('.mjs')) {
      files.push(fullPath);
    }
  }
  return files;
}

class FakeMigrationClient {
  constructor() {
    this.applied = new Map();
    this.queries = [];
  }

  async query(sql, params = []) {
    this.queries.push({ sql, params });
    if (sql.includes('pg_advisory_lock')) return { rows: [{ locked: true }] };
    if (sql.includes('pg_advisory_unlock')) return { rows: [{ unlocked: true }] };
    if (sql.includes('CREATE TABLE IF NOT EXISTS public.schema_migrations')) return { rows: [] };
    if (sql.includes('FROM public.schema_migrations')) {
      return { rows: [...this.applied.values()].map((row) => ({ ...row })) };
    }
    if (sql.includes('to_regclass')) {
      return { rows: [{ students: null, academic_rankings: null }] };
    }
    if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return { rows: [] };
    if (sql.startsWith('INSERT INTO public.schema_migrations')) {
      this.applied.set(Number(params[0]), {
        version: Number(params[0]),
        filename: params[1],
        checksum_sha256: params[2]
      });
      return { rows: [] };
    }
    return { rows: [] };
  }
}

test('080_optimize_query_indexes.sql is valid, transactional (no CONCURRENTLY), and references real tables/indexes', async () => {
  const files = await loadMigrationFiles(MIGRATIONS_DIR);
  const mig080 = files.find((item) => item.version === 80);
  assert.ok(mig080, 'Migration 080 must exist in database/migrations');
  assert.equal(mig080.filename, '080_optimize_query_indexes.sql');

  const sql080 = await fs.readFile(path.join(MIGRATIONS_DIR, mig080.filename), 'utf8');
  const sql080NoComments = sql080.replace(/--[^\n]*/g, '').replace(/\/\*[\s\S]*?\*\//g, '');
  assert.equal(/\bCONCURRENTLY\b/i.test(sql080NoComments), false, 'Migration 080 must NOT use CONCURRENTLY inside transaction');

  // Collect all tables and indexes declared in migrations 001..079
  const knownTables = new Set();
  const knownIndexes = new Set();
  for (const item of files) {
    if (item.version >= 80) continue;
    const content = await fs.readFile(path.join(MIGRATIONS_DIR, item.filename), 'utf8');
    for (const m of content.matchAll(/CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?/gi)) {
      knownTables.add(m[1].toLowerCase());
    }
    for (const m of content.matchAll(/CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:public\.)?"?([a-zA-Z0-9_]+)"?/gi)) {
      knownIndexes.add(m[1].toLowerCase());
    }
  }

  const createdIndexes = [...sql080.matchAll(/CREATE\s+(?:UNIQUE\s+)?INDEX\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z0-9_]+)\s+ON\s+([a-zA-Z0-9_]+)/gi)];
  assert.ok(createdIndexes.length >= 20, 'Migration 080 should add targeted hot-path indexes');
  for (const [, indexName, tableName] of createdIndexes) {
    assert.ok(
      knownTables.has(tableName.toLowerCase()),
      `Index ${indexName} references unknown table ${tableName}`
    );
  }

  const droppedIndexes = [...sql080.matchAll(/DROP\s+INDEX\s+IF\s+EXISTS\s+([a-zA-Z0-9_]+)/gi)];
  assert.ok(droppedIndexes.length >= 8, 'Migration 080 should drop strictly redundant indexes');
  for (const [, indexName] of droppedIndexes) {
    assert.ok(
      knownIndexes.has(indexName.toLowerCase()),
      `Dropped index ${indexName} was not defined in migrations 001..079`
    );
  }

  // Runs cleanly through the migration ledger runner
  const fakeClient = new FakeMigrationClient();
  const summary = await runMigrations({ client: fakeClient, migrationsDir: MIGRATIONS_DIR, logger: () => {} });
  assert.equal(summary.appliedCount, files.length);
  assert.equal(fakeClient.applied.get(80)?.filename, '080_optimize_query_indexes.sql');
});

test('zero Promise.all / Promise.allSettled on PostgreSQL transaction client across backend/src', async () => {
  const files = await walkJsFiles(BACKEND_SRC_DIR);
  assert.ok(files.length > 50);
  const violations = [];
  for (const filePath of files) {
    const src = await fs.readFile(filePath, 'utf8');
    for (const match of src.matchAll(/Promise\.(?:all|allSettled)\s*\(\s*\[[\s\S]{0,1400}?\]\s*\)/g)) {
      if (/\bclient\.query\b/.test(match[0])) {
        violations.push(path.relative(ROOT, filePath));
      }
    }
  }
  assert.deepEqual(violations, [], 'Must never execute concurrent queries on the same transaction client');
});

test('database.js pool hardening and safe transaction rollback/destroy handling', async () => {
  const dbSource = await fs.readFile(path.join(BACKEND_SRC_DIR, 'db', 'database.js'), 'utf8');
  assert.match(dbSource, /keepAlive:\s*true/);
  assert.match(dbSource, /statement_timeout/);
  assert.match(dbSource, /idle_in_transaction_session_timeout/);
  assert.match(dbSource, /currentPoolFastKey/);
  assert.match(dbSource, /destroyConnection = true/);
  assert.match(dbSource, /client\.release\(destroyConnection\)/);
});

test('TrafficService.getBufferQueueSize is synchronous and VpsMonitorService avoids COUNT(*) traffic_logs scans', async () => {
  assert.equal(typeof TrafficService.getBufferQueueSize, 'function');
  const size = TrafficService.getBufferQueueSize();
  assert.equal(Number.isInteger(size) && size >= 0, true);

  const vpsSrc = await fs.readFile(path.join(BACKEND_SRC_DIR, 'modules', 'admin', 'vps-monitor.service.js'), 'utf8');
  assert.match(vpsSrc, /TrafficService\.getBufferQueueSize/);
  assert.doesNotMatch(vpsSrc, /TrafficService\.getSystemMetrics/);
});

test('TtcdsStudentService rejects non-numeric MSSV early and uses sargable bigint predicates', async () => {
  await assert.rejects(
    () => TtcdsStudentService.getStudent('not-a-number'),
    (err) => err && err.status === 404
  );

  const ttcdsStudentSrc = await fs.readFile(path.join(BACKEND_SRC_DIR, 'services', 'ttcds-student.service.js'), 'utf8');
  assert.doesNotMatch(ttcdsStudentSrc, /CREATE\s+EXTENSION/i, 'Must not run DDL CREATE EXTENSION per request');
  assert.doesNotMatch(ttcdsStudentSrc, /mssv::text\s*=\s*\$1/i, 'Must use sargable mssv = $1::bigint');
  assert.match(ttcdsStudentSrc, /mssv\s*=\s*\$1::bigint/i);
  assert.match(ttcdsStudentSrc, /pg_extension/);
});

test('PermissionService exposes canAllInClan and CommunityController uses lightweight getPostRoutingMeta', async () => {
  assert.equal(typeof PermissionService.canAllInClan, 'function');
  assert.equal(typeof CommunityService.getPostRoutingMeta, 'function');

  const controllerSrc = await fs.readFile(path.join(BACKEND_SRC_DIR, 'modules', 'community', 'community.controller.js'), 'utf8');
  assert.match(controllerSrc, /CommunityService\.getPostRoutingMeta\(req\.params\.id\)/);
  // Ensure toggleCommunityPostLike and comment handlers no longer call full getPostById
  const likeFn = controllerSrc.slice(controllerSrc.indexOf('async toggleCommunityPostLike'));
  assert.doesNotMatch(likeFn, /CommunityService\.getPostById\(/);
});

test('game room lookups avoid non-sargable id::text = $1 and critical SQL bugs stay fixed', async () => {
  const [gameSrc, realtimeSrc, studentSrc, achievementSrc, reminderSrc] = await Promise.all([
    fs.readFile(path.join(BACKEND_SRC_DIR, 'services', 'entertainment-game.service.js'), 'utf8'),
    fs.readFile(path.join(BACKEND_SRC_DIR, 'services', 'community-realtime.service.js'), 'utf8'),
    fs.readFile(path.join(BACKEND_SRC_DIR, 'services', 'student.service.js'), 'utf8'),
    fs.readFile(path.join(BACKEND_SRC_DIR, 'modules', 'academics', 'achievement.service.js'), 'utf8'),
    fs.readFile(path.join(BACKEND_SRC_DIR, 'services', 'reminder-digest.service.js'), 'utf8')
  ]);

  assert.doesNotMatch(gameSrc, /id::text\s*=\s*\$1/i);
  assert.doesNotMatch(realtimeSrc, /id::text\s*=\s*\$1/i);
  assert.doesNotMatch(studentSrc, /UPDATE clan_join_requests[\s\S]{0,120};\s*INSERT INTO student_clans/i);
  assert.match(studentSrc, /unnest\(/);
  assert.match(achievementSrc, /unnest\(/);
  assert.match(reminderSrc, /classesOnBatch/);
  assert.match(reminderSrc, /enqueueBatch/);
});

test('optimized admin analytics SQL preserves contracts and omits students JOIN on unsearched stream count', async () => {
  const streamCalls = [];
  const streamRunner = async (sql, params) => {
    streamCalls.push({ sql, params });
    if (/SELECT COUNT\(\*\)/i.test(sql)) return { rows: [{ total: 3 }] };
    return { rows: [] };
  };

  const unsearched = await InteractionTelemetryService.getInteractionStream(
    { timeRange: '24h', page: 1, limit: 20 },
    streamRunner
  );
  assert.equal(unsearched.pagination.total, 3);
  const countCallUnsearched = streamCalls.find((call) => /SELECT COUNT\(\*\)/i.test(call.sql));
  assert.ok(countCallUnsearched);
  assert.doesNotMatch(countCallUnsearched.sql, /LEFT JOIN students/i, 'Unsearched countSql should omit students JOIN');

  streamCalls.length = 0;
  await InteractionTelemetryService.getInteractionStream(
    { timeRange: '24h', search: 'nguyen', page: 1, limit: 20 },
    streamRunner
  );
  const countCallSearched = streamCalls.find((call) => /SELECT COUNT\(\*\)/i.test(call.sql));
  assert.match(countCallSearched.sql, /LEFT JOIN students/i, 'Searched countSql must retain students JOIN');

  // getFeatures should execute current & previous in parallel when interval is active
  const featureCalls = [];
  const featureRes = await TrafficInsightsService.getFeatures({ timeRange: '7d' }, async (sql) => {
    featureCalls.push(sql);
    return { rows: [{ feature_id: 'wordfmt', requests: 10, users: 4, errors: 0 }] };
  });
  assert.equal(featureCalls.length, 2);
  assert.equal(featureRes.items[0].id, 'wordfmt');
  assert.equal(featureRes.items[0].deltaPct, 0);
});
