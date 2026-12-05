import { isDatabaseConfigured, query, transaction } from '../db/database.js';
import { CLAN_ROLE_RANK, PermissionService } from './permission.service.js';
import { CLAN_ROLE_KEYS, DEFAULT_ROLE_LABELS } from './clan-role.service.js';
import { getQuizForSubmission, scoreQuizSubmission } from './clan-quiz.service.js';
import { CommunityRealtime } from './community-realtime.service.js';

function httpError(message, status = 400) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function normalizeMssv(mssv) {
  return String(mssv || '').trim().toUpperCase();
}

export const StudentService = {
  /**
   * Ghi nhận đăng nhập của sinh viên:
   * Kích hoạt is_active = true, ghi nhận first_login_at và last_login_at
   */
  async recordLogin(mssv, fullName = '') {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv || !isDatabaseConfigured()) return null;

    const sql = `
      INSERT INTO students (mssv, full_name, is_active, first_login_at, last_login_at, updated_at)
      VALUES ($1, $2, TRUE, NOW(), NOW(), NOW())
      ON CONFLICT (mssv) DO UPDATE SET
        full_name = COALESCE(NULLIF($2, ''), students.full_name),
        is_active = TRUE,
        first_login_at = COALESCE(students.first_login_at, NOW()),
        last_login_at = NOW(),
        updated_at = NOW()
      RETURNING *;
    `;
    const result = await query(sql, [cleanMssv, fullName?.trim() || null]);
    return result.rows[0] || null;
  },

  /**
   * Lấy thông tin sinh viên kèm danh sách các nhóm/CLB (Clan) đã tham gia
   */
  async getStudent(mssv) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv || !isDatabaseConfigured()) return null;

    const sql = `
      SELECT 
        s.mssv,
        s.full_name,
        s.is_active,
        s.first_login_at,
        s.last_login_at,
        s.created_at,
        s.updated_at,
        COALESCE(
          json_agg(
            json_build_object(
              'clan_id', c.id,
              'code', c.code,
              'name', c.name,
              'tag', c.tag,
              'description', c.description,
              'avatar_url', c.avatar_url,
              'level', c.level,
              'role', sc.role,
              'contribution_points', sc.contribution_points,
              'joined_at', sc.joined_at
            ) ORDER BY sc.joined_at ASC
          ) FILTER (WHERE c.id IS NOT NULL),
          '[]'::json
        ) AS clans
      FROM students s
      LEFT JOIN student_clans sc ON s.mssv = sc.mssv
      LEFT JOIN clans c ON sc.clan_id = c.id
      WHERE s.mssv = $1
      GROUP BY s.mssv;
    `;
    const result = await query(sql, [cleanMssv]);
    return result.rows[0] || null;
  },

  /**
   * Gợi ý tag user (@MSSV) trong confession: chỉ user đã active.
   * Khớp tiền tố MSSV hoặc chuỗi con trong họ tên, ưu tiên đăng nhập gần nhất.
   */
  async searchActiveStudents(q, limit = 8) {
    const cleanQuery = String(q || '').trim();
    if (cleanQuery.length < 2) {
      const error = new Error('Từ khoá tìm kiếm phải có ít nhất 2 ký tự.');
      error.status = 400;
      throw error;
    }
    if (!isDatabaseConfigured()) return [];
    const safeLimit = Math.trunc(Math.max(1, Math.min(20, Number(limit) || 8)));
    const escaped = cleanQuery.replace(/[\\%_]/g, (char) => `\\${char}`);
    const sql = `
      SELECT mssv, full_name
      FROM students
      WHERE is_active = TRUE
        AND (mssv ILIKE $1 ESCAPE '\\' OR full_name ILIKE $2 ESCAPE '\\')
      ORDER BY last_login_at DESC NULLS LAST, full_name ASC
      LIMIT $3;
    `;
    const result = await query(sql, [`${escaped}%`, `%${escaped}%`, safeLimit]);
    return result.rows;
  },

  /**
   * Kiểm tra sinh viên có quyền tạo CLB hay không (sở hữu danh hiệu #TTCDS hoặc là Owner)
   */
  async canCreateClan(mssv) {
    return PermissionService.can(mssv, 'clan:create');
  },

  /**
   * Tạo một Clan/CLB mới và gán người tạo làm Leader
   */
  async createClan({ code, name, tag = null, description = null, avatarUrl = null, leaderMssv = null, enforcePermission = false }) {
    if (!isDatabaseConfigured()) throw new Error('Database chưa được cấu hình.');
    const cleanCode = String(code || '').trim().toUpperCase();
    const cleanName = String(name || '').trim();
    const cleanLeaderMssv = leaderMssv ? normalizeMssv(leaderMssv) : null;

    if (!cleanCode || !cleanName) {
      throw new Error('Mã clan và tên clan là bắt buộc.');
    }

    if (enforcePermission) {
      if (!cleanLeaderMssv) {
        throw new Error('Yêu cầu thông tin MSSV người tạo CLB.');
      }
      await PermissionService.require(
        cleanLeaderMssv,
        'clan:create',
        'Chỉ những thành viên có danh hiệu #TTCDS mới được phép tạo CLB / Nhóm.'
      );
    }

    return transaction(async (client) => {
      // Đảm bảo leader tồn tại trong bảng students nếu có
      if (cleanLeaderMssv) {
        await client.query(`
          INSERT INTO students (mssv, full_name, is_active)
          VALUES ($1, '', FALSE)
          ON CONFLICT (mssv) DO NOTHING;
        `, [cleanLeaderMssv]);
      }

      const insertClanSql = `
        INSERT INTO clans (code, name, tag, description, avatar_url, leader_mssv)
        VALUES ($1, $2, $3, $4, $5, $6)
        RETURNING *;
      `;
      const clanResult = await client.query(insertClanSql, [
        cleanCode,
        cleanName,
        tag?.trim() || null,
        description?.trim() || null,
        avatarUrl?.trim() || null,
        cleanLeaderMssv
      ]);
      const clan = clanResult.rows[0];

      if (cleanLeaderMssv) {
        await client.query(`
          INSERT INTO student_clans (mssv, clan_id, role)
          VALUES ($1, $2, 'leader')
          ON CONFLICT (mssv, clan_id) DO UPDATE SET role = 'leader';
        `, [cleanLeaderMssv, clan.id]);
      }

      // Seed 5 role labels mặc định per-CLB (tách role_key khỏi display_name custom).
      const labelValues = [];
      const labelPlaceholders = CLAN_ROLE_KEYS.map((roleKey, idx) => {
        const base = idx * 4;
        labelValues.push(clan.id, roleKey, DEFAULT_ROLE_LABELS[roleKey].display_name, DEFAULT_ROLE_LABELS[roleKey].color);
        return `($${base + 1}, $${base + 2}, $${base + 3}, $${base + 4})`;
      });
      await client.query(
        `INSERT INTO clan_role_labels (clan_id, role_key, display_name, color)
         VALUES ${labelPlaceholders.join(', ')}
         ON CONFLICT DO NOTHING;`,
        labelValues
      );

      return clan;
    });
  },

  /**
   * Tham gia Clan/CLB trực tiếp (hàm nội bộ hoặc dùng khi leader duyệt)
   */
  async joinClan(mssv, clanId, role = 'member') {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv || !clanId || !isDatabaseConfigured()) return null;

    // Đảm bảo sinh viên tồn tại trong bảng students
    await query(`
      INSERT INTO students (mssv, full_name, is_active)
      VALUES ($1, '', FALSE)
      ON CONFLICT (mssv) DO NOTHING;
    `, [cleanMssv]);

    const sql = `
      INSERT INTO student_clans (mssv, clan_id, role, joined_at)
      VALUES ($1, $2, $3, NOW())
      ON CONFLICT (mssv, clan_id) DO UPDATE SET role = EXCLUDED.role
      RETURNING *;
    `;
    const result = await query(sql, [cleanMssv, clanId, role]);
    return result.rows[0];
  },

  /**
   * Gửi yêu cầu xin tham gia Clan/CLB (trạng thái pending chờ Trưởng CLB duyệt)
   */
  async requestJoinClan(mssv, clanId, message = null, answers = undefined) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv || !clanId || !isDatabaseConfigured()) {
      throw new Error('Dữ liệu yêu cầu không hợp lệ.');
    }
    const cleanMessage = message ? String(message).trim().slice(0, 500) : null;
    try {
      return await transaction(async (client) => {
        // Khóa CLB trong cùng transaction với request để duplicate click/race
        // không tạo được hai yêu cầu hoặc hai lần nộp quiz.
        const clanRes = await client.query('SELECT id, name FROM clans WHERE id = $1 FOR UPDATE', [clanId]);
        if (clanRes.rows.length === 0) throw Object.assign(new Error('Không tìm thấy CLB.'), { status: 404 });
        await client.query(`
          INSERT INTO students (mssv, full_name, is_active)
          VALUES ($1, '', FALSE) ON CONFLICT (mssv) DO NOTHING;
        `, [cleanMssv]);
        const memberRes = await client.query('SELECT role FROM student_clans WHERE clan_id = $1 AND mssv = $2', [clanId, cleanMssv]);
        if (memberRes.rows.length > 0) throw Object.assign(new Error('Bạn đã là thành viên của CLB này rồi.'), { status: 400 });

        const quiz = await getQuizForSubmission(client, clanId);
        let quizResult = null;
        if (quiz) {
          if (!Array.isArray(answers)) {
            throw Object.assign(new Error('CLB này yêu cầu hoàn thành quiz trước khi gửi yêu cầu gia nhập.'), { status: 400, code: 'CLAN_QUIZ_REQUIRED' });
          }
          quizResult = scoreQuizSubmission(quiz, answers);
        }

        const requestResult = await client.query(`
          INSERT INTO clan_join_requests (clan_id, mssv, status, message, created_at, updated_at)
          VALUES ($1, $2, 'pending', $3, NOW(), NOW()) RETURNING *;
        `, [clanId, cleanMssv, cleanMessage]);
        const joinRequest = requestResult.rows[0];
        if (!quiz) return { request: joinRequest, status: 'pending', quiz_result: null };

        const submission = await client.query(`
          INSERT INTO clan_quiz_submissions (quiz_id, clan_id, mssv, join_request_id, score, total, passed)
          VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id;
        `, [quiz.quiz_id, clanId, cleanMssv, joinRequest.id, quizResult.score, quizResult.total, quizResult.passed]);
        if (quizResult.results.length > 0) {
          await client.query(`
            INSERT INTO clan_quiz_submission_answers (submission_id, question_id, selected_index, is_correct)
            SELECT $1::bigint, t.question_id, t.selected_index, t.is_correct
            FROM unnest($2::bigint[], $3::int[], $4::boolean[]) AS t(question_id, selected_index, is_correct)
          `, [
            submission.rows[0].id,
            quizResult.results.map((answer) => answer.question_id),
            quizResult.results.map((answer) => answer.selected_index),
            quizResult.results.map((answer) => Boolean(answer.correct))
          ]);
        }
        if (quizResult.passed) {
          await client.query(
            `UPDATE clan_join_requests
             SET status = 'approved', reviewed_at = NOW(), updated_at = NOW()
             WHERE id = $1`,
            [joinRequest.id]
          );
          await client.query(
            `INSERT INTO student_clans (mssv, clan_id, role, joined_at)
             VALUES ($1, $2, 'member', NOW())
             ON CONFLICT (mssv, clan_id) DO NOTHING`,
            [cleanMssv, clanId]
          );
        }
        return {
          request: { ...joinRequest, status: quizResult.passed ? 'approved' : 'pending' },
          status: quizResult.passed ? 'approved' : 'pending',
          quiz_result: quizResult
        };
      });
    } catch (err) {
      if (err.code === '23505' && err.constraint === 'clan_join_requests_pending_unique_idx') {
        const duplicate = new Error('Bạn đã gửi yêu cầu tham gia CLB này và đang chờ Trưởng CLB phê duyệt.');
        duplicate.status = 400;
        throw duplicate;
      }
      throw err;
    }
  },

  /**
   * Hủy yêu cầu xin tham gia CLB của chính mình
   */
  async cancelJoinRequest(mssv, clanId) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv || !clanId || !isDatabaseConfigured()) return false;

    const sql = `
      UPDATE clan_join_requests
      SET status = 'cancelled', updated_at = NOW()
      WHERE clan_id = $1 AND mssv = $2 AND status = 'pending'
      RETURNING id;
    `;
    const res = await query(sql, [clanId, cleanMssv]);
    return (res.rowCount ?? 0) > 0;
  },

  /**
   * Lấy danh sách yêu cầu gia nhập đang chờ duyệt (Dành cho Trưởng CLB)
   */
  async getPendingJoinRequests(clanId, requesterMssv) {
    const cleanRequester = normalizeMssv(requesterMssv);
    if (!clanId || !cleanRequester || !isDatabaseConfigured()) return [];

    const clanRes = await query('SELECT leader_mssv FROM clans WHERE id = $1', [clanId]);
    if (clanRes.rows.length === 0) {
      const err = new Error('Không tìm thấy CLB.');
      err.status = 404;
      throw err;
    }

    await PermissionService.requireInClan(
      cleanRequester,
      clanId,
      'clan:review_join',
      'Bạn không có quyền xem danh sách yêu cầu gia nhập.'
    );

    const sql = `
      SELECT 
        cjr.id,
        cjr.clan_id,
        cjr.mssv,
        cjr.status,
        cjr.message,
        cjr.created_at,
        cqs.score AS quiz_score,
        cqs.total AS quiz_total,
        cqs.passed AS quiz_passed,
        s.full_name,
        COALESCE(sao.url_img, s.avatar_url) AS avatar_url
      FROM clan_join_requests cjr
      JOIN students s ON cjr.mssv = s.mssv
      LEFT JOIN student_avatar_overrides sao 
        ON sao.mssv = s.mssv AND sao.deleted_at IS NULL AND NULLIF(sao.url_img, '') IS NOT NULL
      LEFT JOIN clan_quiz_submissions cqs ON cqs.join_request_id = cjr.id
      WHERE cjr.clan_id = $1 AND cjr.status = 'pending'
      ORDER BY cjr.created_at ASC;
    `;
    const result = await query(sql, [clanId]);
    return result.rows;
  },

  /**
   * Phê duyệt hoặc Từ chối yêu cầu xin gia nhập (Chỉ Trưởng CLB)
   */
  async reviewJoinRequest(clanId, reviewerMssv, requestId, action) {
    const cleanReviewer = normalizeMssv(reviewerMssv);
    const cleanAction = String(action || '').trim().toLowerCase();
    if (!clanId || !cleanReviewer || !requestId || !['approve', 'reject'].includes(cleanAction) || !isDatabaseConfigured()) {
      throw new Error('Dữ liệu yêu cầu phê duyệt không hợp lệ.');
    }

    const clanRes = await query('SELECT leader_mssv FROM clans WHERE id = $1', [clanId]);
    if (clanRes.rows.length === 0) {
      const err = new Error('Không tìm thấy CLB.');
      err.status = 404;
      throw err;
    }

    await PermissionService.requireInClan(
      cleanReviewer,
      clanId,
      'clan:review_join',
      'Bạn không có quyền phê duyệt hoặc từ chối yêu cầu gia nhập.'
    );

    const reqRes = await query(
      'SELECT id, clan_id, mssv, status FROM clan_join_requests WHERE id = $1 AND clan_id = $2',
      [requestId, clanId]
    );
    if (reqRes.rows.length === 0) {
      const err = new Error('Không tìm thấy yêu cầu gia nhập.');
      err.status = 404;
      throw err;
    }
    const joinReq = reqRes.rows[0];
    if (joinReq.status !== 'pending') {
      const err = new Error(`Yêu cầu này đã được xử lý trước đó (trạng thái: ${joinReq.status}).`);
      err.status = 400;
      throw err;
    }

    return transaction(async (client) => {
      const newStatus = cleanAction === 'approve' ? 'approved' : 'rejected';
      await client.query(`
        UPDATE clan_join_requests
        SET status = $1, reviewed_by_mssv = $2, reviewed_at = NOW(), updated_at = NOW()
        WHERE id = $3;
      `, [newStatus, cleanReviewer, requestId]);

      if (cleanAction === 'approve') {
        await client.query(`
          INSERT INTO student_clans (mssv, clan_id, role, joined_at)
          VALUES ($1, $2, 'member', NOW())
          ON CONFLICT (mssv, clan_id) DO UPDATE SET role = EXCLUDED.role;
        `, [joinReq.mssv, clanId]);
      }

      return {
        success: true,
        requestId,
        status: newStatus,
        mssv: joinReq.mssv,
        message: cleanAction === 'approve' ? 'Đã duyệt thành viên vào CLB thành công.' : 'Đã từ chối yêu cầu gia nhập.'
      };
    });
  },

  /**
   * Rời khỏi Clan/CLB
   */
  async leaveClan(mssv, clanId) {
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanMssv || !clanId || !isDatabaseConfigured()) return false;

    const left = await transaction(async (client) => {
      const result = await client.query(
        'DELETE FROM student_clans WHERE mssv = $1 AND clan_id = $2;',
        [cleanMssv, clanId]
      );
      if ((result.rowCount ?? 0) > 0) {
        await client.query(
          'UPDATE clans SET leader_mssv = NULL, updated_at = NOW() WHERE id = $1 AND leader_mssv = $2;',
          [clanId, cleanMssv]
        );
        return true;
      }
      return false;
    });

    if (left) {
      CommunityRealtime?.evictFromClan?.(cleanMssv, clanId);
    }
    return left;
  },

  /**
   * Lấy danh sách thành viên của một Clan/CLB
   */
  async getClanMembers(clanId) {
    if (!clanId || !isDatabaseConfigured()) return [];

    const sql = `
      SELECT 
        sc.clan_id,
        sc.mssv,
        s.full_name,
        s.is_active,
        s.last_login_at,
        sc.role,
        crl.display_name AS role_label,
        crl.color AS role_color,
        sc.contribution_points,
        sc.joined_at
      FROM student_clans sc
      JOIN students s ON sc.mssv = s.mssv
      LEFT JOIN clan_role_labels crl ON crl.clan_id = sc.clan_id AND crl.role_key = sc.role
      WHERE sc.clan_id = $1
      ORDER BY 
        CASE sc.role
          WHEN 'leader' THEN 1
          WHEN 'vice_leader' THEN 2
          WHEN 'elder' THEN 3
          WHEN 'member' THEN 4
          ELSE 5
        END,
        sc.contribution_points DESC,
        sc.joined_at ASC;
    `;
    const result = await query(sql, [clanId]);
    return result.rows;
  },

  async isClanMember(clanId, mssv) {
    const cleanMssv = normalizeMssv(mssv);
    if (!clanId || !cleanMssv || !isDatabaseConfigured()) return false;
    const result = await query(
      'SELECT 1 FROM student_clans WHERE clan_id = $1 AND mssv = $2 LIMIT 1',
      [clanId, cleanMssv]
    );
    return (result.rowCount ?? 0) > 0;
  },

  /**
   * Lấy danh sách tất cả các CLB / Nhóm kèm số lượng thành viên, vai trò của người xem,
   * trạng thái yêu cầu chờ duyệt và số yêu cầu pending (dành cho Leader)
   */
  async listClans(viewerMssv = null) {
    if (!isDatabaseConfigured()) return [];

    const cleanViewerMssv = viewerMssv ? normalizeMssv(viewerMssv) : null;

    const sql = `
      WITH clan_members_agg AS (
        SELECT 
          clan_id,
          COUNT(mssv)::int AS member_count,
          MAX(CASE WHEN mssv = $1::text THEN role ELSE NULL END) AS my_role,
          COALESCE(BOOL_OR(mssv = $1::text), false) AS is_joined
        FROM student_clans
        GROUP BY clan_id
      ), clan_requests_agg AS (
        SELECT 
          clan_id,
          COALESCE(BOOL_OR(mssv = $1::text), false) AS has_pending_request,
          COUNT(*)::int AS pending_request_count
        FROM clan_join_requests
        WHERE status = 'pending'
        GROUP BY clan_id
      )
      SELECT 
        c.id,
        c.code,
        c.name,
        c.tag,
        c.description,
        c.avatar_url,
        c.leader_mssv,
        c.level,
        c.xp,
        c.created_at,
        COALESCE(cma.member_count, 0) AS member_count,
        cma.my_role,
        COALESCE(cma.is_joined, false) AS is_joined,
        COALESCE(cra.has_pending_request, false) AS has_pending_request,
        COALESCE(cra.pending_request_count, 0) AS pending_request_count
      FROM clans c
      LEFT JOIN clan_members_agg cma ON c.id = cma.clan_id
      LEFT JOIN clan_requests_agg cra ON c.id = cra.clan_id
      ORDER BY member_count DESC, c.level DESC, c.name ASC;
    `;
    const result = await query(sql, [cleanViewerMssv]);
    const clans = result.rows;
    for (const clan of clans) {
      if (!clan.is_joined) {
        delete clan.leader_mssv;
        delete clan.pending_request_count;
      }
    }
    // Nạp role_labels 1 lần cho tất cả CLB, attach dạng { role_key: { display_name, color } }.
    try {
      const clanIds = clans.map((c) => c.id).filter((v) => v !== null && v !== undefined);
      const labelsByClan = new Map();
      if (clanIds.length > 0) {
        const labelRes = await query(
          'SELECT clan_id, role_key, display_name, color FROM clan_role_labels WHERE clan_id = ANY($1)',
          [clanIds]
        );
        for (const row of labelRes.rows || []) {
          const key = String(row.clan_id);
          if (!labelsByClan.has(key)) labelsByClan.set(key, {});
          labelsByClan.get(key)[row.role_key] = {
            display_name: row.display_name,
            color: row.color
          };
        }
      }
      for (const clan of clans) {
        const existing = labelsByClan.get(String(clan.id)) || {};
        const roleLabels = {};
        for (const roleKey of CLAN_ROLE_KEYS) {
          roleLabels[roleKey] = existing[roleKey] || {
            display_name: DEFAULT_ROLE_LABELS[roleKey].display_name,
            color: DEFAULT_ROLE_LABELS[roleKey].color
          };
        }
        clan.role_labels = roleLabels;
      }
    } catch {
      // Bảng clan_role_labels chưa migrate: fallback defaults để feed cũ vẫn chạy.
      for (const clan of clans) {
        const roleLabels = {};
        for (const roleKey of CLAN_ROLE_KEYS) {
          roleLabels[roleKey] = {
            display_name: DEFAULT_ROLE_LABELS[roleKey].display_name,
            color: DEFAULT_ROLE_LABELS[roleKey].color
          };
        }
        clan.role_labels = roleLabels;
      }
    }
    return clans;
  },

  /**
   * Cập nhật vai trò thành viên trong Clan (chỉ Bang Chủ)
   */
  async updateMemberRole(clanId, requesterMssv, targetMssv, newRole) {
    const cleanRequester = normalizeMssv(requesterMssv);
    const cleanTarget = normalizeMssv(targetMssv);
    if (!cleanRequester || !cleanTarget || !clanId || !isDatabaseConfigured()) {
      throw new Error('Dữ liệu yêu cầu không hợp lệ.');
    }

    const clanRes = await query('SELECT leader_mssv FROM clans WHERE id = $1', [clanId]);
    if (clanRes.rows.length === 0) throw new Error('Không tìm thấy CLB.');
    await PermissionService.requireInClan(
      cleanRequester,
      clanId,
      'clan:role_assign',
      'Bạn không có quyền phân quyền thành viên.'
    );

    const validRoles = ['leader', 'vice_leader', 'elder', 'member'];
    if (!validRoles.includes(newRole)) throw new Error('Vai trò không hợp lệ.');

    if (newRole === 'leader') {
      // Người phải bị hạ xuống 'member' là leader ĐANG giữ quyền (đọc trước khi
      // cập nhật) — không phải người yêu cầu. Requester có thể là admin hệ thống
      // hoặc chính leader hiện tại, nên không được dùng requesterMssv ở đây.
      const currentLeaderMssv = clanRes.rows[0].leader_mssv;
      return transaction(async (client) => {
        if (currentLeaderMssv) {
          await client.query(
            'UPDATE student_clans SET role = $1 WHERE clan_id = $2 AND mssv = $3',
            ['member', clanId, currentLeaderMssv]
          );
        }
        await client.query(
          'UPDATE student_clans SET role = $1 WHERE clan_id = $2 AND mssv = $3',
          ['leader', clanId, cleanTarget]
        );
        await client.query('UPDATE clans SET leader_mssv = $1, updated_at = NOW() WHERE id = $2', [cleanTarget, clanId]);
        return { success: true, message: 'Đã chuyển giao quyền quản trị CLB thành công.' };
      });
    }

    return transaction(async (client) => {
      const res = await client.query(
        'UPDATE student_clans SET role = $1 WHERE clan_id = $2 AND mssv = $3 RETURNING *',
        [newRole, clanId, cleanTarget]
      );
      if (res.rowCount === 0) throw new Error('Thành viên không thuộc CLB này.');
      if (normalizeMssv(clanRes.rows[0].leader_mssv) === cleanTarget) {
        await client.query(
          'UPDATE clans SET leader_mssv = NULL, updated_at = NOW() WHERE id = $1 AND leader_mssv = $2',
          [clanId, cleanTarget]
        );
      }
      return { success: true, role: newRole };
    });
  },

  /**
   * Khai trừ thành viên ra khỏi Clan (Bang Chủ hoặc Phó Bang)
   */
  async kickMember(clanId, requesterMssv, targetMssv) {
    const cleanRequester = normalizeMssv(requesterMssv);
    const cleanTarget = normalizeMssv(targetMssv);
    if (!cleanRequester || !cleanTarget || !clanId || !isDatabaseConfigured()) {
      throw new Error('Dữ liệu yêu cầu không hợp lệ.');
    }

    const clanRes = await query('SELECT leader_mssv FROM clans WHERE id = $1', [clanId]);
    if (clanRes.rows.length === 0) throw new Error('Không tìm thấy CLB.');

    await PermissionService.requireInClan(
      cleanRequester,
      clanId,
      'clan:kick',
      'Bạn không có quyền quản lý thành viên trong CLB này.'
    );

    const leaderMssv = normalizeMssv(clanRes.rows[0].leader_mssv);
    if (cleanTarget === leaderMssv) {
      throw httpError('Không thể khai trừ quản trị CLB.', 403);
    }

    const hasGlobalKick = await PermissionService.can(cleanRequester, 'clan:kick');
    if (!hasGlobalKick) {
      if (cleanRequester === cleanTarget) {
        throw httpError('Không thể tự khai trừ chính mình.', 400);
      }
      const rolesRes = await query(
        'SELECT mssv, role FROM student_clans WHERE clan_id = $1 AND mssv = ANY($2::text[])',
        [clanId, [cleanRequester, cleanTarget]]
      );
      const roleMap = new Map(rolesRes.rows.map((r) => [normalizeMssv(r.mssv), r.role]));
      const requesterRole = roleMap.get(cleanRequester);
      const targetRole = roleMap.get(cleanTarget);
      if (!targetRole) throw new Error('Thành viên không thuộc CLB này.');
      const requesterRank = CLAN_ROLE_RANK[requesterRole] ?? -1;
      const targetRank = CLAN_ROLE_RANK[targetRole] ?? -1;
      if (targetRank >= requesterRank) {
        throw httpError('Không thể khai trừ thành viên có vai trò ngang hàng hoặc cao hơn.', 403);
      }
    }

    const delRes = await query('DELETE FROM student_clans WHERE clan_id = $1 AND mssv = $2', [clanId, cleanTarget]);
    if (delRes.rowCount === 0) throw new Error('Thành viên không thuộc CLB này.');
    CommunityRealtime?.evictFromClan?.(cleanTarget, clanId);
    return { success: true, message: 'Đã mời thành viên ra khỏi nhóm.' };
  },

  /**
   * Cập nhật thông tin CLB (Tên, Tag, Mô tả)
   */
  async updateClanInfo(clanId, requesterMssv, { name, tag, description }) {
    const cleanRequester = normalizeMssv(requesterMssv);
    if (!cleanRequester || !clanId || !isDatabaseConfigured()) {
      throw new Error('Dữ liệu yêu cầu không hợp lệ.');
    }

    const clanRes = await query('SELECT leader_mssv FROM clans WHERE id = $1', [clanId]);
    if (clanRes.rows.length === 0) throw new Error('Không tìm thấy CLB.');
    await PermissionService.requireInClan(
      cleanRequester,
      clanId,
      'clan:edit',
      'Bạn không có quyền thay đổi thông tin CLB.'
    );

    const updates = [];
    const values = [];
    let idx = 1;

    if (name && name.trim()) {
      updates.push(`name = $${idx++}`);
      values.push(name.trim());
    }
    if (tag && tag.trim()) {
      updates.push(`tag = $${idx++}`);
      values.push(tag.trim().toUpperCase());
    }
    if (description !== undefined) {
      updates.push(`description = $${idx++}`);
      values.push(description.trim());
    }

    if (updates.length === 0) return clanRes.rows[0];

    updates.push(`updated_at = NOW()`);
    values.push(clanId);

    const sql = `UPDATE clans SET ${updates.join(', ')} WHERE id = $${idx} RETURNING *;`;
    const res = await query(sql, values);
    return res.rows[0];
  },

  /**
   * Giải tán CLB (Chỉ Bang Chủ)
   */
  async disbandClan(clanId, requesterMssv) {
    const cleanRequester = normalizeMssv(requesterMssv);
    if (!cleanRequester || !clanId || !isDatabaseConfigured()) {
      throw new Error('Dữ liệu yêu cầu không hợp lệ.');
    }

    const clanRes = await query('SELECT leader_mssv FROM clans WHERE id = $1', [clanId]);
    if (clanRes.rows.length === 0) throw new Error('Không tìm thấy CLB.');
    await PermissionService.requireInClan(
      cleanRequester,
      clanId,
      'clan:disband',
      'Bạn không có quyền giải tán CLB.'
    );

    await query('DELETE FROM clans WHERE id = $1', [clanId]);
    return { success: true, message: 'Đã giải tán CLB thành công.' };
  }
};
