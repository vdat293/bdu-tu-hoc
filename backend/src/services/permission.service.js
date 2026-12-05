import { isDatabaseConfigured, query } from '../db/database.js';

function normalizeMssv(value) {
  return String(value || '').trim().toUpperCase();
}

function httpError(message, status = 403) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/**
 * Phân quyền hệ thống (System-level Capabilities)
 */
export const SYSTEM_ROLE_CAPABILITIES = {
  owner: ['*', 'moodle:answers:manage'], // Quản trị viên tối cao: toàn quyền
  identity_admin: [
    'identity:view',
    'identity:grant',
    'identity:revoke',
    'identity:catalog_sync',
    'identity:item_create',
    'identity:item_update',
    'identity:item_delete',
    'community:post_delete_any'
  ],
  moderator: [
    'community:mod_access',
    'community:post_delete_any',
    'community:comment_delete_any',
    'community:pin_global'
  ]
};

/**
 * Phân quyền cấp CLB / Nhóm (Clan-level Capabilities)
 */
export const SYSTEM_ROLE_LEVELS = {
  owner: 3,
  identity_admin: 2,
  moderator: 1
};

export const CLAN_ROLE_RANK = {
  leader: 4,
  vice_leader: 3,
  elder: 2,
  member: 1,
  recruit: 0
};

export const ALLOWED_ITEM_CAPABILITIES = new Set([
  'clan:create',
  'clan:verified_tag',
  'ttcds:access'
]);

export const CLAN_ROLE_CAPABILITIES = {
  leader: [
    'clan:*',
    'clan:edit',
    'clan:disband',
    'clan:review_join',
    'clan:role_assign',
    'clan:role_label_update',
    'clan:kick',
    'clan:announcement_create',
    'clan:post_create',
    'clan:post_pin',
    'clan:post_delete_any',
    'clan:comment_delete_any',
    'clan:doc_upload',
    'clan:poll_create',
    'clan:poll_vote'
  ],
  vice_leader: [
    'clan:review_join',
    'clan:kick',
    'clan:announcement_create',
    'clan:post_create',
    'clan:post_pin',
    'clan:post_delete_any',
    'clan:comment_delete_any',
    'clan:doc_upload',
    'clan:poll_create',
    'clan:poll_vote'
  ],
  elder: [
    'clan:post_create',
    'clan:post_pin',
    'clan:doc_upload',
    'clan:poll_create',
    'clan:poll_vote'
  ],
  member: [
    'clan:post_create',
    'clan:doc_upload',
    'clan:poll_vote'
  ],
  recruit: [
    'clan:poll_vote'
  ]
};

/**
 * Bản đồ dự phòng: Danh hiệu đặc thù gắn với Capability
 * (Ngay cả khi metadata trong DB chưa kịp đồng bộ)
 */
export const TITLE_CAPABILITIES_MAP = {
  'title:ttcds': ['clan:create', 'clan:verified_tag', 'ttcds:access'],
  'ttcds': ['clan:create', 'clan:verified_tag', 'ttcds:access'],
  'achievement:ttcds': ['clan:create', 'clan:verified_tag', 'ttcds:access']
};

/**
 * Kiểm tra xem một tập hợp capabilities có match với targetCapability không
 * Hỗ trợ wildcard: e.g. '*' hoặc 'clan:*' match với 'clan:create'
 */
function matchCapability(grantedCaps, targetCap) {
  if (grantedCaps.has('*')) return true;
  if (grantedCaps.has(targetCap)) return true;

  const colonIdx = targetCap.indexOf(':');
  if (colonIdx > 0) {
    const resource = targetCap.slice(0, colonIdx);
    if (grantedCaps.has(`${resource}:*`)) return true;
  }
  return false;
}

