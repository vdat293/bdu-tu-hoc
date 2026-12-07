/**
 * Chuẩn hóa dữ liệu sinh viên + Bảng màu Bright Editorial Prestige (Trắng ngà / Ivory-Pearl
 * kết hợp mực than #111827, ánh kim BDU và biểu trưng Logo BDU 3D thống nhất).
 */

import { getIdentityPhoto } from '../../components/identity/Identity.jsx';
import { getCourseResult, getSemesters, latestSummary } from '../gpa/grades.js';

export const BDU_LOGO_URL = '/assets/images/logo-hao-quang-transparent.png';
export const BDU_BANNER_URL = '/assets/images/logo-bdu-eng.png';

const PROFILE_RECORD_KEYS = ['ds_thong_tin_sinh_vien', 'thong_tin_sinh_vien', 'student', 'sinh_vien'];
const PROFILE_FIELD_KEYS = new Set([
  'ho_ten', 'ho_va_ten', 'ten_day_du', 'ten_sinh_vien', 'name',
  'ma_sinh_vien', 'ma_sv', 'mssv', 'lop', 'ten_lop', 'ma_lop',
  'nganh', 'ten_nganh', 'khoa', 'ten_khoa', 'nien_khoa', 'student_image'
]);

/**
 * Bảng màu sáng cao cấp (Porcelain Ivory & Metallic Accents) để Banner chính thống
 * BDU (đỏ - vàng kim), ảnh thẻ sinh viên và nét chữ ký tay nổi bật sắc nét.
 */
export const ACHIEVEMENT_TIER_THEMES = Object.freeze({
  excellent: {
    id: 'excellent',
    label: 'Xuất sắc',
    emblemSubtitle: 'SINH VIÊN XUẤT SẮC',
    motto: 'Đỉnh cao học thuật',
    bgLight: '#FDFBF5',
    bgMid: '#F5EFE0',
    bgEdge: '#EBE0C9',
    bgGlow: 'rgba(217, 119, 6, 0.24)',
    inkPrimary: '#111827',
    inkSecondary: '#4B5563',
    accent: '#B45309',
    accent2: '#D97706',
    accentSoft: '#FEF3C7',
    accentRich: '#92400E',
    accentRgb: [217, 119, 6],
    secondaryRgb: [180, 83, 9],
    pillBgStart: '#FDE047',
    pillBgEnd: '#D97706',
    pillInk: '#1F1202',
    borderRgba: 'rgba(180, 120, 24, 0.42)',
    crestTint: 'rgba(217, 119, 6, 0.14)',
    surfaceBg: 'rgba(255, 255, 255, 0.84)',
    surfaceStrong: 'rgba(255, 255, 255, 0.94)'
  },
  good: {
    id: 'good',
    label: 'Giỏi',
    emblemSubtitle: 'SINH VIÊN GIỎI',
    motto: 'Phong độ ấn tượng',
    bgLight: '#F8FCF9',
    bgMid: '#ECF7F1',
    bgEdge: '#DCEEE4',
    bgGlow: 'rgba(5, 150, 105, 0.22)',
    inkPrimary: '#0F172A',
    inkSecondary: '#475569',
    accent: '#047857',
    accent2: '#059669',
    accentSoft: '#D1FAE5',
    accentRich: '#065F46',
    accentRgb: [5, 150, 105],
    secondaryRgb: [217, 119, 6],
    pillBgStart: '#34D399',
    pillBgEnd: '#047857',
    pillInk: '#FFFFFF',
    borderRgba: 'rgba(5, 150, 105, 0.38)',
    crestTint: 'rgba(16, 185, 129, 0.14)',
    surfaceBg: 'rgba(255, 255, 255, 0.86)',
    surfaceStrong: 'rgba(255, 255, 255, 0.95)'
  },
  fair: {
    id: 'fair',
    label: 'Khá',
    emblemSubtitle: 'SINH VIÊN TỐT',
    motto: 'Vững vàng tiến bước',
    bgLight: '#F8FAFF',
    bgMid: '#EDF3FF',
    bgEdge: '#DCE7FB',
    bgGlow: 'rgba(29, 78, 216, 0.22)',
    inkPrimary: '#0F172A',
    inkSecondary: '#475569',
    accent: '#1D4ED8',
    accent2: '#2563EB',
    accentSoft: '#DBEAFE',
    accentRich: '#1E3A8A',
    accentRgb: [37, 99, 235],
    secondaryRgb: [217, 119, 6],
    pillBgStart: '#3B82F6',
    pillBgEnd: '#1D4ED8',
    pillInk: '#FFFFFF',
    borderRgba: 'rgba(37, 99, 235, 0.36)',
    crestTint: 'rgba(37, 99, 235, 0.14)',
    surfaceBg: 'rgba(255, 255, 255, 0.86)',
    surfaceStrong: 'rgba(255, 255, 255, 0.95)'
  },
  average: {
    id: 'average',
    label: 'Trung bình',
    emblemSubtitle: 'SINH VIÊN TỐT',
    motto: 'Bền bỉ chinh phục',
    bgLight: '#FCFBF8',
    bgMid: '#F3EEE4',
    bgEdge: '#E7DEC9',
    bgGlow: 'rgba(146, 64, 14, 0.2)',
    inkPrimary: '#1C1917',
    inkSecondary: '#57534E',
    accent: '#92400E',
    accent2: '#B45309',
    accentSoft: '#FEF3C7',
    accentRich: '#78350F',
    accentRgb: [180, 83, 9],
    secondaryRgb: [120, 53, 15],
    pillBgStart: '#FBBF24',
    pillBgEnd: '#B45309',
    pillInk: '#1F1202',
    borderRgba: 'rgba(180, 83, 9, 0.36)',
    crestTint: 'rgba(180, 83, 9, 0.13)',
    surfaceBg: 'rgba(255, 255, 255, 0.85)',
    surfaceStrong: 'rgba(255, 255, 255, 0.94)'
  }
});

