import { isDatabaseConfigured, query, transaction } from '../db/database.js';
import { IdentityPresentationService } from './identity-presentation.service.js';
import { PermissionService, SYSTEM_ROLE_LEVELS } from './permission.service.js';
import { MediaUploadService } from './media-upload.service.js';
import { MediaStorageService } from './media-storage.service.js';
import { MediaCleanupService } from './media-cleanup.service.js';
import { compactSignatureForAttachment } from '../utils/signature-validator.js';

function normalizeMssv(mssv) {
  return String(mssv || '').trim().toUpperCase();
}

const POST_SCOPES = new Set(['school', 'institute', 'faculty', 'clan']);
const POST_CATEGORIES = new Set(['discussion', 'announcement', 'material', 'question', 'confession', 'poll']);
const POST_SOURCES = new Set(['portal', 'facebook']);
const MAX_ATTACHMENTS = 5;
const MAX_TITLE_LENGTH = 180;
const MAX_CONTENT_LENGTH = 10000;
const MAX_COMMENT_LENGTH = 2000;

export function detectSupportedResourceSource(urlStr) {
  let hostname = '';
  try {
    const parsedUrl = new URL(String(urlStr || '').trim());
    if (!['http:', 'https:'].includes(parsedUrl.protocol)) return null;
    hostname = parsedUrl.hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return null;
  }

  if (hostname === 'youtu.be' || hostname === 'youtube.com' || hostname.endsWith('.youtube.com')) {
    return 'youtube';
  }
  if (hostname === 'drive.google.com') return 'drive';
  if (hostname === 'github.com' || hostname.endsWith('.github.com') || hostname === 'raw.githubusercontent.com') {
    return 'github';
  }
  return null;
}

function httpError(message, status = 400) {
  const error = new Error(message);
  error.status = status;
  return error;
}

function normalizePostId(postId) {
  const value = String(postId ?? '').trim();
  if (!/^\d+$/.test(value) || value === '0') return null;
  try {
    return BigInt(value) <= 9223372036854775807n ? value : null;
  } catch {
    return null;
  }
}

function normalizeBoolean(value) {
  return value === true || value === 1 || value === 'true' || value === '1';
}

function isConfessionCategory(category) {
  return String(category || '').trim().toLowerCase() === 'confession';
}

/**
 * Kiểm duyệt toàn hệ thống: ngoài confession giữ nguyên quyền cũ; với confession
 * yêu cầu cấp bậc role cao hơn tác giả (owner được xoá tất cả).
 */
async function canDeleteByModeration({ requesterMssv, canDeleteAny, authorMssv, category, roleLevels = null }) {
  if (!canDeleteAny) return false;
  if (!isConfessionCategory(category)) return true;

  const cleanRequester = normalizeMssv(requesterMssv);
  const levels = roleLevels || await PermissionService.getSystemRoleLevels([cleanRequester, authorMssv]);
  const requesterLevel = levels.get(cleanRequester) || 0;
  if (requesterLevel >= SYSTEM_ROLE_LEVELS.owner) return true;

  const authorLevel = levels.get(normalizeMssv(authorMssv)) || 0;
  return requesterLevel > authorLevel;
}

async function canAccessPost(post, viewerMssv, client = null) {
  if (!post) return false;
  if (post.scope !== 'clan') return true;
  const cleanViewer = normalizeMssv(viewerMssv);
  if (!cleanViewer || !post.scope_id || !/^\d+$/.test(String(post.scope_id))) return false;
  const runner = client || { query };
  const result = await runner.query(
    'SELECT 1 FROM student_clans WHERE clan_id = $1 AND mssv = $2 LIMIT 1',
    [String(post.scope_id), cleanViewer]
  );
  return result.rowCount > 0;
}

function mapCommentRow(row, viewerMssv = null, permissions = {}) {
  const cleanViewer = viewerMssv ? normalizeMssv(viewerMssv) : null;
  const isAuthor = Boolean(cleanViewer && cleanViewer === row.raw_author_mssv);
  const maskIdentity = row.is_anonymous && !isAuthor;
  const isDeleted = Boolean(row.deleted_at);
  return {
    id: row.id,
    post_id: row.post_id,
    parent_id: row.parent_id,
    content: isDeleted ? 'Bình luận đã bị xoá.' : row.content,
    attachments: isDeleted ? [] : (Array.isArray(row.attachments) ? row.attachments : []),
    created_at: row.created_at,
    updated_at: row.updated_at,
    edited_at: row.edited_at || null,
    deleted_at: row.deleted_at || null,
    is_deleted: isDeleted,
    is_anonymous: row.is_anonymous,
    is_mine: isAuthor,
    can_edit: isAuthor && !isDeleted,
    can_delete: Boolean(permissions.canModerate || (isAuthor && !isDeleted)),
    author: {
      mssv: maskIdentity ? null : row.raw_author_mssv,
      name: maskIdentity ? 'Sinh viên giấu tên' : (row.raw_author_name || row.raw_author_mssv),
      is_anonymous: row.is_anonymous
    }
  };
}

async function enrichCommunityIdentities(records) {
  const presentations = await IdentityPresentationService.getPresentations(
    records.map((record) => record.author?.mssv)
  );
  return records.map((record) => {
    const presentation = presentations.get(record.author?.mssv);
    if (!presentation || record.author?.is_anonymous) return record;

    let nextAttachments = record.attachments;
    if (
      Array.isArray(record.attachments)
      && presentation.highlight_rank_top_caption
      && presentation.highlight_rank_label
    ) {
      const targetLabel = presentation.highlight_rank_label.trim().toLowerCase();
      let changed = false;
      const hydrated = record.attachments.map((item) => {
        if (
          isAchievementCardAttachment(item)
          && !item.is_anonymous
          && String(item.rank_label || '').trim()
          && !String(item.rank_top_caption || '').trim()
          && String(item.rank_label).trim().toLowerCase() === targetLabel
        ) {
          changed = true;
          return { ...item, rank_top_caption: presentation.highlight_rank_top_caption };
        }
        return item;
      });
      if (changed) nextAttachments = hydrated;
    }

    return {
      ...record,
      attachments: nextAttachments,
      author: {
        ...record.author,
        photo_url: presentation.avatar_url,
        avatar_proxy_url: presentation.avatar_proxy_url || null,
        avatar_source: presentation.avatar_source,
        titles: presentation.selected_titles,
        equipped_frame_id: presentation.equipped_frame_id || null,
        highlight_rank_label: presentation.highlight_rank_label || null,
        highlight_rank_top_caption: presentation.highlight_rank_top_caption || null
      }
    };
  });
}

/**
 * Gắn mentions cho confession posts/comments từ bảng confession_mentions.
 * Trả về cùng mảng, mỗi item thêm `mentions: [{mssv, full_name}]`.
 * Không throw khi bảng chưa migrate — fallback [] để feed cũ vẫn chạy.
 */
async function attachMentionsToPosts(posts) {
  if (!Array.isArray(posts) || !posts.length) return posts;
  try {
    const ids = posts.map((p) => p.id).filter(Boolean);
    if (!ids.length) return posts;
    const res = await query(
      `SELECT m.post_id, m.mentioned_mssv AS mssv, COALESCE(s.full_name, m.mentioned_mssv) AS full_name
       FROM confession_mentions m LEFT JOIN students s ON s.mssv = m.mentioned_mssv
       WHERE m.post_id = ANY($1::bigint[]) AND m.comment_id IS NULL`,
      [ids.map(String)]
    );
    const byPost = new Map();
    for (const row of res.rows || []) {
      const key = String(row.post_id);
      if (!byPost.has(key)) byPost.set(key, []);
      byPost.get(key).push({ mssv: row.mssv, full_name: row.full_name });
    }
    return posts.map((p) => ({ ...p, mentions: byPost.get(String(p.id)) || [] }));
  } catch {
    return posts.map((p) => ({ ...p, mentions: p.mentions || [] }));
  }
}

async function attachMentionsToComments(comments) {
  if (!Array.isArray(comments) || !comments.length) return comments;
  try {
    const ids = comments.map((c) => c.id).filter(Boolean);
    if (!ids.length) return comments;
    const res = await query(
      `SELECT m.comment_id, m.mentioned_mssv AS mssv, COALESCE(s.full_name, m.mentioned_mssv) AS full_name
       FROM confession_mentions m LEFT JOIN students s ON s.mssv = m.mentioned_mssv
       WHERE m.comment_id = ANY($1::bigint[])`,
      [ids.map(String)]
    );
    const byComment = new Map();
    for (const row of res.rows || []) {
      const key = String(row.comment_id);
      if (!byComment.has(key)) byComment.set(key, []);
      byComment.get(key).push({ mssv: row.mssv, full_name: row.full_name });
    }
    return comments.map((c) => ({ ...c, mentions: byComment.get(String(c.id)) || [] }));
  } catch {
    return comments.map((c) => ({ ...c, mentions: c.mentions || [] }));
  }
}

/**
 * Nạp chi tiết bình chọn (Poll options, tỷ lệ %, trạng thái đã vote) cho danh sách bài viết
 */
async function attachPollsToPosts(posts, viewerMssv = null) {
  if (!Array.isArray(posts) || posts.length === 0 || !isDatabaseConfigured()) return posts;
  const pollPostIds = posts.map((p) => p.id).filter(Boolean);
  if (pollPostIds.length === 0) return posts;

  const cleanViewerMssv = viewerMssv ? normalizeMssv(viewerMssv) : null;

  const sql = `
    SELECT 
      p.id AS poll_id,
      p.post_id,
      p.question,
      p.is_multiple_choice,
      o.id AS option_id,
      o.option_text,
      o.vote_count,
      CASE WHEN v.mssv IS NOT NULL THEN true ELSE false END AS is_voted_by_viewer
    FROM community_polls p
    JOIN community_poll_options o ON p.id = o.poll_id
    LEFT JOIN community_poll_votes v 
      ON o.id = v.option_id AND v.mssv = $2::text
    WHERE p.post_id = ANY($1::bigint[])
    ORDER BY o.id ASC;
  `;
  try {
    const result = await query(sql, [pollPostIds, cleanViewerMssv]);

    const pollMap = new Map();
    result.rows.forEach((row) => {
      const pId = String(row.post_id);
      if (!pollMap.has(pId)) {
        pollMap.set(pId, {
          id: String(row.poll_id),
          post_id: pId,
          question: row.question,
          is_multiple_choice: row.is_multiple_choice,
          options: [],
          total_votes: 0,
          my_voted_option_id: null
        });
      }
      const pollObj = pollMap.get(pId);
      const optId = String(row.option_id);
      const voteCount = Number(row.vote_count || 0);
      const isVoted = Boolean(row.is_voted_by_viewer);
      if (isVoted) {
        pollObj.my_voted_option_id = optId;
      }
      pollObj.options.push({
        id: optId,
        text: row.option_text,
        vote_count: voteCount,
        is_voted: isVoted
      });
      pollObj.total_votes += voteCount;
    });

    pollMap.forEach((pollObj) => {
      const total = pollObj.total_votes;
      pollObj.options.forEach((opt) => {
        opt.percentage = total > 0 ? Math.round((opt.vote_count / total) * 100) : 0;
      });
    });

    posts.forEach((p) => {
      p.poll = pollMap.get(String(p.id)) || null;
    });
  } catch (err) {
    console.error('Lỗi nạp poll cho bài viết:', err.message);
  }

  return posts;
}

