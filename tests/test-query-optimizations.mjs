import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { loadMigrationFiles, runMigrations } from '../backend/scripts/migration-ledger.mjs';
import { TrafficService } from '../backend/src/services/traffic.service.js';
import { TtcdsStudentInternals, TtcdsStudentService } from '../backend/src/services/ttcds-student.service.js';
import { PermissionService } from '../backend/src/services/permission.service.js';
import { CommunityService } from '../backend/src/services/community.service.js';
import { MediaCleanupService } from '../backend/src/services/media-cleanup.service.js';
import { dedupeRoleLabelsByKey } from '../backend/src/services/clan-role.service.js';
import { serializeDigestPayload } from '../backend/src/services/reminder-digest.service.js';
import { serializeScheduleRaw } from '../backend/src/services/schedule-snapshot.service.js';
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

test('dedupeRoleLabelsByKey prevents SQLSTATE 21000 on duplicate role_key (last-wins)', () => {
  const deduped = dedupeRoleLabelsByKey([
    { role_key: 'member', display_name: 'Hội viên 1', color: '#111111' },
    { role_key: 'elder', display_name: 'Trưởng lão', color: '#222222' },
    { role_key: 'member', display_name: 'Hội viên 2', color: '#333333' }
  ]);
  assert.equal(deduped.length, 2);
  assert.deepEqual(
    deduped.map((item) => [item.role_key, item.display_name]),
    [['member', 'Hội viên 2'], ['elder', 'Trưởng lão']]
  );
});

test('digest and schedule JSONB batch serializers always emit valid JSON <= 8000 chars', async () => {
  const hugeText = 'Lịch học '.repeat(2000);
  const hugeRows = Array.from({ length: 80 }, (_, idx) => ({
    course_code: `CS${idx}`,
    course_name: 'Môn học rất dài '.repeat(15),
    start_time: '07:30',
    end_time: '09:30',
    room: 'A101',
    lecturer: 'GV A'
  }));
  const serializedDigest = serializeDigestPayload({ text: hugeText, date: '2026-12-05', count: 80, rows: hugeRows });
  assert.ok(serializedDigest.length <= 8000, `Expected <= 8000 chars, got ${serializedDigest.length}`);
  const parsedDigest = JSON.parse(serializedDigest);
  assert.equal(parsedDigest.truncated, true);
  assert.equal(parsedDigest.date, '2026-12-05');
  assert.equal(parsedDigest.count, 80);

  const hugeItem = {
    occurrenceKey: '2026-12-05|07:30|CS101',
    courseCode: 'CS101',
    courseName: 'Cơ sở dữ liệu',
    date: '2026-12-05',
    startTime: '07:30',
    endTime: '09:30',
    room: 'B202',
    lecturer: 'TS. Nguyễn Văn A',
    weekNumber: 12,
    extraBlob: 'x'.repeat(12000)
  };
  const serializedRaw = serializeScheduleRaw(hugeItem);
  assert.ok(serializedRaw.length <= 8000, `Expected <= 8000 chars, got ${serializedRaw.length}`);
  const parsedRaw = JSON.parse(serializedRaw);
  assert.equal(parsedRaw.truncated, true);
  assert.equal(parsedRaw.occurrenceKey, hugeItem.occurrenceKey);

  // Verify classesOnBatch strips mssv before pushing row into payload.rows
  const reminderSrc = await fs.readFile(path.join(BACKEND_SRC_DIR, 'services', 'reminder-digest.service.js'), 'utf8');
  assert.match(reminderSrc, /const\s*\{\s*mssv:\s*rowMssv,\s*\.\.\.classRow\s*\}\s*=\s*row/);
  assert.doesNotMatch(reminderSrc, /JSON\.stringify\([^)]*\)\.slice\(/);
  const snapshotSrc = await fs.readFile(path.join(BACKEND_SRC_DIR, 'services', 'schedule-snapshot.service.js'), 'utf8');
  assert.doesNotMatch(snapshotSrc, /JSON\.stringify\([^)]*\)\.slice\(/);
});

