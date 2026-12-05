import crypto from 'node:crypto';
import net from 'node:net';
import { WebSocketServer } from 'ws';
import { query } from '../db/database.js';
import { BduIdentityService } from './bdu-identity.service.js';
import { normalizeCourseCode } from './learning.service.js';
import { ServiceLockService } from './service-lock.service.js';

const WS_PATH = '/ws/community';
const MAX_PAYLOAD = 16 * 1024;
const WS_OPEN = 1;
const DEFAULT_AUTH_TIMEOUT_MS = 30_000;
const DEFAULT_MAX_BUFFERED_BYTES = 512 * 1024;
const DEFAULT_MAX_WS_CLIENTS = 1000;
const DEFAULT_MAX_WS_CLIENTS_PER_IP = 25;
const DEFAULT_MAX_WS_CLIENTS_PER_MSSV = 10;
const DEFAULT_MAX_ROOMS_PER_CLIENT = 50;
const MAX_ROOM_NAME_LENGTH = 128;
const DEFAULT_WS_MSG_RATE_LIMIT_MAX = 60;
const DEFAULT_WS_MSG_RATE_LIMIT_WINDOW_MS = 10_000;
const DEFAULT_WS_AUTH_MAX_TTL_MS = 4 * 60 * 60 * 1000;