function parseNumeric(value) {
  if (value === undefined || value === null) return null;
  const str = String(value).trim();
  if (!str || str === '--' || str === '---') return null;
  const num = Number.parseFloat(str.replace(',', '.'));
  return Number.isFinite(num) ? Math.round(num * 100) / 100 : null;
}

export function resolveAchievementTier({ gpa4, gpa10 } = {}) {
  const s4 = parseNumeric(gpa4);
  const s10 = parseNumeric(gpa10);
  if (s4 !== null && s4 > 0) {
    if (s4 >= 3.6) return 'excellent';
    if (s4 >= 3.2) return 'good';
    if (s4 >= 2.5) return 'fair';
    return 'average';
  }
  if (s10 !== null && s10 > 0) {
    if (s10 >= 9.0) return 'excellent';
    if (s10 >= 8.0) return 'good';
    if (s10 >= 6.5) return 'fair';
    return 'average';
  }
  return 'fair';
}

export function getTierTheme(tier) {
  return ACHIEVEMENT_TIER_THEMES[tier] || ACHIEVEMENT_TIER_THEMES.fair;
}

/**
 * Danh hiệu hiển thị dưới ảnh đại diện:
 *  - Xuất sắc -> "Sinh viên Xuất sắc"
 *  - Giỏi     -> "Sinh viên Giỏi"
 *  - Còn lại  -> "Sinh viên Tốt"
 */
export function resolveStudentHonorTitle({ tier, classification } = {}) {
  const cls = String(classification || '').trim().toLowerCase();
  if (tier === 'excellent' || cls.includes('xuất sắc')) return 'SINH VIÊN XUẤT SẮC';
  if (tier === 'good' || cls.includes('giỏi')) return 'SINH VIÊN GIỎI';
  return 'SINH VIÊN TỐT';
}

function parseMaybeJson(value) {
  if (typeof value !== 'string') return value;
  const raw = value.trim();
  if (!raw || (!raw.startsWith('{') && !raw.startsWith('['))) return value;
  try { return JSON.parse(raw); } catch { return value; }
}

export function extractProfileRecord(response) {
  const queue = [parseMaybeJson(response)];
  const seen = new Set();

  while (queue.length) {
    const current = parseMaybeJson(queue.shift());
    if (!current || (typeof current !== 'object' && !Array.isArray(current))) continue;
    if (seen.has(current)) continue;
    seen.add(current);

    if (Array.isArray(current)) {
      queue.push(...current);
      continue;
    }

    const nested = [];
    for (const key of PROFILE_RECORD_KEYS) {
      if (key in current) nested.push(current[key]);
    }
    if ('data' in current) nested.push(current.data);
    if (nested.length) {
      queue.unshift(...nested);
      continue;
    }

    const keys = Object.keys(current);
    if (keys.some((k) => PROFILE_FIELD_KEYS.has(k))) return current;
  }

  return {};
}

function pickField(obj, keys, fallback = '') {
  for (const key of keys) {
    const val = obj?.[key];
    if (val !== undefined && val !== null && String(val).trim() !== '' && String(val).trim() !== '---') {
      return String(val).trim();
    }
  }
  return fallback;
}

