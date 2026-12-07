import { isDatabaseConfigured, query, withAdvisoryLock } from '../db/database.js';

const SYNC_LOCK_ID = 2_030_036_021;
const MIN_CLASS_COHORT = 25;
const DEFAULT_LATEST_COHORT = 29;
const SUPPORTED_FACULTIES = new Set(['TH', 'DT']);
const STALE_RUN_HOURS = 6;
const DEFAULT_RETENTION_RUNS = 3;

/**
 * 5 nguồn ranking đọc thẳng từ kho `odp_*` (Task 1), thay hẳn 5 lần gọi API ODP.
 * Giữ đúng tên cột mà tầng tính điểm phía sau đọc qua `rowValue(row, ...)`.
 *
 * `odp_bang_diem` KHÔNG có cột `ma_mon_hoc` (migration 059); `courseCode()` vốn đã
 * suy mã môn từ tiền tố `ma_nhom` (`INF0873_25262_01` → `INF0873`) nên dòng chi tiết
 * chỉ cần `ma_nhom`. Tín chỉ đạt lấy từ `odp_mon_hoc.tin_chi` vì `odp_bang_diem.tin_chi`
 * luôn NULL.
 */
const ODP_RANKING_SOURCES = {
  gpa: `
    SELECT mssv, nkhk, ma_lop, ten_sinh_vien, so_tin_chi_dat_hk,
           so_tin_chi_dat_tich_luy, dtb_hk_he_4, dtb_hk_he_10,
           dtb_tich_luy_he_4, dtb_tich_luy_he_10, xep_loai_hoc_ki
    FROM odp_tbhk
  `,
  profiles: `
    SELECT mssv, ten_day_du, ho_sv, ten_sv, ma_lop, ten_lop, ma_khoa, ten_khoa,
           ma_nganh, ma_chuyen_nganh, hien_dien, nk
    FROM odp_sinh_vien
  `,
  details: `
    SELECT mssv, nkhk, ma_nhom, ten_mon_hoc, diem_hp, diem_hp_4, diem_chu_hp,
           diem_chu_hp_4, dat_hp, tin_chi, lop, ma_khoa
    FROM odp_bang_diem
  `,
  courses: `
    SELECT ma_mon_hoc, ten_mon_hoc, tin_chi, ma_khoa, loai_mon
    FROM odp_mon_hoc
  `,
  timetable: `
    SELECT nkhk, ma_nhom, ma_mon_hoc, ma_giang_vien, tiet_bat_dau, so_tiet,
           ngay_hoc, danh_sach_sv
    FROM odp_thoi_khoa_bieu
  `
};

const EMPTY_WAREHOUSE_ERROR = 'Kho ODP (odp_tbhk, odp_sinh_vien) đang rỗng — chưa chạy ingest. '
  + 'Hãy đồng bộ kho ODP trước khi đồng bộ bảng xếp hạng.';

/** Đọc 5 nguồn ranking từ kho local (thay `fetchRows` gọi API ODP). */
async function readOdpRankingSources() {
  const [gpa, profiles, details, courses, timetable] = await Promise.all([
    query(ODP_RANKING_SOURCES.gpa),
    query(ODP_RANKING_SOURCES.profiles),
    query(ODP_RANKING_SOURCES.details),
    query(ODP_RANKING_SOURCES.courses),
    query(ODP_RANKING_SOURCES.timetable)
  ]);
  return {
    gpaRows: gpa.rows,
    profileRows: profiles.rows,
    detailRows: details.rows,
    courseRows: courses.rows,
    timetableRows: timetable.rows
  };
}

function studentKey(value) {
  return String(value ?? '').trim().toUpperCase();
}

function rowValue(row, ...aliases) {
  const lowered = Object.fromEntries(
    Object.entries(row || {}).map(([key, value]) => [key.toLowerCase(), value])
  );
  for (const alias of aliases) {
    const value = lowered[alias.toLowerCase()];
    if (value !== null && value !== undefined && value !== '') return value;
  }
  return null;
}

function toNumber(value) {
  if (value === null || value === undefined || typeof value === 'boolean') return null;
  const normalized = String(value).trim().replace(',', '.');
  if (!normalized) return null;
  const number = Number(normalized);
  return Number.isFinite(number) ? number : null;
}

function toInteger(value) {
  const number = toNumber(value);
  return number === null ? null : Math.trunc(number);
}

function compactNumber(value) {
  return Number.isInteger(value) ? value : Number(value.toFixed(2));
}

function cohortFromMssv(value) {
  const match = studentKey(value).match(/^(\d{2})\d{6}$/);
  return match ? Number(match[1]) + 3 : null;
}

function classCohort(value) {
  const match = String(value ?? '').trim().match(/^(\d{2})/);
  return match ? Number(match[1]) : null;
}

export function gpaLevel(value) {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) return null;
  const gpa = Number(value);
  if (gpa >= 3.6) return 'Xuất sắc';
  if (gpa >= 3.2) return 'Giỏi';
  if (gpa >= 2.5) return 'Khá';
  if (gpa >= 2.0) return 'Trung bình';
  return 'Yếu';
}

