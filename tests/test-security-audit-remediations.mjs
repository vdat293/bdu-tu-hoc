import assert from 'node:assert/strict';
import fs from 'node:fs';
import AdmZip from 'adm-zip';
import { createApp } from '../backend/src/app.js';
import { ALLOWED_ITEM_CAPABILITIES, CLAN_ROLE_RANK } from '../backend/src/services/permission.service.js';
import { MediaCleanupService } from '../backend/src/services/media-cleanup.service.js';
import { MediaStorageService, MediaStorageInternals } from '../backend/src/services/media-storage.service.js';
import { MediaUploadService } from '../backend/src/services/media-upload.service.js';
import { inBounds } from '../backend/src/services/games/shared.js';
import { initialState as xiangqiInitialState, applyMove as xiangqiApplyMove } from '../backend/src/services/games/xiangqi.js';
import { CommunityRealtime } from '../backend/src/services/community-realtime.service.js';
import { ServiceLockService } from '../backend/src/services/service-lock.service.js';
import { AdminDashboardController } from '../backend/src/modules/admin/admin-dashboard.controller.js';
import { BduService } from '../backend/src/services/bdu.service.js';
import { BduIdentityService } from '../backend/src/services/bdu-identity.service.js';
import { IdentityAdminService } from '../backend/src/services/identity-admin.service.js';
import {
  InteractionTelemetryService,
  clearInMemoryTelemetryForTests,
  sanitizeInteractionEvent,
  updatePresenceForTests
} from '../backend/src/modules/admin/interaction-telemetry.service.js';
import { SurveyController } from '../backend/src/modules/survey/survey.controller.js';
import { SurveyService } from '../backend/src/modules/survey/survey.service.js';
import { AsyncQueue } from '../backend/src/utils/async-queue.js';
import { assertSafeDocxArchive, readDocxEntryBufferBounded } from '../backend/src/utils/docx-archive-guard.js';
import { extractSafeMediaMap } from '../backend/src/utils/docx-preview-renderer.js';
import { EnglishExerciseInternals } from '../backend/src/modules/english/english-exercise.service.js';

let passed = 0;
let failed = 0;