const SHORT_CLASS_CODE_RE = /^[A-Z0-9._-]{3,16}$/i;

/**
 * Ưu tiên tuyệt đối mã lớp ngắn chuẩn của BDU (vd: `27TH03`, `26DT01`) từ
 * `lop` / `ma_lop` / `student_class_code` / `rankingData`, tránh lấy nhầm
 * `ten_lop` dài dạng "Đại học chính quy - Công nghệ thông tin...".
 */
export function resolveStudentClassCode(record = {}, rankingData = null) {
  const candidates = [
    record.lop,
    record.ma_lop,
    record.lop_hanh_chinh,
    record.student_class_code,
    record.ranking_class_code,
    record.class_code,
    rankingData?.ma_lop,
    rankingData?.class_code,
    rankingData?.sinh_vien?.ma_lop,
    rankingData?.sinh_vien?.lop,
    rankingData?.sinh_vien?.class_code,
    record.ten_lop_hanh_chinh,
    record.ten_lop
  ]
    .map((v) => String(v ?? '').trim())
    .filter((v) => v && v !== '--' && v !== '---');

  // Vòng 1: ưu tiên giá trị đúng dạng mã lớp (vd 27TH03)
  const shortCode = candidates.find((v) => SHORT_CLASS_CODE_RE.test(v));
  if (shortCode) return shortCode.toUpperCase();

  // Vòng 2: thử trích mã lớp (vd "27TH03") nếu nằm lẫn trong chuỗi dài
  for (const val of candidates) {
    const embedded = val.match(/\b(\d{2}[A-Z]{2,5}\d{1,3})\b/i);
    if (embedded) return embedded[1].toUpperCase();
  }

  // Vòng 3: bỏ qua mô tả bậc hệ ("Đại học chính quy...") nếu có ứng viên khác gọn hơn
  const nonProgram = candidates.find((v) => !/^đại học|^cao đẳng|^liên thông/i.test(v));
  return nonProgram || candidates[0] || '';
}

function normalizeCohortDisplayValue(raw) {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return '';
  const match = cleaned.match(/^(?:kh[oó]a\s*)?k?(\d{1,2})$/i);
  if (match) return match[1];
  return cleaned;
}

function deriveCohortLabel({ rawCohort, className, mssv }) {
  if (rawCohort) {
    const match = String(rawCohort).trim().match(/^(?:kh[oó]a\s*)?k?(\d{1,2})$/i);
    if (match) return match[1];
  }
  const classMatch = String(className || '').match(/^(\d{2})/);
  if (classMatch) return classMatch[1];
  const mssvMatch = String(mssv || '').match(/^(\d{2})/);
  if (mssvMatch) return String(Number(mssvMatch[1]) + 3);
  return normalizeCohortDisplayValue(rawCohort);
}

function deriveAcademicYears({ rawCohort, mssv }) {
  if (/\d{4}\s*[-–]\s*\d{4}/.test(String(rawCohort || ''))) {
    return String(rawCohort).replace(/\s*[-–]\s*/, '–');
  }
  const mssvMatch = String(mssv || '').match(/^(\d{2})/);
  if (mssvMatch) {
    const startYear = 2000 + Number(mssvMatch[1]);
    return `${startYear}–${startYear + 4}`;
  }
  return 'BDU PORTAL';
}

export function getInitials(name) {
  const parts = String(name || 'SV').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'SV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function formatHighlightRank(rankingData) {
  const candidates = [
    rankingData?.xep_hang_noi_bat?.tong_hop,
    rankingData?.xep_hang_noi_bat?.gpa_tich_luy,
    rankingData?.xep_hang_noi_bat?.tin_chi_tich_luy
  ];
  for (const rank of candidates) {
    const pos = Number(rank?.hang);
    const total = Number(rank?.tong_sinh_vien);
    if (Number.isInteger(pos) && pos >= 1 && Number.isInteger(total) && total >= 1) {
      const scope = String(rank?.pham_vi || 'Toàn trường').trim();
      const pct = Math.max(1, Math.ceil((pos / total) * 100));
      return {
        label: `#${pos} ${scope}`,
        topCaption: pct <= 25 ? `Top ${pct}% ${scope}` : `${pos}/${total} ${scope}`
      };
    }
  }
  return { label: '', topCaption: '' };
}

/**
 * Chuyển URL CDN R2 (`https://.../avatars/<mssv>/<file>`) sang đường dẫn proxy
 * same-origin (`/media/r2/avatars/...`) để Canvas 2D / WebGL / xuất PNG & Video
 * trong môi trường production không bị lỗi CORS hoặc taint canvas.
 */