function courseCode(row) {
  const direct = studentKey(rowValue(row, 'ma_mon_hoc', 'ma_mon'));
  if (direct) return direct;
  const group = studentKey(rowValue(row, 'ma_nhom', 'nhom_to'));
  return group ? group.split('_', 1)[0] : '';
}

function passedCourse(row) {
  const result = rowValue(row, 'dat_hp', 'ket_qua');
  if (result !== null) {
    return new Set(['1', 'true', 'đạt', 'dat', 'pass', 'passed'])
      .has(String(result).trim().toLocaleLowerCase('vi'));
  }
  const letter = studentKey(rowValue(row, 'diem_chu_hp_4', 'diem_chu_hp', 'diem_tk_chu'));
  if (letter) return !new Set(['F', 'F+', 'I', 'X']).has(letter);
  const grade4 = toNumber(rowValue(row, 'diem_hp_4', 'diem_tk_so'));
  return grade4 !== null && grade4 >= 1;
}

function earnedCreditTotals(detailRows, courseRows) {
  const creditsByCourse = new Map();
  for (const row of courseRows) {
    const code = courseCode(row);
    const credits = toNumber(rowValue(row, 'tin_chi', 'so_tin_chi'));
    if (code && credits > 0) creditsByCourse.set(code, credits);
  }

  const passed = new Map();
  for (const row of detailRows) {
    const mssv = studentKey(rowValue(row, 'mssv', 'ma_sinh_vien'));
    const code = courseCode(row);
    if (!mssv || !code || !passedCourse(row)) continue;
    const credits = toNumber(rowValue(row, 'tin_chi', 'so_tin_chi')) ?? creditsByCourse.get(code);
    if (!credits || credits <= 0) continue;
    if (!passed.has(mssv)) passed.set(mssv, new Map());
    const courses = passed.get(mssv);
    courses.set(code, Math.max(courses.get(code) || 0, credits));
  }

  return new Map(
    [...passed].map(([mssv, courses]) => [
      mssv,
      compactNumber([...courses.values()].reduce((sum, value) => sum + value, 0))
    ])
  );
}

function instituteKey(profile) {
  const explicit = rowValue(profile, 'ma_vien', 'ten_vien', 'ma_don_vi', 'ten_don_vi');
  if (explicit !== null) return String(explicit).trim();
  const faculty = studentKey(rowValue(profile, 'ma_khoa'));
  if (SUPPORTED_FACULTIES.has(faculty)) return 'TH-DT';
  return faculty || null;
}

function profileIndex(profileRows) {
  const profiles = new Map();
  for (const row of profileRows) {
    const mssv = studentKey(rowValue(row, 'mssv', 'ma_sinh_vien', 'ma_sv'));
    if (!mssv) continue;
    const current = profiles.get(mssv);
    if (!current || (current.hien_dien !== 'Đang học' && row.hien_dien === 'Đang học')) {
      profiles.set(mssv, row);
    }
  }
  return profiles;
}

function normalizedStudent(gpaRow, profile, earnedCredits) {
  const rawCumulativeGpa = toNumber(rowValue(gpaRow, 'dtb_tich_luy_he_4'));
  const cumulativeGpa = rawCumulativeGpa === null ? null : Number(rawCumulativeGpa.toFixed(2));
  const sourceCredits = toNumber(rowValue(gpaRow, 'so_tin_chi_dat_tich_luy'));
  const cumulativeCredits = earnedCredits ?? sourceCredits;
  const mssv = studentKey(rowValue(gpaRow, 'mssv', 'ma_sinh_vien'));
  return {
    mssv,
    ho_ten: rowValue(gpaRow, 'ten_sinh_vien') || rowValue(profile, 'ten_day_du', 'ho_ten'),
    ma_lop: rowValue(gpaRow, 'ma_lop') || rowValue(profile, 'ma_lop'),
    ma_khoa: studentKey(rowValue(profile, 'ma_khoa')) || null,
    ma_vien: instituteKey(profile),
    khoa_hoc: cohortFromMssv(mssv),
    hien_dien: rowValue(profile, 'hien_dien'),
    nkhk: toInteger(rowValue(gpaRow, 'nkhk')),
    gpa_hoc_ky_he_4: toNumber(rowValue(gpaRow, 'dtb_hk_he_4')),
    gpa_tich_luy_he_4: cumulativeGpa,
    xep_loai_tich_luy: cumulativeGpa === null ? null : gpaLevel(cumulativeGpa),
    xep_loai_hoc_ky: rowValue(gpaRow, 'xep_loai_hoc_ki'),
    tin_chi_dat_hoc_ky: toInteger(rowValue(gpaRow, 'so_tin_chi_dat_hk')),
    tin_chi_dat_tich_luy: cumulativeCredits === null ? null : compactNumber(cumulativeCredits),
    nguon_tin_chi_tich_luy: earnedCredits === undefined ? 'gpa_tong_hop' : 'tong_mon_dat'
  };
}

function preferGpaRow(current, candidate) {
  if (!current) return candidate;
  const score = (row) => [
    toInteger(rowValue(row, 'so_tin_chi_dat_tich_luy')) ?? -1,
    toInteger(rowValue(row, 'so_tin_chi_dat_hk')) ?? -1
  ];
  const left = score(current);
  const right = score(candidate);
  return right[0] > left[0] || (right[0] === left[0] && right[1] > left[1])
    ? candidate
    : current;
}