function positiveInteger(value, fallback) {
  const parsed = Number.parseInt(String(value || ''), 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function authTimeoutMs() {
  return positiveInteger(process.env.WS_AUTH_TIMEOUT_MS, DEFAULT_AUTH_TIMEOUT_MS);
}

function maxBufferedBytes() {
  return positiveInteger(process.env.WS_MAX_BUFFERED_BYTES, DEFAULT_MAX_BUFFERED_BYTES);
}

function maxWsClients() {
  return positiveInteger(process.env.WS_MAX_CLIENTS, DEFAULT_MAX_WS_CLIENTS);
}

function maxWsClientsPerIp() {
  return positiveInteger(process.env.WS_MAX_CLIENTS_PER_IP, DEFAULT_MAX_WS_CLIENTS_PER_IP);
}

function maxWsClientsPerMssv() {
  return positiveInteger(process.env.WS_MAX_CLIENTS_PER_MSSV, DEFAULT_MAX_WS_CLIENTS_PER_MSSV);
}

function maxRoomsPerClient() {
  return positiveInteger(process.env.WS_MAX_ROOMS_PER_CLIENT, DEFAULT_MAX_ROOMS_PER_CLIENT);
}

function wsMsgRateLimitMax() {
  return positiveInteger(process.env.WS_MSG_RATE_LIMIT_MAX, DEFAULT_WS_MSG_RATE_LIMIT_MAX);
}

function wsAuthMaxTtlMs() {
  return positiveInteger(process.env.WS_AUTH_MAX_TTL_MS, DEFAULT_WS_AUTH_MAX_TTL_MS);
}

function firstHeaderValue(value) {
  return String(Array.isArray(value) ? value[0] : value || '')
    .split(',')[0]
    .trim();
}

function normalizeIpAddress(raw) {
  const value = String(raw || '').trim();
  if (!value) return '';
  if (value.toLowerCase().startsWith('::ffff:')) {
    const v4 = value.slice(7);
    if (net.isIP(v4) === 4) return v4;
  }
  return value;
}

function addTrustedTokensToBlockList(blockList, rawSpec) {
  const tokens = String(rawSpec || '').split(',').map((t) => t.trim().toLowerCase()).filter(Boolean);
  for (const token of tokens) {
    if (token === 'loopback') {
      blockList.addSubnet('127.0.0.0', 8, 'ipv4');
      blockList.addAddress('::1', 'ipv6');
      continue;
    }
    if (token === 'linklocal') {
      blockList.addSubnet('169.254.0.0', 16, 'ipv4');
      blockList.addSubnet('fe80::', 10, 'ipv6');
      continue;
    }
    if (token === 'uniquelocal') {
      blockList.addSubnet('10.0.0.0', 8, 'ipv4');
      blockList.addSubnet('172.16.0.0', 12, 'ipv4');
      blockList.addSubnet('192.168.0.0', 16, 'ipv4');
      blockList.addSubnet('fc00::', 7, 'ipv6');
      continue;
    }
    const cidrMatch = token.match(/^([^/]+)\/(\d+)$/);
    if (cidrMatch) {
      const addr = normalizeIpAddress(cidrMatch[1]);
      const prefix = Number.parseInt(cidrMatch[2], 10);
      const family = net.isIP(addr);
      if (family === 4 && prefix >= 0 && prefix <= 32) {
        blockList.addSubnet(addr, prefix, 'ipv4');
      } else if (family === 6 && prefix >= 0 && prefix <= 128) {
        blockList.addSubnet(addr, prefix, 'ipv6');
      }
      continue;
    }
    const addr = normalizeIpAddress(token);
    const family = net.isIP(addr);
    if (family === 4) blockList.addAddress(addr, 'ipv4');
    else if (family === 6) blockList.addAddress(addr, 'ipv6');
  }
}

/**
 * Xác định IP client cho kết nối WebSocket nhất quán với cấu hình `TRUST_PROXY`
 * trong `app.js`: đọc `X-Forwarded-For` từ PHẢI sang TRÁI theo số hop tin cậy
 * (mặc định 1 khi `TRUST_PROXY=true` hoặc `NODE_ENV=production`), không bao giờ
 * tin phần tử ngoài cùng bên trái có thể bị client giả mạo.
 */
export function resolveWsClientIp(request) {
  const socketIp = normalizeIpAddress(request?.socket?.remoteAddress);
  if (!socketIp) return null;

  const trustProxy = String(process.env.TRUST_PROXY || '').trim().toLowerCase();
  let mode = 'none';
  let hopCount = 0;
  let trustedBlockList = null;

  if (trustProxy === 'false' || trustProxy === '0') {
    mode = 'none';
  } else if (/^\d+$/.test(trustProxy)) {
    hopCount = Number(trustProxy);
    mode = hopCount > 0 ? 'hops' : 'none';
  } else if (trustProxy === 'true' || (!trustProxy && process.env.NODE_ENV === 'production')) {
    hopCount = 1;
    mode = 'hops';
  } else if (trustProxy) {
    trustedBlockList = new net.BlockList();
    addTrustedTokensToBlockList(trustedBlockList, trustProxy);
    mode = 'subnets';
  }

  if (mode === 'none') return socketIp;

  const rawXff = request?.headers?.['x-forwarded-for'];
  const xffHeader = Array.isArray(rawXff) ? rawXff.join(',') : String(rawXff || '');
  const rawEntries = xffHeader
    .split(',')
    .map((part) => normalizeIpAddress(part))
    .filter(Boolean);

  if (rawEntries.length === 0) return socketIp;

  const chain = [socketIp, ...rawEntries.slice().reverse()];

  if (mode === 'hops') {
    let resolved = socketIp;
    const limit = Math.min(hopCount, chain.length - 1);
    for (let i = 1; i <= limit; i += 1) {
      if (net.isIP(chain[i]) === 0) break;
      resolved = chain[i];
    }
    return resolved;
  }

  let resolved = socketIp;
  for (let i = 0; i < chain.length - 1; i += 1) {
    const addr = chain[i];
    const family = net.isIP(addr);
    if (family === 0) break;
    const isTrusted = trustedBlockList.check(addr, family === 4 ? 'ipv4' : 'ipv6');
    if (!isTrusted) return addr;
    const next = chain[i + 1];
    if (net.isIP(next) === 0) return addr;
    resolved = next;
  }
  return resolved;
}

function getForwardedHost(request) {
  const xForwardedHost = firstHeaderValue(request.headers['x-forwarded-host']);
  if (xForwardedHost) return xForwardedHost;

  const forwarded = firstHeaderValue(request.headers.forwarded);
  const hostPart = forwarded.split(';').find((part) => part.trim().toLowerCase().startsWith('host='));
  return hostPart ? hostPart.split('=').slice(1).join('=').trim().replace(/^"|"$/g, '') : '';
}

function normalizeHost(value, protocol) {
  if (!value) return '';
  try {
    return new URL(`${protocol}//${value}`).host;
  } catch {
    return '';
  }
}

function configuredOrigins() {
  return String(process.env.WS_ALLOWED_ORIGINS || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)
    .map((origin) => {
      try {
        const parsed = new URL(origin);
        return ['http:', 'https:'].includes(parsed.protocol) ? parsed.origin : '';
      } catch {
        return '';
      }
    })
    .filter(Boolean);
}

function trustsProxyHeaders() {
  return ['1', 'true', 'yes', 'on'].includes(String(process.env.WS_TRUST_PROXY || '').toLowerCase());
}

function isAllowedOrigin(request) {
  const origin = firstHeaderValue(request.headers.origin);
  // Non-browser clients may omit Origin. They are still required to authenticate
  // with a bearer token before they can receive any room events.
  if (!origin) return true;

  let originUrl;
  try {
    originUrl = new URL(origin);
  } catch {
    return false;
  }
  if (!['http:', 'https:'].includes(originUrl.protocol)) return false;

  const allowedOrigins = configuredOrigins();
  // An explicit allowlist is authoritative. This supports a frontend served
  // from another origin without making a forged Host header meaningful.
  if (allowedOrigins.length) return allowedOrigins.includes(originUrl.origin);

  // Reverse proxies commonly replace Host with their upstream address while
  // preserving the public host in X-Forwarded-Host or Forwarded. Only compare
  // that value when deployment has explicitly marked the proxy as trusted.
  const requestHosts = [normalizeHost(firstHeaderValue(request.headers.host), originUrl.protocol)];
  if (trustsProxyHeaders()) {
    requestHosts.push(normalizeHost(getForwardedHost(request), originUrl.protocol));
  }
  return requestHosts.filter(Boolean).includes(originUrl.host);
}

function jsonSend(ws, payload) {
  if (!ws || ws.readyState !== WS_OPEN) return false;
  // A slow client can otherwise make each broadcast retain more memory until
  // the server is killed. Its next reconnect will receive a recovery refetch.
  if (ws.bufferedAmount > maxBufferedBytes()) {
    try { ws.terminate(); } catch {}
    return false;
  }
  try {
    ws.send(JSON.stringify(payload));
    return true;
  } catch {
    try { ws.terminate(); } catch {}
    return false;
  }
}

function normalizeMssv(value) {
  return String(value || '').trim().toUpperCase();
}

function communityPostRoom(postId) {
  return `community-post:${String(postId)}`;
}

function coursePostRoom(postId) {
  return `course-post:${String(postId)}`;
}

function clanRoom(clanId) {
  return `clan:${String(clanId)}`;
}

function courseRoom(courseCode) {
  return `course:${normalizeCourseCode(courseCode)}`;
}

function scopeRoom(scope, scopeId) {
  if (scope === 'clan') return clanRoom(scopeId);
  if (scope === 'course') return courseRoom(scopeId);
  return 'forum';
}

class CommunityRealtimeGateway {
  constructor() {
    this.wss = null;
    this.httpServer = null;
    this.clients = new Set();
    this.rooms = new Map();
    this.heartbeat = null;
  }

  countClientsByIp(remoteIp) {
    if (!remoteIp) return 0;
    let count = 0;
    for (const client of this.clients) {
      if (client.remoteIp === remoteIp) count += 1;
    }
    return count;
  }

  countClientsByMssv(mssv) {
    if (!mssv) return 0;
    let count = 0;
    for (const client of this.clients) {
      if (client.authenticated && client.mssv === mssv) count += 1;
    }
    return count;
  }

  attach(httpServer) {
    if (this.wss) return this;
    this.httpServer = httpServer;
    this.wss = new WebSocketServer({ noServer: true, maxPayload: MAX_PAYLOAD });

    // CDN/proxy trong production từng brotli-nén cả luồng WebSocket khi trình
    // duyệt gửi `Accept-Encoding: br`, làm frame bị hỏng ("Invalid frame header")
    // và gây cảm giác socket phản hồi rất chậm. `no-transform` buộc mọi tầng
    // trung gian giữ nguyên byte của kết nối đã nâng cấp.
    this.wss.on('headers', (headers) => {
      headers.push('Cache-Control: no-transform');
      headers.push('X-Accel-Buffering: no');
    });

    // Vì sao handler là async: cần await ServiceLockService.getStatus() để biết
    // dịch vụ có đang khóa bảo trì hay không. EventEmitter của Node KHÔNG bắt
    // promise bị reject (giống Express 4 với middleware async), nên toàn bộ thân
    // handler phải nằm trong try/catch; nếu không, một lỗi bất ngờ sẽ thành
    // unhandled rejection và có thể hạ tiến trình.
    httpServer.on('upgrade', async (request, socket, head) => {
      try {
        let url;
        try {
          url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
        } catch {
          socket.destroy();
          return;
        }
        if (url.pathname !== WS_PATH) return;
        if (!isAllowedOrigin(request)) {
          socket.destroy();
          return;
        }

        // Công tắc khóa dịch vụ theo nhóm: chỉ từ chối nâng cấp kết nối mới khi
        // nhóm `community` đang khóa. Nhóm khác (wordfmt, vocab...) khóa không
        // được chặn oan realtime của Community.
        // Phải trả lời thô ở tầng socket vì handshake WebSocket không đi qua
        // Express nên không có `res`/middleware nào chặn sẵn; nếu chỉ ngồi im,
        // client sẽ treo ở trạng thái CONNECTING cho tới khi hết timeout. Mọi
        // nhánh kết thúc đều phải `return` để không chạy tiếp xuống handleUpgrade
        // sau khi đã đóng socket.
        let locked = false;
        try {
          const status = await ServiceLockService.getStatus();
          locked = Boolean(status && status.groups && status.groups.community && status.groups.community.locked);
        } catch {
          // Fail-open giống cửa chặn HTTP: không đọc được trạng thái (DB hỏng...)
          // thì coi như KHÔNG khóa, thay vì tự khóa oan cả realtime.
          locked = false;
        }
        if (locked) {
          socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
          return;
        }

        if (this.clients.size >= maxWsClients()) {
          socket.end('HTTP/1.1 503 Service Unavailable\r\nConnection: close\r\n\r\n');
          return;
        }
        const remoteIp = resolveWsClientIp(request);
        if (remoteIp && this.countClientsByIp(remoteIp) >= maxWsClientsPerIp()) {
          socket.end('HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n');
          return;
        }

        this.wss.handleUpgrade(request, socket, head, (ws) => {
          this.wss.emit('connection', ws, request);
        });
      } catch {
        // Không để bất kỳ nhánh nào rò promise ra ngoài; đóng socket để client
        // không bị treo nửa vời khi handshake hỏng.
        socket.destroy();
      }
    });

    this.wss.on('connection', (ws, request) => this.handleConnection(ws, request));
    this.heartbeat = setInterval(() => {
      for (const client of this.clients) {
        if (client.isAlive === false) {
          try { client.ws.terminate(); } catch {}
          continue;
        }
        client.isAlive = false;
        try {
          client.ws.ping();
        } catch {
          try { client.ws.terminate(); } catch {}
        }
      }
    }, 30_000);
    this.heartbeat.unref?.();
    return this;
  }

  handleConnection(ws, request = null) {
    const client = {
      ws,
      mssv: null,
      remoteIp: resolveWsClientIp(request),
      authenticated: false,
      authenticating: false,
      authenticatedAt: 0,
      detached: false,
      generation: 0,
      rooms: new Set(),
      requestedRooms: new Set(),
      clanPostRooms: new Map(),
      msgWindowStart: 0,
      msgCount: 0,
      isAlive: true,
      authTimer: setTimeout(() => {
        // A process restart makes restored sessions re-verify against BDU.
        // Never sever a socket merely because that verification is still in
        // flight; BDU can be slower than an arbitrary local timeout.
        if (!client.detached && !client.authenticated && !client.authenticating) {
          try { ws.close(1008, 'Thiếu xác thực socket'); } catch {}
        }
      }, authTimeoutMs())
    };
    this.clients.add(client);
    ws.on('pong', () => { client.isAlive = true; });
    ws.on('message', (raw) => this.handleMessage(client, raw).catch((error) => this.handleMessageError(client, error)));
    ws.on('close', () => this.removeClient(client));
    ws.on('error', () => this.removeClient(client));
    jsonSend(ws, { type: 'hello', protocol: 1, requiresAuthMessage: true });
  }

  isClientAttached(client) {
    return Boolean(client && !client.detached && this.clients.has(client) && client.ws.readyState === WS_OPEN);
  }

  handleMessageError(client, error) {
    if (!this.isClientAttached(client)) return;
    const isInvalidAuth = error?.status === 401 || error?.code === 'AUTH_INVALID';
    const isUnavailable = error?.retryable || error?.status >= 500 || error?.code === 'AUTH_UNAVAILABLE';
    const isClientError = Number(error?.status) >= 400 && Number(error?.status) < 500;
    jsonSend(client.ws, {
      type: 'error',
      code: isInvalidAuth ? 'AUTH_INVALID' : (isUnavailable ? 'AUTH_UNAVAILABLE' : (isClientError && error?.code ? error.code : 'INTERNAL_ERROR')),
      message: error?.message || 'Lỗi xử lý socket.'
    });
    if (isInvalidAuth) {
      try { client.ws.close(1008, 'Phiên không hợp lệ'); } catch {}
    } else if (isUnavailable) {
      // 1013 explicitly tells browsers/proxies that reconnecting later is OK.
      try { client.ws.close(1013, 'Xác thực tạm thời không khả dụng'); } catch {}
    }
  }

  async handleMessage(client, raw) {
    if (!this.isClientAttached(client)) return;
    if (raw.length > MAX_PAYLOAD) {
      try { client.ws.close(1009, 'Payload quá lớn'); } catch {}
      return;
    }
    const nowMs = Date.now();
    if (!client.msgWindowStart || nowMs - client.msgWindowStart >= DEFAULT_WS_MSG_RATE_LIMIT_WINDOW_MS) {
      client.msgWindowStart = nowMs;
      client.msgCount = 0;
    }
    client.msgCount += 1;
    if (client.msgCount > wsMsgRateLimitMax()) {
      jsonSend(client.ws, { type: 'error', code: 'RATE_LIMITED', message: 'Bạn gửi quá nhiều yêu cầu, vui lòng thử lại sau.' });
      return;
    }
    let message;
    try {
      message = JSON.parse(raw.toString('utf8'));
    } catch {
      jsonSend(client.ws, { type: 'error', code: 'INVALID_JSON', message: 'Message không hợp lệ.' });
      return;
    }

    if (message.type === 'auth') {
      if (client.authenticated || client.authenticating) return;
      const token = String(message.token || '').trim();
      if (!token) {
        const error = new Error('Thiếu mã xác thực socket.');
        error.status = 401;
        throw error;
      }
      const generation = client.generation;
      client.authenticating = true;
      try {
        const mssv = normalizeMssv(await BduIdentityService.resolveVerifiedMssv(`Bearer ${token}`));
        // The socket may have closed while the external BDU lookup was in
        // flight. Do not resurrect it or leave a stale room subscriber.
        if (!this.isClientAttached(client) || client.generation !== generation) return;
        if (this.countClientsByMssv(mssv) >= maxWsClientsPerMssv()) {
          jsonSend(client.ws, { type: 'error', code: 'TOO_MANY_CONNECTIONS', message: 'Bạn đang mở quá nhiều kết nối realtime cùng lúc.' });
          try { client.ws.close(1008, 'Quá giới hạn kết nối'); } catch {}
          return;
        }
        client.mssv = mssv;
        client.authenticated = true;
        client.authenticatedAt = Date.now();
        clearTimeout(client.authTimer);
        this.join(client, 'forum');
        if (!this.isClientAttached(client) || client.generation !== generation) return;
        jsonSend(client.ws, { type: 'auth.ok', mssv: client.mssv, rooms: [...client.rooms] });
      } finally {
        if (client.generation === generation) client.authenticating = false;
      }
      return;
    }

    if (!client.authenticated) {
      jsonSend(client.ws, { type: 'error', code: 'AUTH_REQUIRED', message: 'Cần xác thực socket trước.' });
      return;
    }
    if (client.authenticatedAt && Date.now() - client.authenticatedAt > wsAuthMaxTtlMs()) {
      jsonSend(client.ws, { type: 'error', code: 'AUTH_EXPIRED', message: 'Phiên socket đã hết hạn, vui lòng kết nối lại.' });
      try { client.ws.close(1008, 'Phiên socket đã hết hạn'); } catch {}
      return;
    }
    if (message.type === 'subscribe') {
      const requested = String(message.room || '').trim();
      if (!requested || requested.length > MAX_ROOM_NAME_LENGTH) {
        jsonSend(client.ws, { type: 'error', code: 'ROOM_INVALID', message: 'Room không hợp lệ.' });
        return;
      }
      const room = requested;
      if (!client.rooms.has(room) && client.rooms.size >= maxRoomsPerClient()) {
        jsonSend(client.ws, { type: 'error', code: 'ROOM_LIMIT_EXCEEDED', room: requested, message: 'Đã đạt giới hạn số lượng room theo dõi.' });
        return;
      }
      client.requestedRooms.add(room);
      let access;
      try {
        access = await this.canJoin(client, room);
      } catch (err) {
        client.requestedRooms.delete(room);
        throw err;
      }
      // canJoin cũ trả boolean; bản mới trả { allowed, clanId } để phục vụ
      // thu hồi room bài viết clan khi bị kick/rời clan.
      const allowed = access === true || access?.allowed === true;
      const clanId = access !== null && typeof access === 'object' && access.clanId != null ? String(access.clanId) : null;
      if (allowed) {
        // `unsubscribe` may arrive while canJoin is waiting on PostgreSQL.
        // Honor the newest client intent rather than adding a ghost room.
        if (!this.isClientAttached(client) || !client.requestedRooms.has(room)) return;
        if (clanId && room.startsWith('community-post:')) {
          if (!client.clanPostRooms) client.clanPostRooms = new Map();
          client.clanPostRooms.set(room, clanId);
        }
        this.join(client, room);
        if (this.isClientAttached(client)) {
          jsonSend(client.ws, { type: 'subscribed', room: requested });
        }
      } else {
        client.requestedRooms.delete(room);
        if (this.isClientAttached(client)) jsonSend(client.ws, { type: 'error', code: 'ROOM_FORBIDDEN', room: requested, message: 'Không có quyền theo dõi room này.' });
      }
      return;
    }
    if (message.type === 'unsubscribe') {
      const room = String(message.room || '').trim();
      client.requestedRooms.delete(room);
      this.leave(client, room);
      return;
    }
    if (message.type === 'ping') jsonSend(client.ws, { type: 'pong', at: new Date().toISOString() });
  }

  async canJoin(client, room) {
    const denied = { allowed: false };
    if (room === 'forum') return { allowed: true };
    // `this.query` cho phép test bơm truy vấn giả; production luôn dùng pool thật.
    const runQuery = typeof this.query === 'function' ? this.query : query;
    const communityPostMatch = room.match(/^community-post:(\d+)$/);
    if (communityPostMatch) {
      const result = await runQuery(`
        SELECT scope, scope_id
        FROM community_posts
        WHERE id = $1 AND deleted_at IS NULL
      `,
        [communityPostMatch[1]]
      );
      if (!result.rowCount) return denied;
      const post = result.rows[0];
      if (post.scope !== 'clan') return { allowed: true };
      const allowed = await this.isClanMember(client.mssv, post.scope_id);
      return {
        allowed,
        clanId: allowed && post.scope_id != null ? String(post.scope_id) : null
      };
    }
    const coursePostMatch = room.match(/^course-post:(\d+)$/);
    if (coursePostMatch) {
      const result = await query(`
        SELECT courses.normalized_code AS course_code
        FROM course_posts
        JOIN courses ON courses.id = course_posts.course_id
        WHERE course_posts.id = $1
        LIMIT 1
      `, [coursePostMatch[1]]);
      return { allowed: result.rowCount > 0 && await this.isCourseMember(client.mssv, result.rows[0].course_code) };
    }
    const clanMatch = room.match(/^clan:(\d+)$/);
    if (clanMatch) return { allowed: await this.isClanMember(client.mssv, clanMatch[1]) };
    const courseMatch = room.match(/^course:(.+)$/);
    if (courseMatch) return { allowed: await this.isCourseMember(client.mssv, courseMatch[1]) };
    return denied;
  }

  async isClanMember(mssv, clanId) {
    if (!mssv) return false;
    const result = await query(
      'SELECT 1 FROM student_clans WHERE mssv = $1 AND clan_id = $2 LIMIT 1',
      [mssv, clanId]
    );
    return result.rowCount > 0;
  }

  async isCourseMember(mssv, courseCode) {
    if (!mssv) return false;
    const normalizedCode = normalizeCourseCode(courseCode);
    if (!normalizedCode) return false;
    const result = await query(`
      SELECT 1
      FROM courses c
      JOIN student_courses sc ON sc.course_id = c.id
      JOIN students s ON s.mssv = sc.mssv
      WHERE sc.mssv = $1
        AND c.normalized_code = $2
        AND s.course_synced_at IS NOT NULL
        AND sc.last_seen_at = s.course_synced_at
      LIMIT 1;
    `, [mssv, normalizedCode]);
    return result.rowCount > 0;
  }

  join(client, room) {
    if (!room || !this.isClientAttached(client)) return false;
    if (client.rooms.has(room)) return true;
    client.rooms.add(room);
    if (!this.rooms.has(room)) this.rooms.set(room, new Set());
    this.rooms.get(room).add(client);
    return true;
  }

  detachRoom(client, room) {
    if (!room || !client.rooms.has(room)) return false;
    client.rooms.delete(room);
    client.clanPostRooms?.delete(room);
    const members = this.rooms.get(room);
    members?.delete(client);
    if (members && members.size === 0) this.rooms.delete(room);
    return true;
  }

  leave(client, room) {
    this.detachRoom(client, room);
  }

  removeClient(client) {
    if (!client || client.detached) return;
    client.detached = true;
    client.generation += 1;
    clearTimeout(client.authTimer);
    for (const room of [...client.rooms]) this.leave(client, room);
    client.requestedRooms.clear();
    client.clanPostRooms?.clear();
    this.clients.delete(client);
  }

  emitToRooms(rooms, type, data, { perClient = null } = {}) {
    const envelope = {
      type,
      eventId: crypto.randomUUID(),
      occurredAt: new Date().toISOString(),
      data
    };
    const recipients = new Set();
    rooms.filter(Boolean).forEach((room) => {
      for (const client of this.rooms.get(room) || []) recipients.add(client);
    });
    recipients.forEach((client) => {
      let payload = envelope;
      if (perClient) {
        const tailored = perClient(client);
        if (tailored === null || tailored === undefined) return;
        payload = { ...envelope, data: tailored };
      }
      jsonSend(client.ws, payload);
    });
  }

  publishPostCreated(post) {
    const rooms = [scopeRoom(post.scope, post.scope_id)];
    this.emitToRooms(rooms, 'community.post.created', {
      postId: String(post.id), scope: post.scope, scopeId: post.scope_id || null,
      courseCode: post.scope === 'course' ? normalizeCourseCode(post.scope_id) : null,
      category: post.category || 'discussion'
    });
  }

  publishPostDeleted(post) {
    const rooms = [scopeRoom(post.scope, post.scope_id)];
    this.emitToRooms(rooms, 'community.post.deleted', {
      postId: String(post.id), scope: post.scope, scopeId: post.scope_id || null,
      courseCode: post.scope === 'course' ? normalizeCourseCode(post.scope_id) : null
    });
  }

  publishPostUpdated(post) {
    const rooms = [scopeRoom(post.scope, post.scope_id)];
    this.emitToRooms(rooms, 'community.post.updated', {
      postId: String(post.id), scope: post.scope, scopeId: post.scope_id || null,
      courseCode: post.scope === 'course' ? normalizeCourseCode(post.scope_id) : null
    });
  }

  publishCommentChanged({ type, postId, commentId, parentId = null, commentCount = null, scope = 'school', scopeId = null }) {
    const rooms = [communityPostRoom(postId)];
    rooms.push(scopeRoom(scope, scopeId));
    this.emitToRooms(rooms, `community.comment.${type}`, {
      postId: String(postId), commentId: commentId ? String(commentId) : null,
      parentId: parentId ? String(parentId) : null,
      commentCount: commentCount === null ? null : Number(commentCount),
      scope,
      scopeId: scopeId || null,
      courseCode: scope === 'course' ? normalizeCourseCode(scopeId) : null
    });
  }

  publishPostLikeChanged({ postId, likeCount, scope = 'school', scopeId = null }) {
    this.emitToRooms([communityPostRoom(postId), scopeRoom(scope, scopeId)], 'community.reaction.updated', {
      postId: String(postId), likeCount: Number(likeCount || 0), scope, scopeId: scopeId || null,
      courseCode: scope === 'course' ? normalizeCourseCode(scopeId) : null
    });
  }

  publishCoursePostCreated({ postId, courseCode, category = 'discussion' }) {
    const normalizedCode = normalizeCourseCode(courseCode);
    this.emitToRooms([courseRoom(normalizedCode)], 'community.post.created', {
      postId: String(postId), scope: 'course', scopeId: normalizedCode,
      courseCode: normalizedCode, category
    });
  }

  publishCoursePostDeleted({ postId, courseCode }) {
    const normalizedCode = normalizeCourseCode(courseCode);
    this.emitToRooms([courseRoom(normalizedCode)], 'community.post.deleted', {
      postId: String(postId), scope: 'course', scopeId: normalizedCode, courseCode: normalizedCode
    });
  }

  publishCoursePostLikeChanged({ postId, courseCode, likeCount }) {
    const normalizedCode = normalizeCourseCode(courseCode);
    this.emitToRooms([coursePostRoom(postId), courseRoom(normalizedCode)], 'community.reaction.updated', {
      postId: String(postId), likeCount: Number(likeCount || 0), scope: 'course',
      scopeId: normalizedCode, courseCode: normalizedCode
    });
  }

  publishCourseCommentChanged({ type, postId, commentId, parentId = null, commentCount = null, courseCode }) {
    const normalizedCode = normalizeCourseCode(courseCode);
    this.emitToRooms([coursePostRoom(postId), courseRoom(normalizedCode)], `community.comment.${type}`, {
      postId: String(postId), commentId: commentId ? String(commentId) : null,
      parentId: parentId ? String(parentId) : null,
      commentCount: commentCount === null ? null : Number(commentCount),
      scope: 'course', scopeId: normalizedCode, courseCode: normalizedCode
    });
  }

  publishNotification(recipientMssv, payload) {
    const clean = normalizeMssv(recipientMssv);
    if (!clean) return;
    for (const client of this.clients) {
      if (client.mssv === clean) {
        jsonSend(client.ws, {
          type: 'notification.created',
          eventId: crypto.randomUUID(),
          occurredAt: new Date().toISOString(),
          data: payload
        });
      }
    }
  }

  publishIdentityChanged(mssv, changes = {}) {
    const clean = normalizeMssv(mssv);
    for (const client of this.clients) {
      if (client.mssv === clean) {
        jsonSend(client.ws, {
          type: 'identity.entitlements.changed',
          eventId: crypto.randomUUID(),
          occurredAt: new Date().toISOString(),
          data: { mssv: clean }
        });
      }
    }
    if (Object.prototype.hasOwnProperty.call(changes, 'avatarUrl')) {
      this.emitToRooms(['forum'], 'identity.presentation.changed', {
        mssv: clean,
        avatarUrl: changes.avatarUrl || null,
        avatarSource: changes.avatarSource || 'initials'
      });
    }
  }

  getStatus() {
    return {
      topology: 'single-process',
      attached: Boolean(this.wss),
      connected_clients: this.clients.size,
      active_rooms: this.rooms.size
    };
  }

  close() {
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
    for (const client of [...this.clients]) {
      this.removeClient(client);
      try { client.ws.close(1001, 'Server đang dừng'); } catch {}
    }
    this.wss?.close();
    this.wss = null;
  }

  evictFromClan(mssv, clanId) {
    const clean = normalizeMssv(mssv);
    if (!clean || clanId == null) return 0;
    const targetClanId = String(clanId);
    const room = clanRoom(clanId);
    let evicted = 0;
    for (const client of [...this.clients]) {
      if (client.mssv !== clean) continue;
      const roomsToEvict = [room];
      if (client.clanPostRooms) {
        for (const [postRoom, postClanId] of client.clanPostRooms.entries()) {
          if (postClanId === targetClanId) roomsToEvict.push(postRoom);
        }
      }
      for (const targetRoom of roomsToEvict) {
        client.requestedRooms?.delete(targetRoom);
        client.clanPostRooms?.delete(targetRoom);
        if (this.detachRoom(client, targetRoom)) {
          evicted += 1;
          if (this.isClientAttached(client)) {
            jsonSend(client.ws, { type: 'room.revoked', room: targetRoom, reason: 'clan_membership_revoked' });
          }
        }
      }
    }
    return evicted;
  }

  // Đóng mọi kết nối đang mở khi bật khóa bảo trì (Task 5 gọi sau khi ghi trạng
  // thái khóa). Cùng khuôn với close(): lặp trên bản sao để removeClient (xoá khỏi
  // Set) không phá vỡ vòng lặp. Tách try/catch riêng cho removeClient và close vì:
  // (1) client trong test có thể là stub tối giản, thiếu `rooms` nên removeClient
  // sẽ ném; (2) một socket đã chết có thể ném khi close(). Dù nhánh nào lỗi, các
  // client còn lại vẫn PHẢI được đóng nên tuyệt đối không để lỗi lan ra vòng lặp.
  disconnectAllForMaintenance() {
    for (const client of [...this.clients]) {
      try {
        this.removeClient(client);
      } catch {}
      try {
        client.ws.close(1001, 'Dich vu dang bao tri');
      } catch {}
    }
  }
}

export const CommunityRealtime = new CommunityRealtimeGateway();
export const CommunityRealtimeInternals = {
  WS_PATH, communityPostRoom, coursePostRoom, clanRoom, courseRoom, scopeRoom,
  isAllowedOrigin, trustsProxyHeaders, authTimeoutMs, maxBufferedBytes
};