export function deriveSameOriginAvatarProxyUrl(url) {
  const raw = String(url || '').trim();
  if (!raw || raw.startsWith('data:') || raw.startsWith('blob:')) return '';
  if (/^\/media\/r2\/avatars\/[A-Za-z0-9][A-Za-z0-9._/-]*$/i.test(raw)) return raw;
  if (!/^https?:\/\//i.test(raw)) return '';
  try {
    const parsed = new URL(raw);
    if (/(?:^|\.)sv\.bdu\.edu\.vn$/i.test(parsed.hostname)) return '';
    const match = parsed.pathname.match(/\/(avatars\/[A-Za-z0-9][A-Za-z0-9._/-]*)$/);
    if (!match || match[1].includes('..')) return '';
    return `/media/r2/${match[1]}`;
  } catch {
    return '';
  }
}

/**
 * Gộp toàn bộ nguồn dữ liệu học vụ BDU của sinh viên thành `AchievementProfile` thống nhất.
 */
export function buildAchievementProfile({
  user = null,
  profileResponse = null,
  gradesResponse = null,
  rankingData = null,
  presentation = null
} = {}) {
  const record = { ...(presentation || {}), ...extractProfileRecord(profileResponse) };
  const semesters = getSemesters(gradesResponse);
  const summary = latestSummary(semesters);

  let passedCourses = 0;
  for (const sem of semesters) {
    for (const course of sem.ds_diem_mon_hoc || []) {
      if (getCourseResult(course).status === 'passed') passedCourses += 1;
    }
  }

  const fullName = pickField(
    record,
    ['ho_ten', 'ho_va_ten', 'ten_day_du', 'ten_sinh_vien', 'full_name', 'name'],
    user?.name || 'Sinh viên BDU'
  );
  const mssv = pickField(
    record,
    ['ma_sinh_vien', 'ma_sv', 'mssv', 'userName', 'username'],
    user?.mssv || ''
  ).toUpperCase();
  const rawCohort = pickField(record, ['nien_khoa', 'ten_nien_khoa', 'khoa_hoc', 'nien_khoa_dao_tao', 'student_cohort']);
  const faculty = pickField(record, ['ten_khoa', 'ten_khoa_quan_ly', 'khoa', 'khoa_quan_ly', 'faculty_name', 'student_faculty_code']);
  const major = pickField(record, ['ten_chuyen_nganh', 'ten_nganh', 'ten_nganh_dao_tao', 'nganh_dao_tao', 'nganh', 'major_name']);
  const className = resolveStudentClassCode(record, rankingData);

  const cohort = deriveCohortLabel({ rawCohort, className, mssv });
  const academicYears = deriveAcademicYears({ rawCohort, mssv });

  const gpa4 = parseNumeric(summary.gpa4);
  const gpa10 = parseNumeric(summary.gpa10);
  const credits = Number.isFinite(Number(summary.credits)) ? Number(summary.credits) : 0;
  const tier = resolveAchievementTier({ gpa4, gpa10 });
  const theme = getTierTheme(tier);
  const classification = summary.rank && summary.rank !== 'Chưa xếp loại'
    ? summary.rank
    : theme.label;

  const rankInfo = formatHighlightRank(rankingData);

  // Đồng bộ tuyệt đối với ảnh đại diện người dùng tự upload (cả dev và prod):
  // 1) Ưu tiên đường dẫn proxy same-origin (`/media/r2/avatars/...`) để Canvas 2D/WebGL
  //    và xuất PNG/Video không bao giờ bị lỗi CORS với CDN R2 trên production.
  // 2) Tiếp đến URL ảnh tự upload trực tiếp (presentation.avatar_url / identityPhoto).
  // 3) Cuối cùng mới fallback về ảnh thẻ từ cổng BDU (student_image).
  const identityPhoto = getIdentityPhoto(user, presentation);
  const uploadedProxyUrl = presentation?.avatar_proxy_url
    || deriveSameOriginAvatarProxyUrl(presentation?.avatar_url)
    || deriveSameOriginAvatarProxyUrl(identityPhoto);
  const avatarCandidates = [...new Set([
    uploadedProxyUrl,
    presentation?.avatar_source === 'override' ? presentation?.avatar_url : '',
    identityPhoto,
    presentation?.avatar_url,
    profileResponse?.student_image,
    record.student_image,
    record.hinh_anh,
    record.url_hinh_anh,
    record.anh_the,
    record.image,
    record.avatar_url,
    record.avatar
  ].filter(Boolean))];

  const selectedTitles = Array.isArray(presentation?.selected_titles)
    ? presentation.selected_titles.map((t) => t?.name || t?.label || '').filter(Boolean).slice(0, 2)
    : [];

  return {
    fullName,
    mssv,
    initials: getInitials(fullName),
    cohort,
    academicYears,
    faculty,
    major,
    className,
    gpa4,
    gpa10,
    credits,
    classification,
    tier,
    theme,
    rankLabel: rankInfo.label,
    rankTopCaption: rankInfo.topCaption,
    semestersCount: semesters.length,
    passedCourses,
    avatarUrl: avatarCandidates[0] || '',
    avatarCandidates,
    selectedTitles
  };
}

/** Chuyển attachment `achievement_card` từ Confession thành `AchievementProfile` để phát lại 3D 9:16. */
export function profileFromAchievementAttachment(card = {}, author = null) {
  const tier = ACHIEVEMENT_TIER_THEMES[card.tier]
    ? card.tier
    : resolveAchievementTier({ gpa4: card.gpa_4, gpa10: card.gpa_10 });
  const theme = getTierTheme(tier);
  const fullName = card.is_anonymous
    ? 'Sinh viên BDU ẩn danh'
    : (card.student_name || 'Sinh viên BDU');

  const rawAuthorPhoto = card.is_anonymous ? '' : (author?.photo_url || card.avatar_url || '');
  const avatarCandidates = card.is_anonymous
    ? []
    : [...new Set([
      author?.avatar_proxy_url || card.avatar_proxy_url || '',
      deriveSameOriginAvatarProxyUrl(rawAuthorPhoto),
      rawAuthorPhoto
    ].filter(Boolean))];

  const rankLabel = String(card.rank_label || '').trim();
  const authorMatchesRank = Boolean(
    rankLabel
    && !card.is_anonymous
    && author?.highlight_rank_top_caption
    && (!author?.highlight_rank_label || author.highlight_rank_label.trim().toLowerCase() === rankLabel.toLowerCase())
  );
  const rankTopCaption = String(card.rank_top_caption || '').trim()
    || (authorMatchesRank ? String(author.highlight_rank_top_caption).trim() : '')
    || (rankLabel ? 'Bảng xếp hạng BDU' : '');

  return {
    fullName,
    mssv: card.is_anonymous ? '' : (card.mssv || ''),
    initials: card.is_anonymous ? 'SV' : getInitials(fullName),
    cohort: normalizeCohortDisplayValue(card.cohort),
    academicYears: card.academic_years || 'BDU PORTAL',
    faculty: card.faculty || '',
    major: card.major || '',
    className: card.is_anonymous ? '' : (card.class_name || ''),
    gpa4: parseNumeric(card.gpa_4),
    gpa10: parseNumeric(card.gpa_10),
    credits: Number.isFinite(Number(card.credits)) ? Number(card.credits) : 0,
    classification: card.classification || theme.label,
    tier,
    theme,
    rankLabel,
    rankTopCaption,
    semestersCount: Number(card.semesters_count) || 0,
    passedCourses: Number(card.passed_courses) || 0,
    avatarUrl: avatarCandidates[0] || '',
    avatarCandidates,
    selectedTitles: [],
    isAnonymous: Boolean(card.is_anonymous)
  };
}

/** Tạo payload `achievement_card` để gửi kèm bài đăng BDU Confession. */
export function buildAchievementCardPayload(profile, signature = null, { isAnonymous = false, displayOptions = {} } = {}) {
  const showMssv = displayOptions.showMssv !== false;
  const showRank = displayOptions.showRank !== false;

  return {
    type: 'achievement_card',
    is_anonymous: Boolean(isAnonymous),
    student_name: isAnonymous ? 'Sinh viên BDU ẩn danh' : profile.fullName,
    mssv: isAnonymous || !showMssv ? '' : profile.mssv,
    cohort: profile.cohort || '',
    faculty: profile.faculty || '',
    major: profile.major || '',
    class_name: isAnonymous ? '' : (profile.className || ''),
    academic_years: profile.academicYears || '',
    gpa_4: profile.gpa4,
    gpa_10: profile.gpa10,
    credits: profile.credits,
    classification: profile.classification,
    rank_label: showRank ? (profile.rankLabel || '') : '',
    rank_top_caption: showRank ? (profile.rankTopCaption || '') : '',
    semesters_count: profile.semestersCount || null,
    passed_courses: profile.passedCourses || null,
    tier: profile.tier,
    signature: isAnonymous ? null : (signature || null)
  };
}