function prepareRankingStudents(gpaRows, profileRows, targetNkhk, creditTotals) {
  const profiles = profileIndex(profileRows);
  const selected = new Map();
  for (const row of gpaRows) {
    const mssv = studentKey(rowValue(row, 'mssv', 'ma_sinh_vien'));
    const semester = toInteger(rowValue(row, 'nkhk', 'ma_nkhk'));
    if (!mssv || !profiles.has(mssv) || semester === null || semester > targetNkhk) continue;
    const current = selected.get(mssv);
    const currentSemester = current ? toInteger(rowValue(current, 'nkhk', 'ma_nkhk')) : null;
    if (!current || currentSemester === null || semester > currentSemester) {
      selected.set(mssv, row);
    } else if (semester === currentSemester) {
      selected.set(mssv, preferGpaRow(current, row));
    }
  }

  return [...profiles].map(([mssv, profile]) => normalizedStudent(
    selected.get(mssv) || { mssv, ma_lop: rowValue(profile, 'ma_lop'), nkhk: null },
    profile,
    creditTotals.get(mssv)
  ));
}

function recentActivity(gpaRows, detailRows, timetableRows, termCount = 3) {
  const studentsByTerm = new Map();
  const add = (term, mssv) => {
    if (term === null || !mssv) return;
    if (!studentsByTerm.has(term)) studentsByTerm.set(term, new Set());
    studentsByTerm.get(term).add(mssv);
  };

  for (const rows of [gpaRows, detailRows]) {
    for (const row of rows) {
      add(
        toInteger(rowValue(row, 'nkhk', 'ma_nkhk')),
        studentKey(rowValue(row, 'mssv', 'ma_sinh_vien'))
      );
    }
  }
  for (const row of timetableRows) {
    const term = toInteger(rowValue(row, 'nkhk', 'ma_nkhk'));
    const participants = String(row.danh_sach_sv || '').match(/\b\d{6,12}\b/g) || [];
    for (const mssv of participants) add(term, studentKey(mssv));
  }

  const terms = [...studentsByTerm]
    .filter(([, students]) => students.size > 0)
    .map(([term]) => term)
    .sort((a, b) => b - a)
    .slice(0, termCount)
    .sort((a, b) => a - b);
  if (!terms.length) {
    throw new Error(
      'Không xác định được học kỳ hoạt động từ kho ODP '
      + '(kiểm tra bảng odp_tbhk/odp_thoi_khoa_bieu đã có dữ liệu chưa).'
    );
  }
  const activeMssv = new Set(terms.flatMap((term) => [...studentsByTerm.get(term)]));
  return { terms, activeMssv };
}

function rollingCohortWindow(students, latestCohort, size = 5) {
  if (!latestCohort) {
    const matched = students
      .filter((row) => Number.isInteger(row.khoa_hoc) && classCohort(row.ma_lop) === row.khoa_hoc)
      .map((row) => row.khoa_hoc);
    const available = matched.length
      ? matched
      : students.filter((row) => row.khoa_hoc >= MIN_CLASS_COHORT && row.khoa_hoc <= 60)
        .map((row) => row.khoa_hoc);
    if (!available.length) throw new Error('Không xác định được khóa từ hồ sơ sinh viên.');
    latestCohort = available.reduce(
      (latest, cohort) => Math.max(latest, cohort),
      DEFAULT_LATEST_COHORT
    );
  }
  if (latestCohort < MIN_CLASS_COHORT) throw new Error('Khóa mới nhất không hợp lệ.');
  return Array.from({ length: size }, (_, index) => latestCohort - size + index + 1);
}

function overallRankingScore(row) {
  const gpa = toNumber(row.gpa_tich_luy_he_4 ?? row.cumulative_gpa_4);
  const credits = toNumber(row.tin_chi_dat_tich_luy ?? row.cumulative_earned_credits);
  if (gpa === null || gpa <= 0 || credits === null || credits <= 0) return null;
  return Number((gpa * credits).toFixed(4));
}