/**
 * Trình phân tích URL thông minh: Google Drive File / Folder / Video & YouTube
 */
export function parseDriveOrMediaUrl(urlStr, label = '', forceType = null) {
  const url = String(urlStr || '').trim();
  if (!url || url.length > 2048) return null;
  const cleanLabel = String(label || '').trim().slice(0, MAX_TITLE_LENGTH);

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    return null;
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) return null;
  const hostname = parsedUrl.hostname.toLowerCase();

  // 1. YouTube Video
  const isYouTubeHost = hostname === 'youtu.be' || hostname === 'youtube.com' || hostname.endsWith('.youtube.com');
  let youtubeVideoId = '';
  if (isYouTubeHost) {
    if (hostname === 'youtu.be') {
      youtubeVideoId = parsedUrl.pathname.split('/').filter(Boolean)[0] || '';
    } else {
      youtubeVideoId = parsedUrl.searchParams.get('v') || '';
      if (!youtubeVideoId) {
        const pathMatch = parsedUrl.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)/i);
        youtubeVideoId = pathMatch?.[1] || '';
      }
    }
  }
  if (/^[a-zA-Z0-9_-]{11}$/.test(youtubeVideoId)) {
    const videoId = youtubeVideoId;
    return {
      type: 'youtube',
      id: videoId,
      url,
      embed_url: `https://www.youtube.com/embed/${videoId}`,
      direct_url: `https://www.youtube.com/watch?v=${videoId}`,
      title: cleanLabel || 'Video YouTube'
    };
  }

  // 2. Google Drive Folder
  const isDriveHost = hostname === 'drive.google.com';
  const folderMatch = isDriveHost ? url.match(/\/folders\/([a-zA-Z0-9_-]+)/i) : null;
  if (folderMatch) {
    const folderId = folderMatch[1];
    return {
      type: 'drive_folder',
      id: folderId,
      url,
      embed_url: `https://drive.google.com/embeddedfolderview?id=${folderId}#grid`,
      direct_url: `https://drive.google.com/drive/folders/${folderId}`,
      title: cleanLabel || 'Thư mục tài liệu Google Drive'
    };
  }

  // 3. Google Drive File (PDF, Docx, Slide, Video...)
  const fileMatch = isDriveHost
    ? (url.match(/\/file\/d\/([a-zA-Z0-9_-]+)/i) || url.match(/[?&]id=([a-zA-Z0-9_-]+)/i))
    : null;
  if (fileMatch) {
    const fileId = fileMatch[1];
    const isVideo = forceType === 'video' || /video|mp4|mkv/i.test(cleanLabel) || /video|mp4/i.test(url);
    const resolvedType = isVideo ? 'drive_video' : 'drive_file';

    return {
      type: resolvedType,
      id: fileId,
      url,
      embed_url: `https://drive.google.com/file/d/${fileId}/preview`,
      direct_url: `https://drive.google.com/file/d/${fileId}/view`,
      download_url: `https://drive.google.com/uc?export=download&id=${fileId}`,
      title: cleanLabel || (isVideo ? 'Video bài giảng Drive' : 'Tài liệu Google Drive')
    };
  }

  // 4. Đường link thông thường khác
  return {
    type: 'link',
    id: null,
    url,
    embed_url: null,
    direct_url: url,
    title: cleanLabel || 'Liên kết tham khảo'
  };
}

const VALID_GRADE_LETTER = /^(?:A\+?|[BCDF]\+?|P|I|X)$/;
const VALID_GRADE_TIERS = new Set(['excellent', 'good', 'fair', 'average', 'fail']);

function parseBoundedNumber(raw, min, max) {
  if (raw === undefined || raw === null || String(raw).trim() === '' || String(raw).trim() === '--') {
    return null;
  }
  const parsed = Number.parseFloat(String(raw).trim().replace(',', '.'));
  if (!Number.isFinite(parsed) || parsed < min || parsed > max) return null;
  return Math.round(parsed * 100) / 100;
}

function resolveGradeCardTier({ score10, score4, letter, status }) {
  const cleanLetter = String(letter || '').trim().toUpperCase();
  if (['F', 'F+', 'I', 'X'].includes(cleanLetter) || status === 'failed') return 'fail';
  if (cleanLetter === 'A+' || cleanLetter === 'A') return 'excellent';
  if (cleanLetter === 'B+' || cleanLetter === 'B') return 'good';
  if (cleanLetter === 'C+' || cleanLetter === 'C') return 'fair';
  if (cleanLetter === 'D+' || cleanLetter === 'D' || cleanLetter === 'P') return 'average';

  if (score10 !== null) {
    if (score10 >= 8.5) return 'excellent';
    if (score10 >= 7.0) return 'good';
    if (score10 >= 5.5) return 'fair';
    if (score10 >= 4.0) return 'average';
    return 'fail';
  }
  if (score4 !== null) {
    if (score4 >= 3.6) return 'excellent';
    if (score4 >= 3.0) return 'good';
    if (score4 >= 2.0) return 'fair';
    if (score4 >= 1.0) return 'average';
    return 'fail';
  }
  return 'average';
}

export function isGradeCardAttachment(item) {
  return Boolean(item && typeof item === 'object' && item.type === 'grade_card');
}

export function isAchievementCardAttachment(item) {
  return Boolean(item && typeof item === 'object' && item.type === 'achievement_card');
}

const VALID_ACHIEVEMENT_TIERS = new Set(['excellent', 'good', 'fair', 'average']);

function resolveAchievementCardTier({ gpa4, gpa10 }) {
  if (gpa4 !== null) {
    if (gpa4 >= 3.6) return 'excellent';
    if (gpa4 >= 3.2) return 'good';
    if (gpa4 >= 2.5) return 'fair';
    return 'average';
  }
  if (gpa10 !== null) {
    if (gpa10 >= 9.0) return 'excellent';
    if (gpa10 >= 8.0) return 'good';
    if (gpa10 >= 6.5) return 'fair';
    return 'average';
  }
  return 'average';
}

function classificationFromTier(tier) {
  if (tier === 'excellent') return 'Xuất sắc';
  if (tier === 'good') return 'Giỏi';
  if (tier === 'fair') return 'Khá';
  return 'Trung bình';
}

export function sanitizeAchievementCardAttachment(item, { isAnonymous = false } = {}) {
  if (!isAchievementCardAttachment(item)) return null;

  const gpa4 = parseBoundedNumber(item.gpa_4 ?? item.gpa4, 0, 4);
  const gpa10 = parseBoundedNumber(item.gpa_10 ?? item.gpa10, 0, 10);
  const credits = parseBoundedNumber(item.credits ?? item.earned_credits, 0, 400);
  if (gpa4 === null && gpa10 === null && credits === null) return null;

  const semestersCount = parseBoundedNumber(item.semesters_count, 0, 30);
  const passedCourses = parseBoundedNumber(item.passed_courses, 0, 200);
  const computedTier = resolveAchievementCardTier({ gpa4, gpa10 });
  const tier = VALID_ACHIEVEMENT_TIERS.has(computedTier) ? computedTier : 'average';

  const rawName = String(item.student_name ?? '').trim().slice(0, 120);
  const rawMssv = String(item.mssv ?? '').trim().toUpperCase().slice(0, 32);
  const cohort = String(item.cohort ?? '').trim().slice(0, 40);
  const faculty = String(item.faculty ?? '').trim().slice(0, 120);
  const major = String(item.major ?? '').trim().slice(0, 120);
  const className = String(item.class_name ?? '').trim().slice(0, 40);
  const rankLabel = String(item.rank_label ?? '').trim().slice(0, 80);
  const rankTopCaption = rankLabel ? String(item.rank_top_caption ?? '').trim().slice(0, 80) : '';
  const academicYears = String(item.academic_years ?? '').trim().slice(0, 40);
  const rawClassification = String(item.classification ?? '').trim().slice(0, 40);

  const anonymous = Boolean(isAnonymous || item.is_anonymous);
  const signature = anonymous ? null : compactSignatureForAttachment(item.signature);

  return {
    type: 'achievement_card',
    is_anonymous: anonymous,
    student_name: anonymous ? 'Sinh viên BDU ẩn danh' : (rawName || 'Sinh viên BDU'),
    mssv: anonymous ? '' : rawMssv,
    cohort,
    faculty,
    major,
    class_name: anonymous ? '' : className,
    academic_years: academicYears,
    gpa_4: gpa4,
    gpa_10: gpa10,
    credits: credits !== null ? Math.round(credits * 10) / 10 : null,
    classification: rawClassification || classificationFromTier(tier),
    rank_label: rankLabel,
    rank_top_caption: rankTopCaption,
    semesters_count: semestersCount !== null ? Math.trunc(semestersCount) : null,
    passed_courses: passedCourses !== null ? Math.trunc(passedCourses) : null,
    tier,
    signature
  };
}