export const PermissionService = {
  /**
   * Kiểm tra MSSV có phải là Owner hệ thống (từ ENV hoặc system_roles)
   */
  async isSystemOwner(mssv) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv) return false;

    if (process.env.SYSTEM_OWNER_MSSV && cleanMssv === normalizeMssv(process.env.SYSTEM_OWNER_MSSV)) {
      return true;
    }

    if (!isDatabaseConfigured()) return false;
    const res = await query(
      "SELECT 1 FROM system_roles WHERE mssv = $1 AND role = 'owner' AND is_active = TRUE LIMIT 1",
      [cleanMssv]
    );
    return (res.rowCount ?? 0) > 0;
  },

  async getSystemRoleLevels(mssvs = []) {
    const cleanList = Array.from(new Set(
      (Array.isArray(mssvs) ? mssvs : [mssvs]).map(normalizeMssv).filter(Boolean)
    ));
    const levels = new Map(cleanList.map((mssv) => [mssv, 0]));
    if (cleanList.length === 0) return levels;

    const envOwner = normalizeMssv(process.env.SYSTEM_OWNER_MSSV);
    if (envOwner && levels.has(envOwner)) levels.set(envOwner, SYSTEM_ROLE_LEVELS.owner);

    if (!isDatabaseConfigured()) return levels;

    const res = await query(
      'SELECT mssv, role FROM system_roles WHERE mssv = ANY($1::text[]) AND is_active = TRUE',
      [cleanList]
    );
    for (const row of res.rows) {
      const mssv = normalizeMssv(row.mssv);
      const level = SYSTEM_ROLE_LEVELS[row.role] || 0;
      if (level > (levels.get(mssv) || 0)) levels.set(mssv, level);
    }
    return levels;
  },

  async getSystemRoleLevel(mssv) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv) return 0;
    const levels = await this.getSystemRoleLevels([cleanMssv]);
    return levels.get(cleanMssv) || 0;
  },

  /**
   * Lấy toàn bộ capabilities toàn cục của một sinh viên (System Roles + Danh hiệu được cấp)
   */
  async getGlobalCapabilities(mssv) {
    const cleanMssv = normalizeMssv(mssv);
    const caps = new Set();
    if (!cleanMssv || !isDatabaseConfigured()) return caps;

    // 1. Kiểm tra Owner từ ENV không cần chạm DB
    if (process.env.SYSTEM_OWNER_MSSV && cleanMssv === normalizeMssv(process.env.SYSTEM_OWNER_MSSV)) {
      caps.add('*');
      return caps;
    }

    // 2. Nạp song song System Roles, entitlements và legacy achievements
    // trong 1 wave duy nhất (tránh waterfall query tuần tự + tránh query system_roles 2 lần).
    // Không đọc hay suy luận capability từ cột hiển thị students.displayed_title_ids.
    const [roleRows, grantRows, achRes] = await Promise.all([
      query(
        'SELECT role FROM system_roles WHERE mssv = $1 AND is_active = TRUE',
        [cleanMssv]
      ),
      query(`
        SELECT items.id AS item_id, items.metadata
        FROM identity_entitlement_grants grants
        JOIN identity_items items ON items.id = grants.item_id AND items.is_active = TRUE
        WHERE grants.mssv = $1
          AND grants.revoked_at IS NULL
          AND grants.starts_at <= NOW()
          AND (grants.expires_at IS NULL OR grants.expires_at > NOW());
      `, [cleanMssv]),
      query(`
        SELECT achievement_id FROM manual_achievement_grants
        WHERE mssv = $1 AND is_active = TRUE
        UNION
        SELECT achievement_id FROM student_achievement_unlocks
        WHERE mssv = $1;
      `, [cleanMssv])
    ]);

    for (const row of roleRows.rows) {
      if (row.role === 'owner') {
        caps.add('*');
        return caps;
      }
      const roleCaps = SYSTEM_ROLE_CAPABILITIES[row.role] || [];
      roleCaps.forEach((c) => caps.add(c));
    }

    for (const row of grantRows.rows) {
      // Chỉ nhận capability nằm trong allowlist để tránh leo thang quyền qua metadata.capabilities
      const itemCaps = Array.isArray(row.metadata?.capabilities) ? row.metadata.capabilities : [];
      itemCaps
        .filter((c) => typeof c === 'string' && ALLOWED_ITEM_CAPABILITIES.has(c))
        .forEach((c) => caps.add(c));

      // Từ default mapping
      const mappedCaps = TITLE_CAPABILITIES_MAP[row.item_id] || [];
      mappedCaps.forEach((c) => caps.add(c));
    }

    for (const row of achRes.rows) {
      const mappedCaps = TITLE_CAPABILITIES_MAP[row.achievement_id] || [];
      mappedCaps.forEach((c) => caps.add(c));
    }

    // Không suy luận capability từ cột hiển thị students.displayed_title_ids;
    // quyền hạn chỉ bắt nguồn từ system_roles và grant/achievement còn hiệu lực.

    return caps;
  },

  /**
   * Kiểm tra xem sinh viên có capability toàn hệ thống không (ví dụ: 'clan:create')
   */
  async can(mssv, capability) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv) return false;

    const caps = await this.getGlobalCapabilities(cleanMssv);
    return matchCapability(caps, capability);
  },

  /**
   * Kiểm tra nhiều capability toàn hệ thống cùng lúc nhưng chỉ nạp capabilities
   * một lần (tránh nhân truy vấn khi giao diện cần nhiều cờ quyền).
   * Trả về object dạng { [capability]: boolean }.
   */
  async canAll(mssv, capabilities = []) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv || !Array.isArray(capabilities) || capabilities.length === 0) return {};

    const caps = await this.getGlobalCapabilities(cleanMssv);
    return Object.fromEntries(capabilities.map((capability) => [capability, matchCapability(caps, capability)]));
  },

  /**
   * Kiểm tra nhiều capability trong ngữ cảnh một CLB cùng lúc trong 1 wave song song
   * (1 lần nạp global capabilities + 1 JOIN clans/student_clans).
   */
  async canAllInClan(mssv, clanId, capabilities = []) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv || !Array.isArray(capabilities) || capabilities.length === 0) return {};
    if (!clanId || !isDatabaseConfigured()) {
      return Object.fromEntries(capabilities.map((capability) => [capability, false]));
    }

    const [globalCaps, clanRes] = await Promise.all([
      this.getGlobalCapabilities(cleanMssv),
      query(`
        SELECT c.leader_mssv, sc.role
        FROM clans c
        LEFT JOIN student_clans sc ON sc.clan_id = c.id AND sc.mssv = $2
        WHERE c.id = $1;
      `, [clanId, cleanMssv])
    ]);

    let clanRoleCaps = null;
    const memberRole = clanRes.rows[0]?.role;
    if (clanRes.rows.length > 0 && memberRole) {
      const isLeader = normalizeMssv(clanRes.rows[0].leader_mssv) === cleanMssv && memberRole === 'leader';
      const effectiveRole = isLeader ? 'leader' : memberRole;
      if (effectiveRole && CLAN_ROLE_CAPABILITIES[effectiveRole]) {
        clanRoleCaps = new Set(CLAN_ROLE_CAPABILITIES[effectiveRole]);
      }
    }

    return Object.fromEntries(capabilities.map((capability) => [
      capability,
      matchCapability(globalCaps, capability) || (clanRoleCaps ? matchCapability(clanRoleCaps, capability) : false)
    ]));
  },

  /**
   * Kiểm tra capability trong ngữ cảnh một CLB cụ thể (ví dụ: 'clan:review_join', 'clan:disband')
   */
  async canInClan(mssv, clanId, capability) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv || !clanId || !isDatabaseConfigured()) return false;

    const results = await this.canAllInClan(cleanMssv, clanId, [capability]);
    return Boolean(results[capability]);
  },

  /**
   * Đòi hỏi sinh viên phải có capability toàn cục; nếu không, ném lỗi HTTP 403
   */
  async require(mssv, capability, message = null) {
    const allowed = await this.can(mssv, capability);
    if (!allowed) {
      throw httpError(message || `Bạn không có quyền thực hiện hành động này (${capability}).`, 403);
    }
    return true;
  },

  /**
   * Đòi hỏi sinh viên phải có capability trong CLB; nếu không, ném lỗi HTTP 403
   */
  async requireInClan(mssv, clanId, capability, message = null) {
    const allowed = await this.canInClan(mssv, clanId, capability);
    if (!allowed) {
      throw httpError(message || `Bạn không có quyền thực hiện hành động này trong CLB (${capability}).`, 403);
    }
    return true;
  },

  /**
   * Lấy danh sách toàn bộ capabilities hiệu lực dưới dạng mảng (phục vụ frontend hoặc debug)
   */
  async getEffectiveCapabilities(mssv, clanId = null) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv) return [];

    if (!clanId || !isDatabaseConfigured()) {
      const caps = await this.getGlobalCapabilities(cleanMssv);
      return Array.from(caps);
    }

    const [caps, clanRes] = await Promise.all([
      this.getGlobalCapabilities(cleanMssv),
      query(`
        SELECT c.leader_mssv, sc.role
        FROM clans c
        LEFT JOIN student_clans sc ON sc.clan_id = c.id AND sc.mssv = $2
        WHERE c.id = $1;
      `, [clanId, cleanMssv])
    ]);

    const memberRole = clanRes.rows[0]?.role;
    if (clanRes.rows.length > 0 && memberRole) {
      const isLeader = normalizeMssv(clanRes.rows[0].leader_mssv) === cleanMssv && memberRole === 'leader';
      const role = isLeader ? 'leader' : memberRole;
      if (role && CLAN_ROLE_CAPABILITIES[role]) {
        CLAN_ROLE_CAPABILITIES[role].forEach((c) => caps.add(c));
      }
    }

    return Array.from(caps);
  }
};