function rankPartition(students, metric, groupFields, { exposeValue = true } = {}) {
  const groups = new Map();
  for (const row of students) {
    const group = groupFields.map((field) => row[field]);
    if (group.some((value) => value === null || value === undefined || value === '')) continue;
    const key = JSON.stringify(group);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const result = new Map();
  for (const members of groups.values()) {
    const valid = members.filter((row) => typeof row[metric] === 'number' && row[metric] > 0);
    const values = [...new Set(valid.map((row) => row[metric]))].sort((a, b) => b - a);
    const ranks = new Map(values.map((value, index) => [value, index + 1]));
    for (const row of members) {
      const rank = ranks.get(row[metric]) ?? null;
      const ranking = {
        hang: rank,
        tong_sinh_vien: valid.length
      };
      if (exposeValue) ranking.gia_tri = rank === null ? null : row[metric];
      result.set(row.mssv, ranking);
    }
  }
  return result;
}

function rankAllStudents(students) {
  const rows = students.map((row) => ({
    ...row,
    diem_xep_hang_tong: overallRankingScore(row)
  }));
  const scopes = {
    lop: ['khoa_hoc', 'ma_lop'],
    khoa: ['khoa_hoc', 'ma_khoa'],
    vien: ['khoa_hoc', 'ma_vien'],
    truong: ['khoa_hoc']
  };
  const metrics = {
    gpa_tich_luy: { field: 'gpa_tich_luy_he_4', exposeValue: true },
    tin_chi_tich_luy: { field: 'tin_chi_dat_tich_luy', exposeValue: true },
    tong_hop: { field: 'diem_xep_hang_tong', exposeValue: false }
  };
  const maps = {};
  for (const [metricName, metric] of Object.entries(metrics)) {
    maps[metricName] = {};
    for (const [scope, fields] of Object.entries(scopes)) {
      maps[metricName][scope] = rankPartition(rows, metric.field, fields, metric);
    }
  }
  for (const row of rows) {
    row.xep_hang = {};
    for (const metricName of Object.keys(metrics)) {
      row.xep_hang[metricName] = {};
      for (const scope of Object.keys(scopes)) {
        row.xep_hang[metricName][scope] = maps[metricName][scope].get(row.mssv)
          || {
            hang: null,
            tong_sinh_vien: 0,
            ...(metrics[metricName].exposeValue ? { gia_tri: null } : {})
          };
      }
    }
    delete row.diem_xep_hang_tong;
  }
  return rows;
}

const HIGHLIGHT_SCOPES = {
  lop: { label: 'trong lớp', breadth: 1 },
  khoa: { label: 'trong khoa', breadth: 2 },
  vien: { label: 'trong viện', breadth: 3 },
  truong: { label: 'toàn trường', breadth: 4 }
};

function rankingQualityBucket(rank) {
  if (rank <= 3) return 0;
  if (rank <= 10) return 1;
  if (rank <= 50) return 2;
  if (rank <= 100) return 3;
  return 4;
}

function chooseHighlightedRanking(rankingsByScope = {}) {
  const candidates = Object.entries(HIGHLIGHT_SCOPES)
    .map(([scope, config]) => {
      const item = rankingsByScope?.[scope];
      const rank = Number(item?.hang);
      const total = Number(item?.tong_sinh_vien);
      if (!Number.isFinite(rank) || rank < 1 || !Number.isFinite(total) || total < 1) {
        return null;
      }
      return {
        scope,
        pham_vi: config.label,
        hang: rank,
        tong_sinh_vien: total,
        gia_tri: item.gia_tri ?? null,
        top_phan_tram: Number((rank * 100 / total).toFixed(2)),
        qualityBucket: rankingQualityBucket(rank),
        breadth: config.breadth
      };
    })
    .filter(Boolean);

  candidates.sort((left, right) => (
    left.qualityBucket - right.qualityBucket
    || right.breadth - left.breadth
    || left.hang - right.hang
    || left.top_phan_tram - right.top_phan_tram
  ));
  const best = candidates[0];
  if (!best) return null;
  const { qualityBucket, breadth, ...publicResult } = best;
  return publicResult;
}

const HIGHLIGHT_METRICS = ['tong_hop', 'gpa_tich_luy', 'tin_chi_tich_luy'];
const SCOPE_KEY_BY_LABEL = new Map(
  Object.entries(HIGHLIGHT_SCOPES).map(([scopeKey, config]) => [config.label.toLowerCase(), scopeKey])
);

function buildHighlightRankEntry(pos, total, scope) {
  const pct = Math.max(1, Math.ceil((pos / total) * 100));
  return {
    label: `#${pos} ${scope}`,
    topCaption: pct <= 25 ? `Top ${pct}% ${scope}` : `${pos}/${total} ${scope}`
  };
}

export function formatHighlightRankFromSnapshot(rankings = null, targetRankLabel = '') {
  if (!rankings || typeof rankings !== 'object') {
    return { label: '', topCaption: '' };
  }

  const trimmedTarget = String(targetRankLabel || '').trim();
  const match = trimmedTarget.match(/^#(\d+)\s+(.+)$/i);
  if (match) {
    const targetPos = Number(match[1]);
    const scopeKey = SCOPE_KEY_BY_LABEL.get(match[2].trim().toLowerCase());
    if (scopeKey) {
      const scope = HIGHLIGHT_SCOPES[scopeKey].label;
      const scopeEntries = HIGHLIGHT_METRICS
        .map((metric) => rankings?.[metric]?.[scopeKey])
        .filter((item) => {
          const pos = Number(item?.hang);
          const total = Number(item?.tong_sinh_vien);
          return Number.isInteger(pos) && pos >= 1 && Number.isInteger(total) && total >= 1;
        });
      const preferred = scopeEntries.find((item) => Number(item.hang) === targetPos) || scopeEntries[0];
      if (preferred) {
        return buildHighlightRankEntry(Number(preferred.hang), Number(preferred.tong_sinh_vien), scope);
      }
    }
  }

  const candidates = [
    chooseHighlightedRanking(rankings.tong_hop),
    chooseHighlightedRanking(rankings.gpa_tich_luy),
    chooseHighlightedRanking(rankings.tin_chi_tich_luy)
  ];
  for (const rank of candidates) {
    const pos = Number(rank?.hang);
    const total = Number(rank?.tong_sinh_vien);
    if (Number.isInteger(pos) && pos >= 1 && Number.isInteger(total) && total >= 1) {
      const scope = String(rank?.pham_vi || 'Toàn trường').trim();
      return buildHighlightRankEntry(pos, total, scope);
    }
  }
  return { label: '', topCaption: '' };
}

function normalizeLeaderboardScope(value) {
  const aliases = {
    class: 'class', lop: 'class',
    faculty: 'faculty', khoa: 'faculty',
    institute: 'institute', vien: 'institute',
    school: 'school', truong: 'school'
  };
  return aliases[String(value || '').toLowerCase()] || null;
}

function normalizeLeaderboardMetric(value) {
  const aliases = {
    gpa: 'gpa', gpa_tich_luy: 'gpa',
    credits: 'credits', credit: 'credits',
    tin_chi: 'credits', tin_chi_tich_luy: 'credits',
    overall: 'overall', total: 'overall', tong_hop: 'overall', tong: 'overall'
  };
  return aliases[String(value || '').toLowerCase()] || null;
}

function maskMssv(mssv, isCurrentStudent) {
  if (isCurrentStudent) return mssv;
  if (mssv.length <= 4) return '••••';
  return `${mssv.slice(0, 2)}${'•'.repeat(Math.max(2, mssv.length - 4))}${mssv.slice(-2)}`;
}

function buildLeaderboard(rows, { scope, metric, viewerMssv }) {
  const members = rows
    .map((row) => {
      const gpa = numberOrNull(row.cumulative_gpa_4);
      const credits = numberOrNull(row.cumulative_earned_credits);
      const value = metric === 'overall'
        ? overallRankingScore(row)
        : (metric === 'credits' ? credits : gpa);
      return { row, value, gpa, credits };
    })
    .filter((member) => member.value !== null && member.value > 0);
  const values = [...new Set(members.map((member) => member.value))].sort((a, b) => b - a);
  const ranks = new Map(values.map((value, index) => [value, index + 1]));
  const entries = members.map((member) => {
    const isCurrentStudent = member.row.mssv === viewerMssv;
    const entry = {
      hang: ranks.get(member.value),
      tong_sinh_vien_trong_nhom: members.length,
      mssv: maskMssv(member.row.mssv, isCurrentStudent),
      ho_ten: member.row.full_name,
      ma_lop: member.row.class_code,
      ma_khoa: member.row.faculty_code,
      ma_vien: member.row.institute_code,
      khoa_hoc: member.row.cohort,
      la_sinh_vien_hien_tai: isCurrentStudent
    };
    if (metric === 'overall') {
      entry.gpa_tich_luy = member.gpa;
      entry.tin_chi_tich_luy = member.credits;
    } else {
      entry.gia_tri = member.value;
    }
    return entry;
  });

  entries.sort((left, right) => {
    const rankDiff = left.hang - right.hang;
    if (rankDiff !== 0) return rankDiff;
    if (metric === 'overall') {
      const gpaDiff = (right.gpa_tich_luy ?? 0) - (left.gpa_tich_luy ?? 0);
      if (gpaDiff !== 0) return gpaDiff;
      const creditsDiff = (right.tin_chi_tich_luy ?? 0) - (left.tin_chi_tich_luy ?? 0);
      if (creditsDiff !== 0) return creditsDiff;
    } else {
      const valueDiff = (right.gia_tri ?? 0) - (left.gia_tri ?? 0);
      if (valueDiff !== 0) return valueDiff;
    }
    return String(left.ho_ten || '').localeCompare(String(right.ho_ten || ''), 'vi');
  });
  return entries;
}

function buildOverallRankingsForViewer(rows, viewer) {
  const scopes = {
    lop: 'class_code',
    khoa: 'faculty_code',
    vien: 'institute_code',
    truong: null
  };
  return Object.fromEntries(Object.entries(scopes).map(([scope, field]) => {
    const members = field
      ? rows.filter((row) => row[field] && row[field] === viewer[field])
      : rows;
    const entries = buildLeaderboard(members, {
      scope,
      metric: 'overall',
      viewerMssv: viewer.mssv
    });
    const current = entries.find((entry) => entry.la_sinh_vien_hien_tai);
    return [scope, {
      hang: current?.hang ?? null,
      tong_sinh_vien: entries.length
    }];
  }));
}

async function collectRankings() {
  const { gpaRows, profileRows, detailRows, courseRows, timetableRows } =
    await readOdpRankingSources();
  // Kho chưa ingest lần nào: báo rõ kho rỗng thay vì lỗi mạng/nguồn mơ hồ.
  if (gpaRows.length === 0 && profileRows.length === 0) {
    throw new Error(EMPTY_WAREHOUSE_ERROR);
  }

  const warnings = [];
  const creditTotals = earnedCreditTotals(detailRows, courseRows);
  const activity = recentActivity(gpaRows, detailRows, timetableRows, 3);
  const rankingTargetNkhk = activity.terms.at(-1);
  const rankingPool = prepareRankingStudents(
    gpaRows,
    profileRows,
    rankingTargetNkhk,
    creditTotals
  );
  const activePool = rankingPool.filter((row) => activity.activeMssv.has(row.mssv));
  const latestCohort = toInteger(process.env.RANKING_LATEST_COHORT);
  const cohorts = rollingCohortWindow(activePool, latestCohort, 5);
  const selected = activePool.filter((row) => cohorts.includes(row.khoa_hoc));
  const ranked = rankAllStudents(selected).sort((a, b) => (
    (a.khoa_hoc - b.khoa_hoc)
    || String(a.ma_lop || '').localeCompare(String(b.ma_lop || ''))
    || a.mssv.localeCompare(b.mssv)
  ));
  const minimumStudentCount = Number.parseInt(
    process.env.RANKING_MIN_STUDENT_COUNT || '1',
    10
  );
  if (ranked.length < Math.max(1, minimumStudentCount)) {
    throw new Error(
      `Snapshot chỉ có ${ranked.length} sinh viên, thấp hơn ngưỡng an toàn `
      + `${Math.max(1, minimumStudentCount)}.`
    );
  }
  const latestGpaNkhk = gpaRows.reduce((latest, row) => {
    const term = toInteger(rowValue(row, 'nkhk', 'ma_nkhk'));
    return term !== null && term <= rankingTargetNkhk ? Math.max(latest, term) : latest;
  }, Number.NEGATIVE_INFINITY);
  const cohortSet = new Set(cohorts);

  return {
    targetNkhk: Number.isFinite(latestGpaNkhk) ? latestGpaNkhk : rankingTargetNkhk,
    currentActivityNkhk: rankingTargetNkhk,
    activityTerms: activity.terms,
    cohorts,
    excludedNoRecentActivityCount: rankingPool.filter(
      (row) => cohortSet.has(row.khoa_hoc) && !activity.activeMssv.has(row.mssv)
    ).length,
    warnings,
    sourceCounts: {
      gpa: gpaRows.length,
      profiles: profileRows.length,
      details: detailRows.length,
      courses: courseRows.length,
      timetable: timetableRows.length
    },
    students: ranked
  };
}

async function insertStudents(client, runId, students) {
  const records = students.map((row) => ({
    mssv: row.mssv,
    full_name: row.ho_ten,
    class_code: row.ma_lop,
    faculty_code: row.ma_khoa,
    institute_code: row.ma_vien,
    cohort: row.khoa_hoc,
    presence_status: row.hien_dien,
    semester_code: row.nkhk,
    semester_gpa_4: row.gpa_hoc_ky_he_4,
    cumulative_gpa_4: row.gpa_tich_luy_he_4,
    cumulative_classification: row.xep_loai_tich_luy,
    semester_classification: row.xep_loai_hoc_ky,
    semester_earned_credits: row.tin_chi_dat_hoc_ky,
    cumulative_earned_credits: row.tin_chi_dat_tich_luy,
    cumulative_credit_source: row.nguon_tin_chi_tich_luy,
    rankings: row.xep_hang
  }));

  await client.query(`
    INSERT INTO academic_rankings (
      sync_run_id, mssv, full_name, class_code, faculty_code, institute_code,
      cohort, presence_status, semester_code, semester_gpa_4, cumulative_gpa_4,
      cumulative_classification, semester_classification, semester_earned_credits,
      cumulative_earned_credits, cumulative_credit_source, rankings
    )
    SELECT $1, item.mssv, item.full_name, item.class_code, item.faculty_code,
           item.institute_code, item.cohort, item.presence_status, item.semester_code,
           item.semester_gpa_4, item.cumulative_gpa_4,
           item.cumulative_classification, item.semester_classification,
           item.semester_earned_credits, item.cumulative_earned_credits,
           item.cumulative_credit_source, item.rankings
    FROM jsonb_to_recordset($2::jsonb) AS item(
      mssv VARCHAR(32), full_name TEXT, class_code TEXT, faculty_code TEXT,
      institute_code TEXT, cohort INTEGER, presence_status TEXT, semester_code INTEGER,
      semester_gpa_4 NUMERIC(5,2), cumulative_gpa_4 NUMERIC(5,2),
      cumulative_classification TEXT, semester_classification TEXT,
      semester_earned_credits NUMERIC(8,2), cumulative_earned_credits NUMERIC(8,2),
      cumulative_credit_source TEXT, rankings JSONB
    )
  `, [runId, JSON.stringify(records)]);
}

async function runSyncWithClient(client, triggerSource) {
  const staleMarked = await markStaleRuns(client);
  if (staleMarked > 0) {
    console.warn(`[ranking-sync] Đã đánh dấu thất bại ${staleMarked} run bị bỏ dở.`);
  }
  const runResult = await client.query(
    `INSERT INTO academic_ranking_sync_runs (status, trigger_source)
     VALUES ('running', $1) RETURNING id`,
    [triggerSource]
  );
  const runId = runResult.rows[0].id;
  try {
    const report = await collectRankings();
    await client.query('BEGIN');
    try {
      await insertStudents(client, runId, report.students);
      await client.query(`
        UPDATE academic_ranking_sync_runs
        SET status = 'succeeded', completed_at = NOW(), target_nkhk = $2,
            current_activity_nkhk = $3, activity_terms = $4, cohorts = $5,
            student_count = $6, excluded_no_recent_activity_count = $7,
            metadata = $8::jsonb
        WHERE id = $1
      `, [
        runId,
        report.targetNkhk,
        report.currentActivityNkhk,
        report.activityTerms,
        report.cohorts,
        report.students.length,
        report.excludedNoRecentActivityCount,
        JSON.stringify({ warnings: report.warnings, source_counts: report.sourceCounts })
      ]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    }
    let prunedRuns = 0;
    try {
      const pruned = await pruneOldRuns();
      prunedRuns = pruned.deleted;
    } catch (error) {
      console.error('[ranking-sync] Không dọn được snapshot xếp hạng cũ:', error.message);
    }
    return {
      runId,
      ...report,
      students: undefined,
      studentCount: report.students.length,
      prunedRuns
    };
  } catch (error) {
    await client.query(`
      UPDATE academic_ranking_sync_runs
      SET status = 'failed', completed_at = NOW(), error_message = $2
      WHERE id = $1
    `, [runId, String(error.message).slice(0, 2000)]).catch(() => {});
    throw error;
  }
}

/**
 * Đánh dấu thất bại các run "running" bị bỏ dở (process chết giữa chừng) để
 * bảng trạng thái không còn run treo vĩnh viễn. Truyền client để chạy chung
 * transaction với lần sync mới, hoặc bỏ trống để dùng pool (test).
 */
async function markStaleRuns(client = null) {
  const sql = `
    UPDATE academic_ranking_sync_runs
    SET status = 'failed',
        completed_at = NOW(),
        error_message = COALESCE(NULLIF(error_message, ''), 'Bị bỏ dở: không hoàn tất trong ' || $1 || ' giờ.')
    WHERE status = 'running'
      AND started_at < NOW() - make_interval(hours => $1)
  `;
  const params = [STALE_RUN_HOURS];
  const result = client ? await client.query(sql, params) : await query(sql, params);
  return result.rowCount;
}

export function retentionKeepCount(value = process.env.RANKING_SNAPSHOT_RETENTION_RUNS) {
  const parsed = Number.parseInt(value ?? '', 10);
  return Number.isInteger(parsed) && parsed > 0 ? parsed : DEFAULT_RETENTION_RUNS;
}

/**
 * Giữ lại N run mới nhất (mặc định 3) và xoá phần còn lại; dữ liệu trong
 * academic_rankings bị xoá theo nhờ khoá ngoại ON DELETE CASCADE.
 */
async function pruneOldRuns(keepCount = null, client = null) {
  const keep = retentionKeepCount(keepCount ?? undefined);
  const sql = `
    DELETE FROM academic_ranking_sync_runs
    WHERE status <> 'running'
      AND id NOT IN (
        SELECT id FROM academic_ranking_sync_runs
        ORDER BY started_at DESC, id DESC
        LIMIT $1
      )
  `;
  const result = client ? await client.query(sql, [keep]) : await query(sql, [keep]);
  return { keep, deleted: result.rowCount };
}

function numberOrNull(value) {
  return value === null || value === undefined ? null : Number(value);
}

export const AcademicRankingService = {
  hasDatabase() {
    return isDatabaseConfigured();
  },

  isReady() {
    // Ranking đọc kho local (Task 3) nên không cần CDS_USER/CDS_PASSWORD.
    return isDatabaseConfigured();
  },

  async sync(triggerSource = 'scheduler') {
    if (!isDatabaseConfigured()) throw new Error('Chưa cấu hình DATABASE_URL.');
    const result = await withAdvisoryLock(SYNC_LOCK_ID, (client) => (
      runSyncWithClient(client, triggerSource)
    ));
    if (!result.acquired) return { skipped: true, reason: 'sync_already_running' };
    return { skipped: false, ...result.value };
  },

  async getLatestByMssv(mssv) {
    const normalized = studentKey(mssv);
    const result = await query(`
      SELECT ar.*, run.completed_at AS synced_at, run.target_nkhk,
             run.current_activity_nkhk, run.activity_terms, run.cohorts
      FROM academic_rankings ar
      JOIN academic_ranking_sync_runs run ON run.id = ar.sync_run_id
      WHERE ar.mssv = $1 AND run.status = 'succeeded'
      ORDER BY run.completed_at DESC
      LIMIT 1
    `, [normalized]);
    const row = result.rows[0];
    if (!row) return null;
    const rankings = { ...(row.rankings || {}) };
    if (!rankings.tong_hop) {
      const cohortRows = await query(`
        SELECT mssv, full_name, class_code, faculty_code, institute_code, cohort,
               cumulative_gpa_4, cumulative_earned_credits
        FROM academic_rankings
        WHERE sync_run_id = $1 AND cohort = $2
      `, [row.sync_run_id, row.cohort]);
      rankings.tong_hop = buildOverallRankingsForViewer(cohortRows.rows, row);
    }
    return {
      mssv: row.mssv,
      ho_ten: row.full_name,
      ma_lop: row.class_code,
      ma_khoa: row.faculty_code,
      ma_vien: row.institute_code,
      khoa_hoc: row.cohort,
      hien_dien: row.presence_status,
      nkhk: row.semester_code,
      gpa_hoc_ky_he_4: numberOrNull(row.semester_gpa_4),
      gpa_tich_luy_he_4: numberOrNull(row.cumulative_gpa_4),
      xep_loai_tich_luy: row.cumulative_classification,
      xep_loai_hoc_ky: row.semester_classification,
      tin_chi_dat_hoc_ky: numberOrNull(row.semester_earned_credits),
      tin_chi_dat_tich_luy: numberOrNull(row.cumulative_earned_credits),
      nguon_tin_chi_tich_luy: row.cumulative_credit_source,
      xep_hang: rankings,
      xep_hang_noi_bat: {
        gpa_tich_luy: chooseHighlightedRanking(rankings.gpa_tich_luy),
        tin_chi_tich_luy: chooseHighlightedRanking(rankings.tin_chi_tich_luy),
        tong_hop: chooseHighlightedRanking(rankings.tong_hop)
      },
      dong_bo_luc: row.synced_at,
      target_nkhk: row.target_nkhk,
      current_activity_nkhk: row.current_activity_nkhk,
      activity_terms: row.activity_terms,
      cohorts: row.cohorts
    };
  },

  async getLeaderboard({ scope = 'school', metric = 'gpa', viewerMssv }) {
    const normalizedScope = normalizeLeaderboardScope(scope);
    const normalizedMetric = normalizeLeaderboardMetric(metric);
    if (!normalizedScope || !normalizedMetric) {
      const error = new Error('Lựa chọn bảng xếp hạng chưa hợp lệ.');
      error.status = 400;
      throw error;
    }

    const normalizedViewerMssv = studentKey(viewerMssv);
    const runAndViewer = await query(`
      WITH latest_run AS (
        SELECT id, completed_at, target_nkhk, cohorts
        FROM academic_ranking_sync_runs
        WHERE status = 'succeeded'
        ORDER BY completed_at DESC
        LIMIT 1
      )
      SELECT
        r.id AS run_id,
        r.completed_at,
        r.target_nkhk,
        r.cohorts,
        ar.mssv,
        ar.class_code,
        ar.faculty_code,
        ar.institute_code,
        ar.cohort
      FROM latest_run r
      JOIN academic_rankings ar
        ON ar.sync_run_id = r.id AND ar.mssv = $1
      LIMIT 1
    `, [normalizedViewerMssv]);
    const viewer = runAndViewer.rows[0];
    if (!viewer) return null;

    const scopeFields = {
      class: 'class_code',
      faculty: 'faculty_code',
      institute: 'institute_code'
    };
    const scopeField = scopeFields[normalizedScope];
    const scopeValue = scopeField ? viewer[scopeField] : null;
    if (scopeField && !scopeValue) {
      const error = new Error('Hồ sơ của bạn chưa đủ thông tin cho phạm vi này.');
      error.status = 400;
      throw error;
    }

    const leaderboardSql = scopeField
      ? `
        SELECT mssv, full_name, class_code, faculty_code, institute_code, cohort,
               cumulative_gpa_4, cumulative_earned_credits
        FROM academic_rankings
        WHERE sync_run_id = $1 AND cohort = $2 AND ${scopeField} = $3
      `
      : `
        SELECT mssv, full_name, class_code, faculty_code, institute_code, cohort,
               cumulative_gpa_4, cumulative_earned_credits
        FROM academic_rankings
        WHERE sync_run_id = $1 AND cohort = $2
      `;
    const leaderboardParams = scopeField
      ? [viewer.run_id, viewer.cohort, scopeValue]
      : [viewer.run_id, viewer.cohort];
    const result = await query(leaderboardSql, leaderboardParams);
    const entries = buildLeaderboard(result.rows, {
      scope: normalizedScope,
      metric: normalizedMetric,
      viewerMssv: normalizedViewerMssv
    });
    return {
      scope: normalizedScope,
      metric: normalizedMetric,
      cohort: Number(viewer.cohort),
      context: {
        class_code: viewer.class_code,
        faculty_code: viewer.faculty_code,
        institute_code: viewer.institute_code
      },
      student_count: entries.length,
      synced_at: viewer.completed_at,
      target_nkhk: viewer.target_nkhk,
      students: entries
    };
  },

  async getStatus() {
    if (!isDatabaseConfigured()) return { configured: false, latestRun: null };
    const result = await query(`
      SELECT id, status, trigger_source, started_at, completed_at, target_nkhk,
             current_activity_nkhk, activity_terms, cohorts, student_count,
             excluded_no_recent_activity_count, error_message, metadata
      FROM academic_ranking_sync_runs
      ORDER BY started_at DESC
      LIMIT 1
    `);
    return { configured: true, latestRun: result.rows[0] || null };
  },

  /**
   * Dọn snapshot cũ, chỉ giữ N run gần nhất (dùng cho test/CLI; sync tự gọi
   * sau mỗi lần thành công).
   */
  async pruneOldRuns(keepCount = null) {
    if (!isDatabaseConfigured()) throw new Error('Chưa cấu hình DATABASE_URL.');
    return pruneOldRuns(keepCount);
  },

  async markStaleRuns() {
    if (!isDatabaseConfigured()) throw new Error('Chưa cấu hình DATABASE_URL.');
    return markStaleRuns();
  }
};

export const AcademicRankingInternals = {
  cohortFromMssv,
  earnedCreditTotals,
  prepareRankingStudents,
  recentActivity,
  rollingCohortWindow,
  rankAllStudents,
  chooseHighlightedRanking,
  formatHighlightRankFromSnapshot,
  buildLeaderboard,
  collectRankings,
  retentionKeepCount,
  pruneOldRuns,
  markStaleRuns,
  STALE_RUN_HOURS
};