export function sanitizeGradeCardAttachment(item) {
  if (!isGradeCardAttachment(item)) return null;
  const courseName = String(item.course_name ?? item.ten_mon ?? '').trim().slice(0, 160);
  if (!courseName) return null;

  const courseCode = String(item.course_code ?? item.ma_mon ?? '').trim().slice(0, 40);
  const semester = String(item.semester ?? '').trim().slice(0, 100);
  const credits = parseBoundedNumber(item.credits ?? item.so_tin_chi, 0, 30);
  const score10 = parseBoundedNumber(item.score_10 ?? item.diem_tk, 0, 10);
  const score4 = parseBoundedNumber(item.score_4 ?? item.diem_tk_so, 0, 4);
  const rawLetter = String(item.letter ?? item.diem_tk_chu ?? '').trim().toUpperCase();
  const letter = VALID_GRADE_LETTER.test(rawLetter) ? rawLetter : '';

  if (score10 === null && score4 === null && !letter) return null;

  const rawStatus = String(item.status || '').trim().toLowerCase();
  let status = rawStatus === 'failed' ? 'failed' : (rawStatus === 'passed' ? 'passed' : null);
  if (!status) {
    if (['F', 'F+', 'I', 'X'].includes(letter) || (score10 !== null && score10 < 4) || (score4 !== null && score4 < 1)) {
      status = 'failed';
    } else {
      status = 'passed';
    }
  }

  const computedTier = resolveGradeCardTier({ score10, score4, letter, status });
  const tier = VALID_GRADE_TIERS.has(computedTier) ? computedTier : 'average';

  return {
    type: 'grade_card',
    course_name: courseName,
    course_code: courseCode,
    semester,
    credits,
    score_10: score10,
    score_4: score4,
    letter,
    status,
    tier
  };
}

/**
 * Chuẩn hoá attachments của bài viết: ảnh do người dùng tải lên R2 giữ nguyên
 * descriptor (đã whitelist host/prefix), thẻ khoe điểm đi qua bộ kiểm tra
 * riêng, các URL khác đi qua bộ phân tích Drive/YouTube/Link như trước.
 */
function parsePostAttachments(attachments, { isAnonymous = false } = {}) {
  const parsed = attachments.map((item) => {
    if (isGradeCardAttachment(item)) {
      return sanitizeGradeCardAttachment(item);
    }
    if (isAchievementCardAttachment(item)) {
      return sanitizeAchievementCardAttachment(item, { isAnonymous });
    }
    if (MediaUploadService.isImageAttachment(item)) {
      return MediaUploadService.sanitizeImageAttachment(item)
        || MediaUploadService.sanitizeLegacyImageAttachment(item);
    }
    if (typeof item === 'string') return parseDriveOrMediaUrl(item);
    if (item && typeof item === 'object' && item.url) {
      return parseDriveOrMediaUrl(item.url, item.title, item.type);
    }
    return null;
  });
  if (parsed.some((item) => !item)) {
    throw httpError('Liên kết hoặc ảnh đính kèm không hợp lệ. Vui lòng tải ảnh lên lại.');
  }
  const imageCount = parsed.filter(MediaUploadService.isImageAttachment).length;
  if (imageCount > MediaUploadService.MAX_POST_IMAGES) {
    throw httpError(`Mỗi bài viết chỉ được đính kèm tối đa ${MediaUploadService.MAX_POST_IMAGES} ảnh.`);
  }
  const gradeCardCount = parsed.filter(isGradeCardAttachment).length;
  if (gradeCardCount > 1) {
    throw httpError('Mỗi bài viết chỉ được đính kèm tối đa 1 thẻ điểm.');
  }
  const achievementCardCount = parsed.filter(isAchievementCardAttachment).length;
  if (achievementCardCount > 1) {
    throw httpError('Mỗi bài viết chỉ được đính kèm tối đa 1 thẻ thành tích.');
  }
  return parsed;
}

/**
 * Bình luận chỉ nhận ảnh/GIF tải lên R2 (không nhận link ngoài).
 */
function parseCommentAttachments(attachments) {
  const list = Array.isArray(attachments) ? attachments : [];
  if (list.length > MediaUploadService.MAX_COMMENT_IMAGES) {
    throw httpError(`Mỗi bình luận chỉ được đính kèm tối đa ${MediaUploadService.MAX_COMMENT_IMAGES} ảnh.`);
  }
  return list.map((item) => {
    if (!MediaUploadService.isImageAttachment(item)) {
      throw httpError('Bình luận chỉ hỗ trợ đính kèm ảnh hoặc GIF.');
    }
    const clean = MediaUploadService.sanitizeImageAttachment(item);
    if (!clean) throw httpError('Ảnh đính kèm không hợp lệ. Vui lòng tải ảnh lên lại.');
    return clean;
  });
}

function imageKeysOf(attachments) {
  return new Set(
    (Array.isArray(attachments) ? attachments : [])
      .filter(MediaUploadService.isImageAttachment)
      .map((item) => item?.key)
      .filter(Boolean)
  );
}

/**
 * Xoá best-effort các object R2 không còn được tham chiếu sau khi sửa bài
 * viết/bình luận. Chỉ đụng tới key đúng prefix của luồng (posts/, comments/)
 * và bỏ qua mọi key vẫn đang được bài viết hoặc bình luận chưa xoá khác dùng.
 * Fail-closed: nếu kiểm tra tham chiếu lỗi thì không xoá object nào.
 */
async function deleteRemovedImageObjects(previousAttachments, nextAttachments, prefix) {
  const previousKeys = imageKeysOf(previousAttachments);
  if (previousKeys.size === 0) return;
  const nextKeys = imageKeysOf(nextAttachments);
  const candidates = [...previousKeys].filter(
    (key) => !nextKeys.has(key) && (!prefix || String(key).startsWith(prefix))
  );
  if (candidates.length === 0) return;
  let referenced;
  try {
    referenced = await MediaCleanupService.referencedKeys(candidates);
  } catch {
    return;
  }
  for (const key of candidates) {
    if (referenced.has(key)) continue;
    await MediaStorageService.deleteObject(key);
  }
}