async function check(name, fn) {
  try {
    await fn();
    passed += 1;
    console.log(`✓ ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`✗ ${name}: ${err?.message || err}`);
  }
}

function makeRes() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    status(code) { this.statusCode = code; return this; },
    json(body) { this.body = body; return this; }
  };
}

// 1. identity-admin:capability-metadata-injection & identity:stale-capabilities-after-revoke
await check('RBAC allowlist blocks wildcard capability metadata and excludes displayed_title_ids', () => {
  assert.equal(ALLOWED_ITEM_CAPABILITIES.has('*'), false);
  assert.equal(ALLOWED_ITEM_CAPABILITIES.has('clan:*'), false);
  assert.equal(ALLOWED_ITEM_CAPABILITIES.has('moodle:answers:manage'), false);
  assert.equal(ALLOWED_ITEM_CAPABILITIES.has('ttcds:access'), true);
  assert.equal(ALLOWED_ITEM_CAPABILITIES.has('clan:create'), true);

  const permSrc = fs.readFileSync('backend/src/services/permission.service.js', 'utf8');
  assert.match(permSrc, /ALLOWED_ITEM_CAPABILITIES\.has\(c\)/, 'getGlobalCapabilities must filter item metadata.capabilities');
  assert.doesNotMatch(permSrc, /SELECT displayed_title_ids FROM students/, 'getGlobalCapabilities must not derive authority from displayed_title_ids');

  const idAdminSrc = fs.readFileSync('backend/src/services/identity-admin.service.js', 'utf8');
  assert.match(idAdminSrc, /sanitizeItemCapabilities/, 'IdentityAdminService must validate metadata.capabilities');
  assert.match(idAdminSrc, /SET displayed_title_ids/, 'revoke/deleteItem must prune students.displayed_title_ids');
});

// 2. clan:stale-leadership-after-leave & clan:vice-leader-peer-kick
await check('Clan leave/demotion clears leader_mssv, canInClan requires active membership, kickMember enforces role rank', () => {
  assert.ok(CLAN_ROLE_RANK.leader > CLAN_ROLE_RANK.vice_leader);
  assert.ok(CLAN_ROLE_RANK.vice_leader > CLAN_ROLE_RANK.elder);
  assert.ok(CLAN_ROLE_RANK.elder > CLAN_ROLE_RANK.member);

  const permSrc = fs.readFileSync('backend/src/services/permission.service.js', 'utf8');
  assert.match(permSrc, /const memberRole = memberRes\.rows\[0\]\?\.role;\s*if \(!memberRole\) return false;/, 'canInClan must require active membership row');
  assert.match(permSrc, /leader_mssv.*=== cleanMssv && memberRole === 'leader'/, 'leader authority requires active leader role row');

  const studentSrc = fs.readFileSync('backend/src/services/student.service.js', 'utf8');
  assert.match(studentSrc, /UPDATE clans SET leader_mssv = NULL.*WHERE id = \$1 AND leader_mssv = \$2/, 'leaveClan/updateMemberRole must clear stale leader_mssv');
  assert.match(studentSrc, /targetRank >= requesterRank/, 'kickMember must block kicking equal or higher clan ranks');
  assert.match(studentSrc, /evictFromClan/, 'leaveClan/kickMember must evict realtime clan room subscriptions');
});

// 3. community:clan-post-feed-scope-bypass, community:kicked-member-clan-post-mutation, community:cross-user-r2-media-delete
await check('Community post scope, clan author mutation, and fail-closed R2 reference check enforced', () => {
  assert.equal(typeof MediaCleanupService.referencedKeys, 'function', 'MediaCleanupService must export referencedKeys');

  const commSrc = fs.readFileSync('backend/src/services/community.service.js', 'utf8');
  assert.match(commSrc, /p\.scope <> 'clan'/, 'getPosts must exclude clan posts when scope is omitted');
  assert.match(commSrc, /if \(cleanScope === 'clan'\)/, 'getPosts must unconditionally enforce auth and membership on clan scope');
  assert.match(commSrc, /MediaCleanupService\.referencedKeys\(candidates\)/, 'deleteRemovedImageObjects must check cross-post/comment references before deleting R2 keys');
  assert.match(commSrc, /postRow\.scope !== 'clan' \|\| \(await canAccessPost\(postRow, cleanRequester, client\)\)/, 'updatePost/deletePost must require clan access for clan post authors');
});

// 4. games:xiangqi-non-integer-coordinate-infinite-loop
await check('Xiangqi rejects fractional and non-integer coordinates without hanging event loop', () => {
  const state = xiangqiInitialState();
  assert.equal(inBounds(state.board, 9, 0.5), false);
  assert.equal(inBounds(state.board, Number.NaN, 0), false);
  assert.equal(inBounds(state.board, 0, Number.POSITIVE_INFINITY), false);

  const startedAt = Date.now();
  assert.throws(
    () => xiangqiApplyMove(state, { from: { row: 9, column: 0 }, to: { row: 9, column: 0.5 } }, 1),
    /không hợp lệ/i
  );
  assert.throws(
    () => xiangqiApplyMove(state, { from: { row: 7, column: 1 }, to: { row: 7, column: 1.25 } }, 1),
    /không hợp lệ/i
  );
  assert.ok(Date.now() - startedAt < 500, 'Fractional Xiangqi move must fail immediately');
});

// 5. games:private-room-and-challenge-bypass-via-numeric-id
await check('Game room resolution forbids sequential numeric id fallback and guards pending challenges', () => {
  const gameSrc = fs.readFileSync('backend/src/services/entertainment-game.service.js', 'utf8');
  const wsSrc = fs.readFileSync('backend/src/services/community-realtime.service.js', 'utf8');
  assert.doesNotMatch(gameSrc, /OR\s+(?:r\.)?id::text\s*=\s*\$1/i, 'entertainment-game.service must not resolve rooms by numeric id');
  assert.doesNotMatch(wsSrc, /OR\s+(?:r\.)?id::text\s*=\s*\$1/i, 'community-realtime.service must not resolve rooms by numeric id');
  assert.match(gameSrc, /FROM game_challenges[\s\S]*status = 'pending'/, 'joinRoom must reject hijacking rooms with pending challenges');
  assert.match(gameSrc, /hideRoomCode\s*\?\s*null\s*:\s*row\.room_code/, 'getChallenge must hide room_code while pending protected challenge is active');
});

// 6 & 7. realtime:ws-service-lock-and-stale-subscription-bypass & realtime:ws-unbounded-connections-subscriptions-and-timers
await check('WebSocket /ws/community enforces games lock, clan eviction, room caps, and cleans denied requestedRooms', async () => {
  const origGetStatus = ServiceLockService.getStatus;
  const origCanJoin = CommunityRealtime.canJoin;

  const makeClient = (mssv) => {
    const client = {
      ws: { readyState: 1, bufferedAmount: 0, sent: [], closed: null, send(p) { this.sent.push(JSON.parse(p)); }, close(c, r) { this.closed = { c, r }; } },
      mssv,
      authenticated: true,
      authenticating: false,
      authenticatedAt: Date.now(),
      detached: false,
      generation: 0,
      rooms: new Set(),
      requestedRooms: new Set(),
      playerGameRooms: new Set(),
      isAlive: true
    };
    CommunityRealtime.clients.add(client);
    return client;
  };

  const c1 = makeClient('24050901');
  try {
    // Games service lock blocks WS game commands and game room subscriptions
    ServiceLockService.getStatus = async () => ({
      groups: { community: { locked: false }, games: { locked: true } }
    });
    await CommunityRealtime.handleMessage(c1, Buffer.from(JSON.stringify({ type: 'game.move', roomCode: 'ABCD', move: {} })));
    assert.equal(c1.ws.sent.at(-1)?.code, 'SERVICE_LOCKED');
    await CommunityRealtime.handleMessage(c1, Buffer.from(JSON.stringify({ type: 'subscribe', room: 'game:ABCD' })));
    assert.equal(c1.ws.sent.at(-1)?.code, 'SERVICE_LOCKED');
    assert.equal(c1.requestedRooms.has('game:ABCD'), false);

    // Unlock games; test denied subscribe deletes requestedRooms entry (no leak)
    ServiceLockService.getStatus = async () => ({
      groups: { community: { locked: false }, games: { locked: false } }
    });
    CommunityRealtime.canJoin = async () => ({ allowed: false, isPlayer: false });
    await CommunityRealtime.handleMessage(c1, Buffer.from(JSON.stringify({ type: 'subscribe', room: 'clan:999' })));
    assert.equal(c1.ws.sent.at(-1)?.code, 'ROOM_FORBIDDEN');
    assert.equal(c1.requestedRooms.has('clan:999'), false, 'Denied subscribe must not retain room in requestedRooms');

    // Over-long room name rejected
    await CommunityRealtime.handleMessage(c1, Buffer.from(JSON.stringify({ type: 'subscribe', room: 'clan:' + '1'.repeat(200) })));
    assert.equal(c1.ws.sent.at(-1)?.code, 'ROOM_INVALID');

    // Clan eviction detaches active WS client and sends room.revoked
    CommunityRealtime.join(c1, 'clan:42');
    c1.requestedRooms.add('clan:42');
    assert.equal(c1.rooms.has('clan:42'), true);
    const evicted = CommunityRealtime.evictFromClan('24050901', 42);
    assert.equal(evicted, 1);
    assert.equal(c1.rooms.has('clan:42'), false);
    assert.equal(c1.requestedRooms.has('clan:42'), false);
    assert.equal(c1.ws.sent.at(-1)?.type, 'room.revoked');

    // Games maintenance eviction detaches game rooms
    CommunityRealtime.join(c1, 'game:TEST1');
    c1.requestedRooms.add('game:TEST1');
    const gameEvicted = CommunityRealtime.evictGameRoomsForMaintenance();
    assert.equal(gameEvicted, 1);
    assert.equal(c1.rooms.has('game:TEST1'), false);

    // Spectator leaving game room does NOT schedule a disconnect grace timer
    CommunityRealtime.join(c1, 'game:SPEC1');
    CommunityRealtime.leave(c1, 'game:SPEC1');
    assert.equal(CommunityRealtime.disconnectTimers.size, 0, 'Spectator leave must not allocate disconnect grace timer');

    // Expired auth closes socket
    c1.authenticatedAt = Date.now() - 5 * 60 * 60 * 1000;
    await CommunityRealtime.handleMessage(c1, Buffer.from(JSON.stringify({ type: 'ping' })));
    assert.equal(c1.ws.sent.at(-1)?.code, 'AUTH_EXPIRED');
    assert.equal(c1.ws.closed?.c, 1008);
  } finally {
    ServiceLockService.getStatus = origGetStatus;
    CommunityRealtime.canJoin = origCanJoin;
    CommunityRealtime.removeClient(c1);
  }
});

// 8 & 9. admin:ip-spoofing-login-throttle & admin:login-role-enumeration-oracle
await check('Bounded trust proxy hop count, throttled x-admin-key, and password-first admin login prevent spoofing & enumeration', async () => {
  const prevTrust = process.env.TRUST_PROXY;
  const prevEnv = process.env.NODE_ENV;
  try {
    process.env.TRUST_PROXY = 'true';
    const app1 = createApp();
    assert.equal(app1.get('trust proxy'), 1, 'TRUST_PROXY=true must resolve to bounded numeric hop count 1');
    delete process.env.TRUST_PROXY;
    process.env.NODE_ENV = 'production';
    const app2 = createApp();
    assert.equal(app2.get('trust proxy'), 1, 'Production default trust proxy must be numeric hop count 1');
  } finally {
    if (prevTrust === undefined) delete process.env.TRUST_PROXY; else process.env.TRUST_PROXY = prevTrust;
    if (prevEnv === undefined) delete process.env.NODE_ENV; else process.env.NODE_ENV = prevEnv;
  }

  const compose = fs.readFileSync('docker-compose.yml', 'utf8');
  assert.match(compose, /TRUST_PROXY=\$\{TRUST_PROXY:-1\}/, 'docker-compose.yml must default TRUST_PROXY to 1');
  const telemetryCtrlSrc = fs.readFileSync('backend/src/modules/admin/telemetry.controller.js', 'utf8');
  const trafficSrc = fs.readFileSync('backend/src/services/traffic.service.js', 'utf8');
  assert.doesNotMatch(telemetryCtrlSrc, /headers\??\.\s*\[\s*['"](?:cf-connecting-ip|x-forwarded-for)['"]\s*\]/i);
  assert.doesNotMatch(trafficSrc, /headers\??\.\s*\[\s*['"](?:cf-connecting-ip|x-forwarded-for)['"]\s*\]/i);

  // Admin login verifies password BEFORE role and returns uniform 401 (no 403 role oracle)
  const origBduLogin = BduService.login;
  const origHasRole = IdentityAdminService.hasRole;
  const origRegister = BduIdentityService.register;
  const origAdminKey = process.env.ADMIN_DASHBOARD_KEY;
  let registered = false;
  try {
    BduService.login = async (user, pw) => {
      if (pw !== 'correct-pass') {
        const e = new Error('Sai mật khẩu');
        e.status = 401;
        throw e;
      }
      return { token: 'tok', mssv: user, name: 'Test', expires_in: 3600 };
    };
    IdentityAdminService.hasRole = async (mssv) => mssv === '24050001';
    BduIdentityService.register = () => { registered = true; };

    const resBadAdmin = makeRes();
    await AdminDashboardController.login({ ip: '10.0.0.10', body: { username: '24050001', password: 'wrong' } }, resBadAdmin);
    const resBadUser = makeRes();
    await AdminDashboardController.login({ ip: '10.0.0.11', body: { username: '24059999', password: 'wrong' } }, resBadUser);
    const resGoodNonAdmin = makeRes();
    await AdminDashboardController.login({ ip: '10.0.0.12', body: { username: '24059999', password: 'correct-pass' } }, resGoodNonAdmin);

    assert.equal(resBadAdmin.statusCode, 401);
    assert.equal(resBadUser.statusCode, 401);
    assert.equal(resGoodNonAdmin.statusCode, 401);
    assert.equal(resBadAdmin.body.message, resBadUser.body.message);
    assert.equal(resBadAdmin.body.message, resGoodNonAdmin.body.message);
    assert.equal(registered, false, 'Non-admin login must not register BDU session');

    // requireAdmin throttles repeated invalid x-admin-key attempts -> 429 on 6th
    process.env.ADMIN_DASHBOARD_KEY = 'super-secret-admin-key-test';
    for (let i = 0; i < 5; i += 1) {
      const r = makeRes();
      await AdminDashboardController.requireAdmin({ ip: '10.0.0.99', headers: { 'x-admin-key': 'wrong-key' } }, r, () => {});
      assert.equal(r.statusCode, 401);
    }
    const r6 = makeRes();
    await AdminDashboardController.requireAdmin({ ip: '10.0.0.99', headers: { 'x-admin-key': 'wrong-key' } }, r6, () => {});
    assert.equal(r6.statusCode, 429, 'requireAdmin must throttle repeated invalid x-admin-key attempts');
  } finally {
    BduService.login = origBduLogin;
    IdentityAdminService.hasRole = origHasRole;
    BduIdentityService.register = origRegister;
    if (origAdminKey === undefined) delete process.env.ADMIN_DASHBOARD_KEY; else process.env.ADMIN_DASHBOARD_KEY = origAdminKey;
  }
});

// 10. telemetry:unbounded-presence-map-and-future-timestamp
await check('Telemetry clamps future/past timestamps and bounds presenceMap at 2000 entries', async () => {
  clearInMemoryTelemetryForTests();
  const futureEvent = sanitizeInteractionEvent({
    event_type: 'page_view',
    session_id: 's-future',
    page_path: '/gpa',
    at: '2099-01-01T00:00:00.000Z'
  });
  assert.ok(Math.abs(futureEvent.createdAt.getTime() - Date.now()) < 10_000, 'Future timestamp must be clamped to current time');

  const pastEvent = sanitizeInteractionEvent({
    event_type: 'page_view',
    session_id: 's-past',
    page_path: '/gpa',
    at: '2020-01-01T00:00:00.000Z'
  });
  assert.ok(Math.abs(pastEvent.createdAt.getTime() - Date.now()) < 10_000, 'Ancient timestamp must be clamped to current time');

  const now = Date.now();
  for (let i = 0; i < 2200; i += 1) {
    const ev = sanitizeInteractionEvent({ event_type: 'click', session_id: `sess-${i}`, page_path: '/gpa' });
    updatePresenceForTests(ev, now);
  }
  const snap = await InteractionTelemetryService.getLiveSnapshot(async () => ({ rows: [] }));
  assert.ok(snap.onlineCount <= 2000, `presenceMap must be capped at 2000, got ${snap.onlineCount}`);
  clearInMemoryTelemetryForTests();
});

// 11. survey:legacy-sse-token-no-auth
await check('Legacy GET /api/survey/stream returns HTTP 410 Gone and never runs automation', async () => {
  const origRun = SurveyService.runAutoSurvey;
  let called = false;
  SurveyService.runAutoSurvey = async () => { called = true; return { success: true }; };
  try {
    const res = makeRes();
    await SurveyController.streamSurvey({ query: { token: 'leaked-token', mssv: '24050001' } }, res);
    assert.equal(res.statusCode, 410);
    assert.equal(res.body.code, 'ENDPOINT_DEPRECATED');
    assert.equal(called, false);
  } finally {
    SurveyService.runAutoSurvey = origRun;
  }
});

// 12 & 13. media:r2-proxy-missing-prefix-allowlist-and-rate-limit & media:sharp-processing-before-upload-quota
await check('R2 media proxy enforces public prefix allowlist & rate limiter; upload quota runs before Sharp', async () => {
  assert.equal(MediaStorageInternals.isPublicReadMediaKey('posts/2026/05/a.webp'), true);
  assert.equal(MediaStorageInternals.isPublicReadMediaKey('comments/2026/05/a.gif'), true);
  assert.equal(MediaStorageInternals.isPublicReadMediaKey('avatars/24050001/a.webp'), true);
  assert.equal(MediaStorageInternals.isPublicReadMediaKey('backups/db.sql'), false);
  assert.equal(MediaStorageInternals.isPublicReadMediaKey('private/secret.txt'), false);

  await assert.rejects(
    () => MediaStorageService.getObject('backups/2026.sql'),
    (err) => err?.status === 404
  );

  const appSrc = fs.readFileSync('backend/src/app.js', 'utf8');
  assert.match(appSrc, /app\.get\('\/media\/r2\/\*',\s*mediaReadLimiter/, '/media/r2/* must use mediaReadLimiter');

  const uploadSrc = fs.readFileSync('backend/src/services/media-upload.service.js', 'utf8');
  const quotaIdx = uploadSrc.indexOf('assertUploadQuota(cleanMssv)');
  const sharpIdx = uploadSrc.indexOf('processImageBuffer(file.buffer)');
  assert.ok(quotaIdx > 0 && sharpIdx > quotaIdx, 'uploadImage must check quota before processImageBuffer');

  const avatarSrc = fs.readFileSync('backend/src/modules/media/avatar-override.service.js', 'utf8');
  const avatarQuotaIdx = avatarSrc.indexOf('assertAvatarUploadQuota(cleanActor)');
  const avatarSharpIdx = avatarSrc.indexOf('processAvatarBuffer(file.buffer)');
  assert.ok(avatarQuotaIdx > 0 && avatarSharpIdx > avatarQuotaIdx, 'AvatarOverrideService.upload must check quota before processAvatarBuffer');
});

// 14. wordfmt:docx-zip-bomb-dos
await check('WordFmt archive guard rejects excess entries, path traversal, and oversized deflated XML/media', () => {
  // Too many entries
  const manyZip = new AdmZip();
  for (let i = 0; i < 1005; i += 1) manyZip.addFile(`word/e${i}.txt`, Buffer.from('x'));
  assert.throws(
    () => assertSafeDocxArchive(new AdmZip(manyZip.toBuffer())),
    (err) => err?.status === 413 && err?.code === 'DOCX_LIMIT_EXCEEDED'
  );

  // High-compression XML bomb (2MB zeros compressed to ~2KB -> ratio > 100)
  const bombZip = new AdmZip();
  bombZip.addFile('word/document.xml', Buffer.alloc(2 * 1024 * 1024, 'A'));
  assert.throws(
    () => assertSafeDocxArchive(new AdmZip(bombZip.toBuffer())),
    (err) => err?.status === 413 && err?.code === 'DOCX_LIMIT_EXCEEDED'
  );

  // Bounded entry inflation cap (including spoofed entry.header.size smaller than real inflated payload)
  const boundedZip = new AdmZip(bombZip.toBuffer());
  const bombEntry = boundedZip.getEntry('word/document.xml');
  assert.throws(
    () => readDocxEntryBufferBounded(bombEntry, 4096),
    (err) => err?.status === 413 && err?.code === 'DOCX_LIMIT_EXCEEDED'
  );
  const spoofedEntry = {
    entryName: 'word/document.xml',
    header: { method: 8, size: 128, compressedSize: bombEntry.header.compressedSize },
    getCompressedData: () => bombEntry.getCompressedData()
  };
  assert.throws(
    () => readDocxEntryBufferBounded(spoofedEntry, 4096),
    (err) => err?.status === 413 && err?.code === 'DOCX_LIMIT_EXCEEDED'
  );

  // Path traversal entry rejected (raw zip entry name bypassing AdmZip.addFile normalization)
  const travArchive = {
    getEntries: () => [{
      entryName: '../outside.xml',
      isDirectory: false,
      header: { size: 4, compressedSize: 4, method: 0 },
      getData: () => Buffer.from('<a/>')
    }]
  };
  assert.throws(
    () => assertSafeDocxArchive(travArchive),
    (err) => err?.status === 400 && err?.code === 'DOCX_INVALID_PATH'
  );

  // Preview renderer marks oversized images as placeholder without unbounded allocation
  const bigImgZip = new AdmZip();
  bigImgZip.addFile('word/media/huge.png', Buffer.alloc(2 * 1024 * 1024, 0));
  const rels = new Map([['rId1', { target: 'media/huge.png', type: 'http://schemas.openxmlformats.org/officeDocument/2006/relationships/image' }]]);
  const mediaMap = extractSafeMediaMap(new AdmZip(bigImgZip.toBuffer()), rels);
  assert.equal(mediaMap.get('rId1')?.placeholder, true);
  assert.equal(mediaMap.get('rId1')?.reason, 'size_cap');
});

// 15. availability:unbounded-queues-and-fetches
await check('AsyncQueue, EnglishExerciseQueueManager, outputOwners, and upstream fetches enforce caps and timeouts', async () => {
  const q = new AsyncQueue({ concurrency: 1, maxQueueSize: 2, name: 'CapTest' });
  let releaseFirst;
  const blocker = new Promise((r) => { releaseFirst = r; });
  const p1 = q.enqueue(() => blocker);
  const p2 = q.enqueue(async () => 'ok2');
  const p3 = q.enqueue(async () => 'ok3');
  await assert.rejects(
    () => q.enqueue(async () => 'overflow'),
    (err) => err?.status === 503 && err?.code === 'QUEUE_FULL'
  );
  releaseFirst('ok1');
  await Promise.all([p1, p2, p3]);

  const eq = new EnglishExerciseInternals.EnglishExerciseQueueManager(1, 1);
  let releaseEq;
  const eqBlocker = new Promise((r) => { releaseEq = r; });
  const mkJob = (id) => ({ id, session: { logs: [], subscribers: new Set(), job: null }, controller: new AbortController(), runFn: () => eqBlocker });
  eq.enqueue(mkJob('e1'));
  eq.enqueue(mkJob('e2'));
  assert.throws(() => eq.enqueue(mkJob('e3')), (err) => err?.status === 503 && err?.code === 'QUEUE_FULL');
  releaseEq();
  await new Promise((r) => setTimeout(r, 30));

  const wfSrc = fs.readFileSync('backend/src/services/wordfmt.service.js', 'utf8');
  assert.match(wfSrc, /outputOwners\.delete\(file\)/, 'cleanOldTempFiles must prune outputOwners');
  const bduSrc = fs.readFileSync('backend/src/services/bdu.service.js', 'utf8');
  assert.ok((bduSrc.match(/signal:\s*profileTimeoutSignal\(/g) || []).length >= 5, 'All BDU fetch calls must pass timeout signal');
  const surveySrc = fs.readFileSync('backend/src/modules/survey/survey.service.js', 'utf8');
  assert.match(surveySrc, /AbortSignal\.timeout\(/, 'SurveyService fetch must pass AbortSignal.timeout');
  const trainingSrc = fs.readFileSync('backend/src/modules/training/training-score.service.js', 'utf8');
  assert.match(trainingSrc, /AbortSignal\.timeout\(/, 'TrainingScoreService fetch must pass AbortSignal.timeout');
});

if (failed > 0) {
  console.error(`\n✗ Security remediation regression suite: ${failed} failed, ${passed} passed.`);
  process.exit(1);
}
console.log(`\n✓ Security remediation regression suite: ${passed}/${passed} passed.`);