test('isUnaccentAvailable resets negative cache after transient DB failure and caches success', async () => {
  TtcdsStudentInternals.resetUnaccentCache();
  let calls = 0;
  try {
    const first = await TtcdsStudentInternals.isUnaccentAvailable(async () => {
      calls += 1;
      throw new Error('transient connection reset');
    });
    assert.equal(first, false);
    assert.equal(calls, 1);

    const second = await TtcdsStudentInternals.isUnaccentAvailable(async () => {
      calls += 1;
      return { rows: [{ '?column?': 1 }] };
    });
    assert.equal(second, true);
    assert.equal(calls, 2);

    // Cached result should not hit DB a third time
    const third = await TtcdsStudentInternals.isUnaccentAvailable(async () => {
      calls += 1;
      return { rows: [] };
    });
    assert.equal(third, true);
    assert.equal(calls, 2);
  } finally {
    TtcdsStudentInternals.resetUnaccentCache();
  }
});

test('PG16 runtime fixes: getClanDocuments $1::text cast, referencedKeys MATERIALIZED UNION GIN unlock, and getPosts CTE pagination before likes join', async () => {
  const [commSrc, cleanupSrc] = await Promise.all([
    fs.readFile(path.join(BACKEND_SRC_DIR, 'services', 'community.service.js'), 'utf8'),
    fs.readFile(path.join(BACKEND_SRC_DIR, 'services', 'media-cleanup.service.js'), 'utf8')
  ]);

  // 1. getClanDocuments must cast $1 as text first so PG16 extended protocol does not infer $1 as bigint against varchar scope_id
  const clanDocsFn = commSrc.slice(
    commSrc.indexOf('async getClanDocuments('),
    commSrc.indexOf('async toggleLike(')
  );
  assert.match(clanDocsFn, /sc\.clan_id\s*=\s*\(\$1::text\)::bigint/);
  assert.match(clanDocsFn, /p\.scope_id\s*=\s*\$1::text/);
  assert.doesNotMatch(clanDocsFn, /sc\.clan_id\s*=\s*\$1::bigint/);

  // 2. MediaCleanupService.referencedKeys must use MATERIALIZED CTE + UNION (not EXISTS OR EXISTS) so PG16 uses both 080 GIN indexes
  const refFn = cleanupSrc.slice(
    cleanupSrc.indexOf('async function referencedKeys('),
    cleanupSrc.indexOf('async function runOnce(')
  );
  assert.match(refFn, /WITH\s+candidates\s+AS\s+MATERIALIZED/i);
  assert.match(refFn, /UNION[\s\S]*FROM\s+candidates[\s\S]*community_post_comments/i);
  assert.doesNotMatch(refFn, /OR\s+EXISTS\s*\(/i);
  const emptyRefs = await MediaCleanupService.referencedKeys([]);
  assert.equal(emptyRefs instanceof Set && emptyRefs.size === 0, true);

  // 3. CommunityService.getPosts must paginate community_posts in a MATERIALIZED CTE before joining community_post_likes
  const getPostsFn = commSrc.slice(
    commSrc.indexOf('async getPosts('),
    commSrc.indexOf('async getPostRoutingMeta(')
  );
  const cteIdx = getPostsFn.indexOf('WITH paged_posts AS MATERIALIZED');
  const limitIdx = getPostsFn.indexOf('LIMIT $${limitIndex} OFFSET $${offsetIndex}');
  const likesJoinIdx = getPostsFn.indexOf('LEFT JOIN community_post_likes');
  const outerOrderIdx = getPostsFn.lastIndexOf('ORDER BY ${orderByClause}');
  assert.ok(cteIdx > 0, 'getPosts must use WITH paged_posts AS MATERIALIZED');
  assert.ok(limitIdx > cteIdx && likesJoinIdx > limitIdx, 'getPosts must paginate inside paged_posts BEFORE LEFT JOIN community_post_likes');
  assert.ok(outerOrderIdx > likesJoinIdx, 'getPosts must preserve outer ORDER BY after joins');
});