export const CommunityService = {
  /**
   * Tạo bài viết mới
   */
  async createPost({
    authorMssv,
    title,
    content,
    scope = 'school',
    scopeId = null,
    isAnonymous = false,
    attachments = [],
    category = 'discussion',
    isPinned = false,
    poll = null
  }) {
    if (!isDatabaseConfigured()) throw new Error('Database chưa được cấu hình.');
    const cleanMssv = normalizeMssv(authorMssv);
    const cleanTitle = String(title || '').trim();
    const cleanContent = String(content || '').trim();
    const cleanScope = String(scope || 'school').trim().toLowerCase();
    const cleanScopeId = cleanScope === 'school' ? null : (scopeId ? String(scopeId).trim() : null);
    let cleanCategory = POST_CATEGORIES.has(String(category || '').trim().toLowerCase())
      ? String(category).trim().toLowerCase()
      : 'discussion';

    if (!cleanMssv) throw httpError('MSSV của tác giả là bắt buộc.');
    if (!POST_SCOPES.has(cleanScope)) throw httpError('Phạm vi bài viết không hợp lệ.');
    if (cleanScope === 'clan' && !cleanScopeId) throw httpError('Bài viết CLB phải xác định CLB nhận bài.');
    const hasRichAttachment = Array.isArray(attachments)
      && attachments.some((item) => (
        MediaUploadService.isImageAttachment(item)
        || isGradeCardAttachment(item)
        || isAchievementCardAttachment(item)
      ));
    if (!cleanTitle) throw httpError('Tiêu đề bài viết không được để trống.');
    if (!cleanContent && !hasRichAttachment) throw httpError('Nội dung bài viết không được để trống.');
    if (cleanTitle.length > MAX_TITLE_LENGTH) throw httpError(`Tiêu đề không được vượt quá ${MAX_TITLE_LENGTH} ký tự.`);
    if (cleanContent.length > MAX_CONTENT_LENGTH) throw httpError(`Nội dung không được vượt quá ${MAX_CONTENT_LENGTH} ký tự.`);
    if (!Array.isArray(attachments)) throw httpError('Danh sách tệp đính kèm không hợp lệ.');
    if (attachments.length > MAX_ATTACHMENTS) throw httpError(`Mỗi bài viết chỉ được đính kèm tối đa ${MAX_ATTACHMENTS} liên kết.`);
    if (cleanCategory === 'material' && attachments.some((item) => {
      const itemUrl = typeof item === 'string' ? item : item?.url;
      return !detectSupportedResourceSource(itemUrl);
    })) {
      throw httpError('Kho tài liệu chỉ hỗ trợ liên kết YouTube, Google Drive hoặc GitHub.');
    }

    // Xử lý dữ liệu Poll nếu có
    let cleanPoll = null;
    if (cleanCategory === 'poll' || poll) {
      cleanCategory = 'poll';
      const pollQuestion = String(poll?.question || cleanTitle).trim();
      const rawOptions = Array.isArray(poll?.options) ? poll.options : [];
      const cleanOptions = rawOptions
        .map((opt) => String(opt || '').trim())
        .filter(Boolean);
      if (cleanOptions.length < 2) {
        throw httpError('Cuộc bình chọn phải có ít nhất 2 phương án lựa chọn.');
      }
      if (cleanOptions.length > 10) {
        throw httpError('Cuộc bình chọn tối đa 10 phương án lựa chọn.');
      }
      cleanPoll = {
        question: pollQuestion,
        options: cleanOptions,
        isMultipleChoice: Boolean(poll?.isMultipleChoice)
      };
    }

    // Chuẩn hóa danh sách đính kèm: ảnh R2 + thẻ điểm/thành tích + Drive/YouTube...
    const parsedAttachments = parsePostAttachments(attachments, { isAnonymous: normalizeBoolean(isAnonymous) });

    let finalPinned = normalizeBoolean(isPinned);

    // Nếu là bài viết trong CLB: kiểm tra 3 quyền trong 1 wave trước khi mở transaction
    if (cleanScope === 'clan') {
      if (!/^\d+$/.test(cleanScopeId)) throw httpError('ID CLB không hợp lệ.');
      const clanPerms = await PermissionService.canAllInClan(cleanMssv, cleanScopeId, [
        'clan:post_create',
        'clan:announcement_create',
        'clan:post_pin'
      ]);
      if (!clanPerms['clan:post_create']) {
        throw httpError('Bạn cần tham gia CLB này trước khi đăng bài.', 403);
      }

      // Chỉ Bang Chủ hoặc Phó Bang mới được gán nhãn thông báo chính thức hoặc ghim bài
      if (cleanCategory === 'announcement' && !clanPerms['clan:announcement_create']) {
        throw httpError('Chỉ Bang Chủ hoặc Phó Bang mới có quyền đăng bài Thông Báo của CLB.', 403);
      }
      if (finalPinned && !clanPerms['clan:post_pin']) {
        finalPinned = false;
      }
    } else {
      finalPinned = false;
    }

    const createdPost = await transaction(async (client) => {
      // Đảm bảo tác giả tồn tại trong bảng students
      await client.query(`
        INSERT INTO students (mssv, full_name, is_active)
        VALUES ($1, '', FALSE)
        ON CONFLICT (mssv) DO NOTHING;
      `, [cleanMssv]);

      const sql = `
        INSERT INTO community_posts (
          author_mssv, title, content, scope, scope_id, is_anonymous, attachments, category, is_pinned, source
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, 'portal')
        RETURNING *;
      `;
      const result = await client.query(sql, [
        cleanMssv,
        cleanTitle,
        cleanContent,
        cleanScope,
        cleanScopeId,
        normalizeBoolean(isAnonymous),
        JSON.stringify(parsedAttachments),
        cleanCategory,
        finalPinned
      ]);

      const postRow = result.rows[0];

      // Nếu có bình chọn, lưu vào community_polls và batch insert community_poll_options
      if (cleanPoll) {
        const pollRes = await client.query(`
          INSERT INTO community_polls (post_id, question, is_multiple_choice)
          VALUES ($1, $2, $3)
          RETURNING id;
        `, [postRow.id, cleanPoll.question, cleanPoll.isMultipleChoice]);
        const pollId = pollRes.rows[0].id;

        await client.query(`
          INSERT INTO community_poll_options (poll_id, option_text, vote_count)
          SELECT $1, t.option_text, 0
          FROM unnest($2::text[]) WITH ORDINALITY AS t(option_text, ord)
          ORDER BY t.ord;
        `, [pollId, cleanPoll.options]);
      }

      return postRow;
    });

    return this.getPostById(createdPost.id, cleanMssv);
  },

  /**
   * Lấy danh sách bài viết theo phạm vi (Toàn trường, Viện, Khoa, Clan)
   */
  async getPosts({
    scope = null,
    scopeId = null,
    viewerMssv = null,
    requesterMssv = null,
    authorMssv = null,
    isAnonymous = null,
    category = null,
    hasAttachments = null,
    isPinned = null,
    source = null,
    limit = 20,
    offset = 0
  } = {}) {
    if (!isDatabaseConfigured()) return { total: 0, posts: [] };

    const effectiveViewer = viewerMssv || requesterMssv;
    const cleanViewerMssv = effectiveViewer ? normalizeMssv(effectiveViewer) : null;
    const cleanScope = scope ? String(scope).trim().toLowerCase() : null;
    const cleanScopeId = scopeId !== null && scopeId !== undefined && String(scopeId).trim() !== ''
      ? String(scopeId).trim()
      : null;
    const safeLimit = Math.trunc(Math.max(1, Math.min(100, Number(limit) || 20)));
    const safeOffset = Math.trunc(Math.max(0, Number(offset) || 0));

    const conditions = [];
    const params = [];

    // Deleted posts remain as tombstones for moderation/audit, but never
    // appear in public feeds.
    conditions.push('p.deleted_at IS NULL');

    if (cleanScope) {
      if (cleanScope === 'forum') {
        conditions.push(`p.scope IN ('school', 'institute', 'faculty')`);
      } else {
        if (!POST_SCOPES.has(cleanScope)) throw httpError('Phạm vi bài viết không hợp lệ.');
        params.push(cleanScope);
        conditions.push(`p.scope = $${params.length}`);
      }
    } else {
      // Khi bỏ trống scope, luôn loại trừ bài viết nội bộ CLB (scope='clan')
      // để không bao giờ rò rỉ feed CLB ra ngoài khi thiếu kiểm tra thành viên.
      conditions.push(`p.scope <> 'clan'`);
    }
    if (cleanScopeId) {
      params.push(cleanScopeId);
      conditions.push(`p.scope_id = $${params.length}`);
    }
    if (authorMssv) {
      params.push(normalizeMssv(authorMssv));
      conditions.push(`p.author_mssv = $${params.length}`);
    }
    if (isAnonymous !== null && isAnonymous !== undefined) {
      params.push(normalizeBoolean(isAnonymous));
      conditions.push(`p.is_anonymous = $${params.length}`);
    }
    if (category && POST_CATEGORIES.has(String(category).trim().toLowerCase())) {
      params.push(String(category).trim().toLowerCase());
      conditions.push(`p.category = $${params.length}`);
    }
    if (hasAttachments === true) {
      conditions.push(`jsonb_array_length(p.attachments) > 0`);
    }
    if (isPinned !== null && isPinned !== undefined) {
      params.push(normalizeBoolean(isPinned));
      conditions.push(`p.is_pinned = $${params.length}`);
    }
    if (source !== null && source !== undefined && String(source).trim() !== '') {
      const cleanSource = String(source).trim().toLowerCase();
      if (!POST_SOURCES.has(cleanSource)) throw httpError('Nguồn bài viết không hợp lệ.');
      params.push(cleanSource);
      conditions.push(`p.source = $${params.length}`);
    }

    if (cleanScope === 'clan') {
      if (!cleanViewerMssv) {
        throw httpError('Vui lòng đăng nhập để xem bài viết CLB.', 401);
      }
      if (!cleanScopeId || !/^\d+$/.test(cleanScopeId)) {
        throw httpError('ID CLB không hợp lệ.', 400);
      }
      const member = await query(
        'SELECT 1 FROM student_clans WHERE clan_id = $1 AND mssv = $2 LIMIT 1',
        [cleanScopeId, cleanViewerMssv]
      );
      if (!member.rowCount) {
        const isGlobalMod = await PermissionService.can(cleanViewerMssv, 'community:mod_access');
        if (!isGlobalMod) {
          throw httpError('Bạn cần tham gia CLB để xem bài viết.', 403);
        }
      }
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const countParams = [...params];
    const countSql = `SELECT COUNT(*) AS total FROM community_posts p ${whereClause};`;

    const listParams = [...params, cleanViewerMssv, safeLimit, safeOffset];
    const viewerParamIndex = params.length + 1;
    const limitIndex = params.length + 2;
    const offsetIndex = params.length + 3;

    const orderByClause = cleanScope === 'clan'
      ? 'p.is_pinned DESC, p.created_at DESC'
      : 'p.created_at DESC';

    const listSql = `
      WITH paged_posts AS MATERIALIZED (
        SELECT
          p.id,
          p.title,
          p.content,
          p.scope,
          p.scope_id,
          p.is_anonymous,
          p.attachments,
          p.like_count,
          p.comment_count,
          p.category,
          p.is_pinned,
          p.source,
          p.created_at,
          p.updated_at,
          p.edited_at,
          p.author_mssv
        FROM community_posts p
        ${whereClause}
        ORDER BY ${orderByClause}
        LIMIT $${limitIndex} OFFSET $${offsetIndex}
      )
      SELECT 
        p.id,
        p.title,
        p.content,
        p.scope,
        p.scope_id,
        p.is_anonymous,
        p.attachments,
        p.like_count,
        p.comment_count,
        COALESCE(p.category, 'discussion') AS category,
        p.is_pinned,
        p.source,
        p.created_at,
        p.updated_at,
        p.edited_at,
        s.full_name AS raw_author_name,
        p.author_mssv AS raw_author_mssv,
        sc.role AS author_clan_role,
        crl.display_name AS author_role_label,
        crl.color AS author_role_color,
        CASE 
          WHEN $${viewerParamIndex}::text IS NOT NULL AND l.post_id IS NOT NULL THEN true 
          ELSE false 
        END AS is_liked_by_viewer
      FROM paged_posts p
      JOIN students s ON p.author_mssv = s.mssv
      LEFT JOIN student_clans sc 
        ON p.scope = 'clan' AND p.scope_id ~ '^[0-9]+$' AND sc.clan_id = p.scope_id::bigint AND sc.mssv = p.author_mssv
      LEFT JOIN clan_role_labels crl ON sc.clan_id = crl.clan_id AND sc.role = crl.role_key
      LEFT JOIN community_post_likes l 
        ON p.id = l.post_id AND l.mssv = $${viewerParamIndex}::text
      ORDER BY ${orderByClause};
    `;

    // Chạy song song count, list và tra quyền kiểm duyệt toàn cục trong 1 wave
    const [countResult, listResult, moderation] = await Promise.all([
      query(countSql, countParams),
      query(listSql, listParams),
      cleanViewerMssv
        ? PermissionService.canAll(cleanViewerMssv, ['community:post_update_any', 'community:post_delete_any'])
        : Promise.resolve({})
    ]);
    const total = Number(countResult.rows[0]?.total || 0);
    const canEditAny = Boolean(moderation['community:post_update_any']);
    const canDeleteAny = Boolean(moderation['community:post_delete_any']);
    const roleLevels = canDeleteAny && cleanViewerMssv
      ? await PermissionService.getSystemRoleLevels([
          cleanViewerMssv,
          ...listResult.rows.map((row) => row.raw_author_mssv)
        ])
      : null;
    const clanCapabilityCache = new Map();
    const canDeleteInClan = (clanId) => {
      const key = String(clanId);
      if (!clanCapabilityCache.has(key)) {
        clanCapabilityCache.set(key, PermissionService.canInClan(cleanViewerMssv, key, 'clan:post_delete_any'));
      }
      return clanCapabilityCache.get(key);
    };

    const posts = [];
    for (const row of listResult.rows) {
      const isAuthor = Boolean(cleanViewerMssv && cleanViewerMssv === row.raw_author_mssv);
      const maskIdentity = row.is_anonymous && !isAuthor;
      const canDeleteByMod = await canDeleteByModeration({
        requesterMssv: cleanViewerMssv,
        canDeleteAny,
        authorMssv: row.raw_author_mssv,
        category: row.category,
        roleLevels
      });
      let canDelete = Boolean(isAuthor || canDeleteByMod);
      if (!canDelete && cleanViewerMssv && row.scope === 'clan' && /^\d+$/.test(String(row.scope_id || ''))) {
        canDelete = await canDeleteInClan(row.scope_id);
      }

      posts.push({
        id: row.id,
        title: row.title,
        content: row.content,
        scope: row.scope,
        scope_id: row.scope_id,
        category: row.category,
        is_pinned: row.is_pinned,
        source: row.source || 'portal',
        is_anonymous: row.is_anonymous,
        attachments: row.attachments || [],
        like_count: row.like_count,
        comment_count: row.comment_count,
        created_at: row.created_at,
        updated_at: row.updated_at,
        edited_at: row.edited_at || null,
        is_liked: row.is_liked_by_viewer,
        is_mine: Boolean(isAuthor),
        can_edit: Boolean(isAuthor || canEditAny),
        can_delete: canDelete,
        author: {
          mssv: maskIdentity ? null : row.raw_author_mssv,
          name: maskIdentity ? 'Sinh viên giấu tên' : (row.raw_author_name || row.raw_author_mssv),
          clan_role: maskIdentity ? null : row.author_clan_role,
          author_role_label: maskIdentity ? null : (row.author_role_label || null),
          author_role_color: maskIdentity ? null : (row.author_role_color || null),
          is_anonymous: row.is_anonymous
        }
      });
    }

    const [enriched, withPolls, withMentions] = await Promise.all([
      enrichCommunityIdentities(posts),
      attachPollsToPosts(posts.map((p) => ({ id: p.id })), cleanViewerMssv),
      attachMentionsToPosts(posts.map((p) => ({ id: p.id })))
    ]);
    const hydratedPosts = enriched.map((post, idx) => ({
      ...post,
      poll: withPolls[idx]?.poll ?? null,
      mentions: withMentions[idx]?.mentions || []
    }));

    return {
      total,
      posts: hydratedPosts,
      limit: safeLimit,
      offset: safeOffset
    };
  },

  /**
   * Đọc tối thiểu metadata định tuyến realtime/mention của bài viết (tránh gọi getPostById ~10 query).
   */
  async getPostRoutingMeta(postId) {
    const cleanPostId = normalizePostId(postId);
    if (!cleanPostId || !isDatabaseConfigured()) return null;
    const result = await query(
      `SELECT id, scope, scope_id, COALESCE(category, 'discussion') AS category
       FROM community_posts
       WHERE id = $1 AND deleted_at IS NULL
       LIMIT 1;`,
      [cleanPostId]
    );
    return result.rows[0] || null;
  },

  /**
   * Lấy chi tiết bài viết theo ID
   */
  async getPostById(postId, viewerMssv = null) {
    const cleanPostId = normalizePostId(postId);
    if (!cleanPostId || !isDatabaseConfigured()) return null;
    const cleanViewerMssv = viewerMssv ? normalizeMssv(viewerMssv) : null;

    const sql = `
      SELECT 
        p.id,
        p.title,
        p.content,
        p.scope,
        p.scope_id,
        p.is_anonymous,
        p.attachments,
        p.like_count,
        p.comment_count,
        COALESCE(p.category, 'discussion') AS category,
        COALESCE(p.is_pinned, false) AS is_pinned,
        COALESCE(p.source, 'portal') AS source,
        p.created_at,
        p.updated_at,
        p.edited_at,
        s.full_name AS raw_author_name,
        p.author_mssv AS raw_author_mssv,
        sc.role AS author_clan_role,
        crl.display_name AS author_role_label,
        crl.color AS author_role_color,
        CASE 
          WHEN $2::text IS NOT NULL AND l.post_id IS NOT NULL THEN true 
          ELSE false 
        END AS is_liked_by_viewer
      FROM community_posts p
      JOIN students s ON p.author_mssv = s.mssv
      LEFT JOIN student_clans sc 
        ON p.scope = 'clan' AND p.scope_id ~ '^[0-9]+$' AND sc.clan_id = p.scope_id::bigint AND sc.mssv = p.author_mssv
      LEFT JOIN clan_role_labels crl ON sc.clan_id = crl.clan_id AND sc.role = crl.role_key
      LEFT JOIN community_post_likes l 
        ON p.id = l.post_id AND l.mssv = $2::text
      WHERE p.id = $1 AND p.deleted_at IS NULL;
    `;
    const result = await query(sql, [cleanPostId, cleanViewerMssv]);
    if (!result.rows.length) return null;

    const row = result.rows[0];
    if (!(await canAccessPost(row, cleanViewerMssv))) return null;
    const isAuthor = cleanViewerMssv && cleanViewerMssv === row.raw_author_mssv;
    const maskIdentity = row.is_anonymous && !isAuthor;
    const moderation = cleanViewerMssv
      ? await PermissionService.canAll(cleanViewerMssv, ['community:post_update_any', 'community:post_delete_any'])
      : {};
    const canEditAny = Boolean(moderation['community:post_update_any']);
    const canDeleteAny = Boolean(moderation['community:post_delete_any']);
    const canDeleteByMod = await canDeleteByModeration({
      requesterMssv: cleanViewerMssv,
      canDeleteAny,
      authorMssv: row.raw_author_mssv,
      category: row.category
    });
    let canDelete = Boolean(isAuthor || canDeleteByMod);
    if (!canDelete && cleanViewerMssv && row.scope === 'clan' && /^\d+$/.test(String(row.scope_id || ''))) {
      canDelete = await PermissionService.canInClan(cleanViewerMssv, row.scope_id, 'clan:post_delete_any');
    }

    const post = {
      id: row.id,
      title: row.title,
      content: row.content,
      scope: row.scope,
      scope_id: row.scope_id,
      category: row.category,
      is_pinned: row.is_pinned,
      source: row.source || 'portal',
      is_anonymous: row.is_anonymous,
      attachments: row.attachments || [],
      like_count: row.like_count,
      comment_count: row.comment_count,
      created_at: row.created_at,
      updated_at: row.updated_at,
      edited_at: row.edited_at || null,
      is_liked: row.is_liked_by_viewer,
      is_mine: Boolean(isAuthor),
      can_edit: Boolean(isAuthor || canEditAny),
      can_delete: canDelete,
      author: {
        mssv: maskIdentity ? null : row.raw_author_mssv,
        name: maskIdentity ? 'Sinh viên giấu tên' : (row.raw_author_name || row.raw_author_mssv),
        clan_role: maskIdentity ? null : row.author_clan_role,
        author_role_label: maskIdentity ? null : (row.author_role_label || null),
        author_role_color: maskIdentity ? null : (row.author_role_color || null),
        is_anonymous: row.is_anonymous
      }
    };
    const [enriched, withPolls, withMentions] = await Promise.all([
      enrichCommunityIdentities([post]),
      attachPollsToPosts([{ id: post.id }], cleanViewerMssv),
      attachMentionsToPosts([{ id: post.id }])
    ]);
    if (!enriched[0]) return null;
    return {
      ...enriched[0],
      poll: withPolls[0]?.poll ?? null,
      mentions: withMentions[0]?.mentions || []
    };
  },

  /**
   * Xóa bài viết.
   * - Tác giả bài viết có quyền xóa bài của mình.
   * - Bang Chủ hoặc Phó Bang có quyền xóa bất kỳ bài viết nào trong CLB của mình (Kiểm duyệt nội bộ).
   */
  async deletePost(postId, requesterMssv) {
    if (!isDatabaseConfigured()) throw new Error('Database chưa được cấu hình.');
    const cleanPostId = normalizePostId(postId);
    const cleanRequester = normalizeMssv(requesterMssv);
    if (!cleanPostId || !cleanRequester) throw httpError('Post ID và người yêu cầu là bắt buộc.');

    return transaction(async (client) => {
      const postResult = await client.query(
        'SELECT id, author_mssv, scope, scope_id, category, deleted_at, attachments FROM community_posts WHERE id = $1 FOR UPDATE',
        [cleanPostId]
      );
      if (!postResult.rowCount) throw httpError('Không tìm thấy bài viết.', 404);
      const postRow = postResult.rows[0];

      let canDelete = postRow.author_mssv === cleanRequester
        && (postRow.scope !== 'clan' || (await canAccessPost(postRow, cleanRequester, client)));
      if (!canDelete && postRow.scope === 'clan' && postRow.scope_id && /^\d+$/.test(postRow.scope_id)) {
        canDelete = await PermissionService.canInClan(cleanRequester, postRow.scope_id, 'clan:post_delete_any');
      }
      // Kiểm duyệt toàn hệ thống (vai trò moderator): cần thiết cho bài nhập tự
      // động từ Facebook vì tác giả là bút danh giả lập, không thể tự đăng nhập.
      if (!canDelete) {
        const canDeleteAny = await PermissionService.can(cleanRequester, 'community:post_delete_any');
        canDelete = await canDeleteByModeration({
          requesterMssv: cleanRequester,
          canDeleteAny,
          authorMssv: postRow.author_mssv,
          category: postRow.category
        });
      }

      if (!canDelete) {
        throw httpError('Bạn không có quyền xóa bài viết này.', 403);
      }

      if (!postRow.deleted_at) {
        await client.query(`
          UPDATE community_posts
          SET deleted_at = NOW(), deleted_by_mssv = $2, delete_reason = $3, updated_at = NOW()
          WHERE id = $1;
        `, [cleanPostId, cleanRequester, 'user_request']);

        // Ảnh của bài bị xoá được giữ lại 7 ngày (cấu hình
        // MEDIA_POST_DELETE_RETENTION_DAYS) rồi MediaCleanupService dọn khỏi R2.
        await MediaCleanupService.enqueuePostMedia(client, cleanPostId, postRow.attachments);
      }
      return {
        deleted: true,
        id: cleanPostId,
        scope: postRow.scope,
        scope_id: postRow.scope_id
      };
    });
  },

  /**
   * Chỉnh sửa bài viết.
   * - Tác giả bài viết có quyền sửa bài của mình.
   * - Quản trị viên có capability `community:post_update_any` sửa được mọi bài
   *   (bao gồm bài nhập tự động từ Facebook với bút danh giả lập).
   */
  async updatePost({ postId, requesterMssv, title, content, isAnonymous, attachments }) {
    if (!isDatabaseConfigured()) throw new Error('Database chưa được cấu hình.');
    const cleanPostId = normalizePostId(postId);
    const cleanRequester = normalizeMssv(requesterMssv);
    if (!cleanPostId || !cleanRequester) throw httpError('Post ID và người yêu cầu là bắt buộc.');

    const cleanTitle = title === undefined ? null : String(title || '').trim();
    const cleanContent = content === undefined ? null : String(content || '').trim();
    if (cleanTitle !== null && !cleanTitle) throw httpError('Tiêu đề bài viết không được để trống.');
    if (cleanTitle !== null && cleanTitle.length > MAX_TITLE_LENGTH) throw httpError(`Tiêu đề không được vượt quá ${MAX_TITLE_LENGTH} ký tự.`);
    if (cleanContent !== null && cleanContent.length > MAX_CONTENT_LENGTH) throw httpError(`Nội dung không được vượt quá ${MAX_CONTENT_LENGTH} ký tự.`);
    const isRichAttachment = (item) => (
      MediaUploadService.isImageAttachment(item)
      || isGradeCardAttachment(item)
      || isAchievementCardAttachment(item)
    );
    if (cleanContent !== null && !cleanContent && Array.isArray(attachments) && !attachments.some(isRichAttachment)) {
      throw httpError('Nội dung bài viết không được để trống.');
    }
    if (attachments !== undefined && !Array.isArray(attachments)) throw httpError('Danh sách tệp đính kèm không hợp lệ.');
    if (Array.isArray(attachments) && attachments.length > MAX_ATTACHMENTS) {
      throw httpError(`Mỗi bài viết chỉ được đính kèm tối đa ${MAX_ATTACHMENTS} liên kết.`);
    }

    let parsedAttachments = null;
    if (Array.isArray(attachments)) {
      parsedAttachments = parsePostAttachments(attachments, {
        isAnonymous: isAnonymous !== undefined ? normalizeBoolean(isAnonymous) : false
      });
    }

    let previousAttachments = null;
    const updatedRow = await transaction(async (client) => {
      const postResult = await client.query(
        'SELECT id, author_mssv, scope, scope_id, deleted_at, is_anonymous, attachments FROM community_posts WHERE id = $1 FOR UPDATE',
        [cleanPostId]
      );
      if (!postResult.rowCount) throw httpError('Không tìm thấy bài viết.', 404);
      const postRow = postResult.rows[0];
      if (postRow.deleted_at) throw httpError('Bài viết đã bị xoá và không thể chỉnh sửa.', 410);
      previousAttachments = postRow.attachments;

      const effectiveAnonymous = isAnonymous === undefined
        ? Boolean(postRow.is_anonymous)
        : normalizeBoolean(isAnonymous);
      if (Array.isArray(attachments)) {
        parsedAttachments = parsePostAttachments(attachments, { isAnonymous: effectiveAnonymous });
      } else if (effectiveAnonymous && Array.isArray(postRow.attachments) && postRow.attachments.some(isAchievementCardAttachment)) {
        parsedAttachments = parsePostAttachments(postRow.attachments, { isAnonymous: true });
      }

      const isAuthor = postRow.author_mssv === cleanRequester
        && (postRow.scope !== 'clan' || (await canAccessPost(postRow, cleanRequester, client)));
      const canEdit = isAuthor || (await PermissionService.can(cleanRequester, 'community:post_update_any'));
      if (!canEdit) throw httpError('Bạn không có quyền chỉnh sửa bài viết này.', 403);

      if (cleanContent !== null && !cleanContent && !Array.isArray(attachments)) {
        const hasRich = Array.isArray(postRow.attachments) && postRow.attachments.some(isRichAttachment);
        if (!hasRich) throw httpError('Nội dung bài viết không được để trống.');
      }

      const updated = await client.query(`
        UPDATE community_posts
        SET title = COALESCE($2, title),
            content = COALESCE($3, content),
            is_anonymous = COALESCE($4, is_anonymous),
            attachments = COALESCE($5::jsonb, attachments),
            edited_at = NOW(),
            updated_at = NOW()
        WHERE id = $1
        RETURNING id, scope, scope_id, edited_at;
      `, [
        cleanPostId,
        cleanTitle,
        cleanContent,
        isAnonymous === undefined ? null : normalizeBoolean(isAnonymous),
        parsedAttachments ? JSON.stringify(parsedAttachments) : null
      ]);

      return updated.rows[0];
    });

    if (parsedAttachments) {
      await deleteRemovedImageObjects(previousAttachments, parsedAttachments, 'posts/');
    }

    // Đọc lại sau khi commit để bản ghi hiển thị đúng nội dung vừa lưu.
    const post = await this.getPostById(cleanPostId, cleanRequester);
    return post || {
      id: updatedRow.id,
      scope: updatedRow.scope,
      scope_id: updatedRow.scope_id,
      edited_at: updatedRow.edited_at
    };
  },

  /**
   * Ghim hoặc Hủy ghim bài viết trong CLB (Chỉ Bang Chủ hoặc Phó Bang)
   */
  async togglePinPost(postId, requesterMssv) {
    if (!isDatabaseConfigured()) throw new Error('Database chưa được cấu hình.');
    const cleanPostId = normalizePostId(postId);
    const cleanRequester = normalizeMssv(requesterMssv);
    if (!cleanPostId || !cleanRequester) throw httpError('Post ID và MSSV là bắt buộc.');

    return transaction(async (client) => {
      const postResult = await client.query(
        'SELECT id, author_mssv, scope, scope_id, is_pinned FROM community_posts WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
        [cleanPostId]
      );
      if (!postResult.rowCount) throw httpError('Không tìm thấy bài viết.', 404);
      const post = postResult.rows[0];
      if (post.scope !== 'clan' || !post.scope_id || !/^\d+$/.test(post.scope_id)) {
        throw httpError('Chỉ có thể ghim bài viết trong CLB / Nhóm.', 400);
      }

      const canPin = await PermissionService.canInClan(cleanRequester, post.scope_id, 'clan:post_pin');
      if (!canPin) {
        throw httpError('Chỉ Bang Chủ hoặc Phó Bang mới có quyền ghim bài viết trong CLB.', 403);
      }

      const nextPinned = !Boolean(post.is_pinned);
      await client.query(
        'UPDATE community_posts SET is_pinned = $1, updated_at = NOW() WHERE id = $2',
        [nextPinned, cleanPostId]
      );
      return { id: cleanPostId, is_pinned: nextPinned };
    });
  },

  /**
   * Bỏ phiếu bình chọn trong cuộc thăm dò ý kiến CLB
   */
  async voteClanPoll(pollId, optionId, requesterMssv) {
    if (!isDatabaseConfigured()) throw new Error('Database chưa được cấu hình.');
    const cleanPollId = String(pollId || '').trim();
    const cleanOptionId = String(optionId || '').trim();
    const cleanMssv = normalizeMssv(requesterMssv);
    if (!cleanPollId || !cleanOptionId || !cleanMssv) {
      throw httpError('Thông tin bình chọn không hợp lệ.');
    }

    return transaction(async (client) => {
      // 1. Kiểm tra poll và bài viết
      const pollRes = await client.query(`
        SELECT p.id, p.post_id, cp.scope, cp.scope_id 
        FROM community_polls p
        JOIN community_posts cp ON p.post_id = cp.id
        WHERE p.id = $1;
      `, [cleanPollId]);
      if (pollRes.rowCount === 0) throw httpError('Không tìm thấy cuộc bình chọn.', 404);
      const poll = pollRes.rows[0];

      // 2. Nếu trong CLB: Kiểm tra quyền thành viên
      if (poll.scope === 'clan') {
        const memberCheck = await client.query(`
          SELECT role FROM student_clans WHERE clan_id = $1 AND mssv = $2;
        `, [poll.scope_id, cleanMssv]);
        if (memberCheck.rowCount === 0) {
          throw httpError('Chỉ thành viên của CLB mới có quyền tham gia bình chọn.', 403);
        }
      }

      // 3. Kiểm tra optionId thuộc pollId này
      const optRes = await client.query(`
        SELECT id FROM community_poll_options WHERE id = $1 AND poll_id = $2;
      `, [cleanOptionId, cleanPollId]);
      if (optRes.rowCount === 0) throw httpError('Phương án bình chọn không tồn tại.');

      // 4. Upsert vote: Mỗi sinh viên 1 phiếu cho 1 poll
      await client.query(`
        INSERT INTO community_poll_votes (poll_id, option_id, mssv)
        VALUES ($1, $2, $3)
        ON CONFLICT (poll_id, mssv)
        DO UPDATE SET option_id = EXCLUDED.option_id, created_at = NOW();
      `, [cleanPollId, cleanOptionId, cleanMssv]);

      // 5. Đồng bộ vote_count (1 lần aggregate thay vì correlated subquery) và trả về danh sách option
      const updatedOptions = await client.query(`
        WITH vote_counts AS (
          SELECT option_id, COUNT(*)::int AS cnt
          FROM community_poll_votes
          WHERE poll_id = $1
          GROUP BY option_id
        ),
        updated AS (
          UPDATE community_poll_options o
          SET vote_count = COALESCE(vc.cnt, 0)
          FROM (
            SELECT o2.id, vote_counts.cnt
            FROM community_poll_options o2
            LEFT JOIN vote_counts ON vote_counts.option_id = o2.id
            WHERE o2.poll_id = $1
          ) vc
          WHERE o.id = vc.id
          RETURNING o.id, o.option_text AS text, o.vote_count
        )
        SELECT
          u.id,
          u.text,
          u.vote_count,
          (u.id = $2::bigint) AS is_voted
        FROM updated u
        ORDER BY u.id ASC;
      `, [cleanPollId, cleanOptionId]);

      const totalVotes = updatedOptions.rows.reduce((sum, o) => sum + Number(o.vote_count || 0), 0);
      const optionsWithPercent = updatedOptions.rows.map((o) => ({
        id: String(o.id),
        text: o.text,
        vote_count: Number(o.vote_count || 0),
        percentage: totalVotes > 0 ? Math.round((Number(o.vote_count || 0) / totalVotes) * 100) : 0,
        is_voted: Boolean(o.is_voted)
      }));

      return {
        id: cleanPollId,
        total_votes: totalVotes,
        my_voted_option_id: cleanOptionId,
        options: optionsWithPercent
      };
    });
  },

  /**
   * Lấy Kho Tài Liệu CLB: Tự động trích xuất mọi tệp đính kèm (Drive File/Folder, Video, Link)
   * từ các bài viết trong CLB kèm thông tin bài viết gốc.
   */
  async getClanDocuments(clanId, { type = null, search = null, limit = 50, offset = 0, viewerMssv = null } = {}) {
    const emptyStats = { total_files: 0, folders: 0, files: 0, videos: 0, links: 0 };
    if (!isDatabaseConfigured() || !clanId) return { total: 0, documents: [], stats: emptyStats };
    const cleanClanId = String(clanId).trim();
    if (!/^\d+$/.test(cleanClanId)) throw httpError('ID CLB không hợp lệ.');
    if (viewerMssv) {
      const member = await query('SELECT 1 FROM student_clans WHERE clan_id = $1 AND mssv = $2 LIMIT 1', [cleanClanId, normalizeMssv(viewerMssv)]);
      if (!member.rowCount) throw httpError('Bạn cần tham gia CLB để xem kho tài liệu.', 403);
    }
    const safeLimit = Math.trunc(Math.max(1, Math.min(100, Number(limit) || 50)));
    const safeOffset = Math.trunc(Math.max(0, Number(offset) || 0));
    const cleanType = type && type !== 'all' ? String(type).trim() : null;
    const cleanSearch = search && String(search).trim() ? String(search).trim().toLowerCase() : null;

    const sql = `
      WITH raw_docs AS (
        SELECT
          p.id AS post_id,
          p.title AS post_title,
          p.category,
          p.is_pinned,
          p.created_at AS post_created_at,
          p.is_anonymous,
          p.author_mssv,
          sc.role AS author_clan_role,
          crl.display_name AS author_role_label,
          crl.color AS author_role_color,
          (att.ord - 1) AS att_idx,
          COALESCE(NULLIF(att.item->>'type', ''), 'link') AS doc_type,
          COALESCE(NULLIF(att.item->>'title', ''), 'Tài liệu học tập') AS doc_title,
          att.item->>'url' AS doc_url,
          NULLIF(att.item->>'embed_url', '') AS embed_url,
          COALESCE(NULLIF(att.item->>'direct_url', ''), att.item->>'url') AS direct_url,
          NULLIF(att.item->>'download_url', '') AS download_url,
          CASE
            WHEN p.is_anonymous THEN 'Sinh viên giấu tên'
            ELSE COALESCE(NULLIF(s.full_name, ''), p.author_mssv)
          END AS author_display
        FROM community_posts p
        JOIN students s ON p.author_mssv = s.mssv
        LEFT JOIN student_clans sc ON sc.clan_id = ($1::text)::bigint AND sc.mssv = p.author_mssv
        LEFT JOIN clan_role_labels crl ON sc.clan_id = crl.clan_id AND sc.role = crl.role_key
        CROSS JOIN LATERAL jsonb_array_elements(p.attachments) WITH ORDINALITY AS att(item, ord)
        WHERE p.scope = 'clan'
          AND p.scope_id = $1::text
          AND p.deleted_at IS NULL
          AND jsonb_array_length(p.attachments) > 0
          AND jsonb_typeof(att.item) = 'object'
          AND COALESCE(att.item->>'url', '') <> ''
      ),
      stats AS (
        SELECT
          COUNT(*)::int AS total_files,
          COUNT(*) FILTER (WHERE doc_type = 'drive_folder')::int AS folders,
          COUNT(*) FILTER (WHERE doc_type = 'drive_file')::int AS files,
          COUNT(*) FILTER (WHERE doc_type IN ('drive_video', 'youtube'))::int AS videos,
          COUNT(*) FILTER (WHERE doc_type = 'link')::int AS links
        FROM raw_docs
      ),
      filtered AS (
        SELECT *
        FROM raw_docs
        WHERE ($2::text IS NULL OR ($2 = 'video' AND doc_type IN ('drive_video', 'youtube')) OR ($2 <> 'video' AND doc_type = $2))
          AND (
            $3::text IS NULL
            OR POSITION($3 IN LOWER(doc_title)) > 0
            OR POSITION($3 IN LOWER(COALESCE(post_title, ''))) > 0
            OR POSITION($3 IN LOWER(COALESCE(author_display, ''))) > 0
          )
      ),
      paged AS (
        SELECT *
        FROM filtered
        ORDER BY is_pinned DESC, post_created_at DESC, att_idx ASC
        LIMIT $4 OFFSET $5
      )
      SELECT
        (SELECT COUNT(*)::int FROM filtered) AS total,
        (SELECT row_to_json(stats) FROM stats) AS stats,
        COALESCE(
          (
            SELECT jsonb_agg(
              jsonb_build_object(
                'id', post_id::text || '_' || att_idx::text,
                'post_id', post_id::text,
                'post_title', post_title,
                'category', category,
                'type', doc_type,
                'title', doc_title,
                'url', doc_url,
                'embed_url', embed_url,
                'direct_url', direct_url,
                'download_url', download_url,
                'author_name', author_display,
                'author_mssv', CASE WHEN is_anonymous THEN NULL ELSE author_mssv END,
                'author_clan_role', CASE WHEN is_anonymous THEN NULL ELSE author_clan_role END,
                'author_role_label', CASE WHEN is_anonymous THEN NULL ELSE author_role_label END,
                'author_role_color', CASE WHEN is_anonymous THEN NULL ELSE author_role_color END,
                'created_at', post_created_at
              )
              ORDER BY is_pinned DESC, post_created_at DESC, att_idx ASC
            )
            FROM paged
          ),
          '[]'::jsonb
        ) AS documents;
    `;
    const result = await query(sql, [cleanClanId, cleanType, cleanSearch, safeLimit, safeOffset]);
    const row = result.rows[0] || {};
    const stats = row.stats || emptyStats;
    const documents = (Array.isArray(row.documents) ? row.documents : []).map((doc) => ({
      ...doc,
      created_at: doc.created_at ? new Date(doc.created_at) : null
    }));

    return {
      total: Number(row.total || 0),
      documents,
      stats: {
        total_files: Number(stats.total_files || 0),
        folders: Number(stats.folders || 0),
        files: Number(stats.files || 0),
        videos: Number(stats.videos || 0),
        links: Number(stats.links || 0)
      }
    };
  },

  /**
   * Thả tim (Like) hoặc Hủy thả tim (Unlike) bài viết - Cơ chế Toggle Like
   */
  async toggleLike(postId, mssv) {
    if (!isDatabaseConfigured()) throw new Error('Database chưa được cấu hình.');
    const cleanPostId = normalizePostId(postId);
    const cleanMssv = normalizeMssv(mssv);
    if (!cleanPostId || !cleanMssv) throw httpError('Post ID và MSSV là bắt buộc.');

    return transaction(async (client) => {
      // Khóa bài viết để hai thao tác like đồng thời không làm lệch bộ đếm.
      const postResult = await client.query(
        'SELECT like_count, scope, scope_id FROM community_posts WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
        [cleanPostId]
      );
      if (!postResult.rowCount) throw httpError('Không tìm thấy bài viết.', 404);

      if (!(await canAccessPost(postResult.rows[0], cleanMssv, client))) {
        throw httpError('Bạn không có quyền tương tác với bài viết này.', 403);
      }

      // Đảm bảo sinh viên tồn tại
      await client.query(`
        INSERT INTO students (mssv, full_name, is_active)
        VALUES ($1, '', FALSE)
        ON CONFLICT (mssv) DO NOTHING;
      `, [cleanMssv]);

      // Xoá trực tiếp để biết trạng thái like trước đó (bỏ 1 SELECT + 1 SELECT sau UPDATE)
      const deleted = await client.query(
        'DELETE FROM community_post_likes WHERE post_id = $1 AND mssv = $2 RETURNING 1',
        [cleanPostId, cleanMssv]
      );

      let liked = false;
      let updatedPost;
      if (deleted.rowCount > 0) {
        updatedPost = await client.query(
          'UPDATE community_posts SET like_count = GREATEST(0, like_count - 1), updated_at = NOW() WHERE id = $1 RETURNING like_count',
          [cleanPostId]
        );
        liked = false;
      } else {
        await client.query(
          'INSERT INTO community_post_likes (post_id, mssv) VALUES ($1, $2)',
          [cleanPostId, cleanMssv]
        );
        updatedPost = await client.query(
          'UPDATE community_posts SET like_count = like_count + 1, updated_at = NOW() WHERE id = $1 RETURNING like_count',
          [cleanPostId]
        );
        liked = true;
      }

      return {
        liked,
        like_count: Number(updatedPost.rows[0]?.like_count || 0)
      };
    });
  },

  /**
   * Thêm bình luận vào bài viết với tối đa hai cấp hiển thị.
   * Trả lời một reply vẫn được gắn vào bình luận gốc của thread.
   */
  async addComment({ postId, authorMssv, content, parentId = null, isAnonymous = false, attachments = [] }) {
    if (!isDatabaseConfigured()) throw new Error('Database chưa được cấu hình.');
    const cleanPostId = normalizePostId(postId);
    const cleanParentId = parentId ? normalizePostId(parentId) : null;
    const cleanMssv = normalizeMssv(authorMssv);
    const cleanContent = String(content || '').trim();
    const cleanAttachments = parseCommentAttachments(attachments);

    if (!cleanPostId || !cleanMssv) throw httpError('Post ID và tác giả là bắt buộc.');
    if (parentId && !cleanParentId) throw httpError('Bình luận cha không hợp lệ.');
    if (!cleanContent && cleanAttachments.length === 0) throw httpError('Nội dung bình luận hoặc ảnh không được để trống.');
    if (cleanContent.length > MAX_COMMENT_LENGTH) throw httpError(`Bình luận không được vượt quá ${MAX_COMMENT_LENGTH} ký tự.`);

    const createdComment = await transaction(async (client) => {
      let resolvedParentId = cleanParentId;
      const postResult = await client.query(
        'SELECT id, scope, scope_id FROM community_posts WHERE id = $1 AND deleted_at IS NULL FOR UPDATE',
        [cleanPostId]
      );
      if (!postResult.rowCount) throw httpError('Không tìm thấy bài viết.', 404);

      if (!(await canAccessPost(postResult.rows[0], cleanMssv, client))) {
        throw httpError('Bạn không có quyền bình luận bài viết này.', 403);
      }

      if (cleanParentId) {
        const parentResult = await client.query(
          'SELECT id, parent_id, deleted_at FROM community_post_comments WHERE id = $1 AND post_id = $2',
          [cleanParentId, cleanPostId]
        );
        if (!parentResult.rowCount) {
          throw httpError('Bình luận cha không tồn tại trong bài viết này.');
        }
        if (parentResult.rows[0].deleted_at) {
          throw httpError('Không thể trả lời bình luận đã bị xoá.');
        }
        // Nếu người dùng bấm trả lời một reply cấp 2, đưa bình luận mới về
        // cùng bình luận gốc để thread luôn phẳng như Facebook.
        if (parentResult.rows[0].parent_id) {
          const rootResult = await client.query(
            'SELECT id, deleted_at FROM community_post_comments WHERE id = $1 AND post_id = $2',
            [parentResult.rows[0].parent_id, cleanPostId]
          );
          if (!rootResult.rowCount || rootResult.rows[0].deleted_at) {
            throw httpError('Bình luận gốc không còn tồn tại.');
          }
          resolvedParentId = String(rootResult.rows[0].id);
        }
      }

      // Đảm bảo sinh viên tồn tại
      await client.query(`
        INSERT INTO students (mssv, full_name, is_active)
        VALUES ($1, '', FALSE)
        ON CONFLICT (mssv) DO NOTHING;
      `, [cleanMssv]);

      const insertSql = `
        INSERT INTO community_post_comments (post_id, author_mssv, parent_id, content, is_anonymous, attachments)
        VALUES ($1, $2, $3, $4, $5, $6::jsonb)
        RETURNING *;
      `;
      const result = await client.query(insertSql, [
        cleanPostId,
        cleanMssv,
        resolvedParentId,
        cleanContent,
        normalizeBoolean(isAnonymous),
        JSON.stringify(cleanAttachments)
      ]);

      const updatedCount = await client.query(
        'UPDATE community_posts SET comment_count = comment_count + 1, updated_at = NOW() WHERE id = $1 RETURNING comment_count',
        [cleanPostId]
      );

      return {
        row: result.rows[0],
        comment_count: Number(updatedCount.rows[0]?.comment_count || 0)
      };
    });
    const safeComment = await this.getCommentById(createdComment.row.id, cleanMssv);
    return {
      ...safeComment,
      comment_count: createdComment.comment_count
    };
  },

  async editComment({ postId, commentId, requesterMssv, content, attachments }) {
    if (!isDatabaseConfigured()) throw new Error('Database chưa được cấu hình.');
    const cleanPostId = normalizePostId(postId);
    const cleanCommentId = normalizePostId(commentId);
    const cleanRequester = normalizeMssv(requesterMssv);
    const cleanContent = content === undefined ? null : String(content || '').trim();
    const parsedAttachments = attachments === undefined ? null : parseCommentAttachments(attachments);
    if (!cleanPostId || !cleanCommentId || !cleanRequester) throw httpError('Thông tin bình luận không hợp lệ.');
    if (cleanContent === null && parsedAttachments === null) throw httpError('Không có nội dung cập nhật.');
    if (cleanContent !== null && !cleanContent && !parsedAttachments?.length) {
      throw httpError('Nội dung bình luận không được để trống.');
    }
    if (cleanContent !== null && cleanContent.length > MAX_COMMENT_LENGTH) {
      throw httpError(`Bình luận không được vượt quá ${MAX_COMMENT_LENGTH} ký tự.`);
    }

    const post = await query(
      'SELECT scope, scope_id FROM community_posts WHERE id = $1 AND deleted_at IS NULL',
      [cleanPostId]
    );
    if (!post.rowCount) throw httpError('Không tìm thấy bài viết.', 404);
    if (!(await canAccessPost(post.rows[0], cleanRequester))) {
      throw httpError('Bạn không có quyền sửa bình luận trong bài viết này.', 403);
    }

    const previous = parsedAttachments !== null
      ? await query(
          'SELECT attachments FROM community_post_comments WHERE id = $1 AND post_id = $2 AND author_mssv = $3 AND deleted_at IS NULL',
          [cleanCommentId, cleanPostId, cleanRequester]
        )
      : null;

    const result = await query(`
      UPDATE community_post_comments
      SET content = COALESCE($3, content),
          attachments = COALESCE($5::jsonb, attachments),
          edited_at = NOW(), updated_at = NOW()
      WHERE id = $1 AND post_id = $2 AND author_mssv = $4 AND deleted_at IS NULL
      RETURNING id;
    `, [
      cleanCommentId,
      cleanPostId,
      cleanContent,
      cleanRequester,
      parsedAttachments ? JSON.stringify(parsedAttachments) : null
    ]);
    if (!result.rowCount) throw httpError('Không tìm thấy bình luận hoặc bạn không có quyền sửa.', 403);
    if (parsedAttachments) {
      await deleteRemovedImageObjects(previous?.rows?.[0]?.attachments, parsedAttachments, 'comments/');
    }
    return this.getCommentById(cleanCommentId, cleanRequester);
  },

  async deleteComment({ postId, commentId, requesterMssv, reason = 'user_request' }) {
    if (!isDatabaseConfigured()) throw new Error('Database chưa được cấu hình.');
    const cleanPostId = normalizePostId(postId);
    const cleanCommentId = normalizePostId(commentId);
    const cleanRequester = normalizeMssv(requesterMssv);
    if (!cleanPostId || !cleanCommentId || !cleanRequester) throw httpError('Thông tin xóa bình luận không hợp lệ.');

    return transaction(async (client) => {
      const result = await client.query(`
        SELECT c.id, c.author_mssv, c.deleted_at,
               p.author_mssv AS post_author_mssv, p.scope, p.scope_id,
               p.comment_count
        FROM community_post_comments c
        JOIN community_posts p ON p.id = c.post_id
        WHERE c.id = $1 AND c.post_id = $2 AND p.deleted_at IS NULL
        FOR UPDATE;
      `, [cleanCommentId, cleanPostId]);
      if (!result.rowCount) throw httpError('Không tìm thấy bình luận.', 404);
      const row = result.rows[0];
      if (!(await canAccessPost(row, cleanRequester, client))) {
        throw httpError('Bạn không có quyền thao tác bình luận trong bài viết này.', 403);
      }

      let canDelete = row.author_mssv === cleanRequester || row.post_author_mssv === cleanRequester;
      if (!canDelete && row.scope === 'clan' && /^\d+$/.test(String(row.scope_id || ''))) {
        canDelete = await PermissionService.canInClan(cleanRequester, row.scope_id, 'clan:comment_delete_any');
      }
      if (!canDelete) throw httpError('Bạn không có quyền xóa bình luận này.', 403);

      let deletedCount = 0;
      let nextCommentCount = Number(row.comment_count || 0);
      if (!row.deleted_at) {
        const deletedComments = await client.query(`
          WITH RECURSIVE comment_tree AS (
            SELECT id
            FROM community_post_comments
            WHERE id = $1 AND post_id = $2

            UNION

            SELECT child.id
            FROM community_post_comments child
            JOIN comment_tree parent ON child.parent_id = parent.id
            WHERE child.post_id = $2
          )
          UPDATE community_post_comments AS comment
          SET deleted_at = NOW(), deleted_by_mssv = $3, delete_reason = $4, updated_at = NOW()
          WHERE comment.id IN (SELECT id FROM comment_tree)
            AND comment.deleted_at IS NULL
          RETURNING comment.id;
        `, [cleanCommentId, cleanPostId, cleanRequester, String(reason || 'user_request').slice(0, 200)]);
        deletedCount = deletedComments.rowCount;
        const count = await client.query(`
          UPDATE community_posts
          SET comment_count = GREATEST(0, comment_count - $2), updated_at = NOW()
          WHERE id = $1
          RETURNING comment_count;
        `, [cleanPostId, deletedCount]);
        nextCommentCount = Number(count.rows[0]?.comment_count || 0);
      }
      return {
        deleted: true,
        id: cleanCommentId,
        post_id: cleanPostId,
        deleted_count: deletedCount,
        comment_count: nextCommentCount
      };
    });
  },

  async getCommentById(commentId, viewerMssv = null) {
    const cleanCommentId = normalizePostId(commentId);
    if (!cleanCommentId || !isDatabaseConfigured()) return null;
    const result = await query(`
      SELECT c.id, c.post_id, c.parent_id, c.content, c.attachments, c.is_anonymous,
             c.created_at, c.updated_at, c.deleted_at, c.edited_at,
             c.author_mssv AS raw_author_mssv, s.full_name AS raw_author_name,
             p.scope, p.scope_id, p.author_mssv AS post_author_mssv
      FROM community_post_comments c
      JOIN students s ON s.mssv = c.author_mssv
      JOIN community_posts p ON p.id = c.post_id
      WHERE c.id = $1 AND p.deleted_at IS NULL;
    `, [cleanCommentId]);
    if (!result.rowCount) return null;
    const row = result.rows[0];
    const cleanViewer = viewerMssv ? normalizeMssv(viewerMssv) : null;
    if (!(await canAccessPost(row, cleanViewer))) return null;
    let canModerate = cleanViewer && row.post_author_mssv === cleanViewer;
    if (!canModerate && cleanViewer && row.scope === 'clan') {
      canModerate = await PermissionService.canInClan(cleanViewer, row.scope_id, 'clan:comment_delete_any');
    }
    if (!canModerate && cleanViewer) {
      canModerate = await PermissionService.can(cleanViewer, 'community:comment_delete_any');
    }
    const mapped = mapCommentRow(row, cleanViewer, { canModerate });
    const [enriched, withMentions] = await Promise.all([
      enrichCommunityIdentities([mapped]),
      attachMentionsToComments([{ id: mapped.id }])
    ]);
    if (!enriched[0]) return null;
    return {
      ...enriched[0],
      mentions: withMentions[0]?.mentions || []
    };
  },

  /**
   * Lấy danh sách bình luận của bài viết
   */
  async getComments(postId, viewerMssv = null) {
    const cleanPostId = normalizePostId(postId);
    if (!cleanPostId || !isDatabaseConfigured()) return [];
    const cleanViewerMssv = viewerMssv ? normalizeMssv(viewerMssv) : null;

    const sql = `
      SELECT 
        c.id,
        c.post_id,
        c.parent_id,
        c.content,
        c.attachments,
        c.is_anonymous,
        c.created_at,
        c.updated_at,
        c.deleted_at,
        c.edited_at,
        s.full_name AS raw_author_name,
        c.author_mssv AS raw_author_mssv,
        p.scope,
        p.scope_id,
        p.author_mssv AS post_author_mssv
      FROM community_post_comments c
      JOIN students s ON c.author_mssv = s.mssv
      JOIN community_posts p ON p.id = c.post_id
      WHERE c.post_id = $1 AND p.deleted_at IS NULL AND c.deleted_at IS NULL
      ORDER BY c.created_at ASC;
    `;
    const result = await query(sql, [cleanPostId]);

    if (!result.rows.length) return [];
    if (!(await canAccessPost(result.rows[0], cleanViewerMssv))) return [];
    let canModerate = Boolean(cleanViewerMssv && result.rows[0].post_author_mssv === cleanViewerMssv);
    if (!canModerate && cleanViewerMssv && result.rows[0].scope === 'clan') {
      canModerate = await PermissionService.canInClan(cleanViewerMssv, result.rows[0].scope_id, 'clan:comment_delete_any');
    }
    if (!canModerate && cleanViewerMssv) {
      canModerate = await PermissionService.can(cleanViewerMssv, 'community:comment_delete_any');
    }
    const comments = result.rows.map((row) => mapCommentRow(row, cleanViewerMssv, { canModerate }));
    const [enriched, withMentions] = await Promise.all([
      enrichCommunityIdentities(comments),
      attachMentionsToComments(comments.map((c) => ({ id: c.id })))
    ]);
    return enriched.map((comment, idx) => ({
      ...comment,
      mentions: withMentions[idx]?.mentions || []
    }));
  }
};
