import { AUDIT_PREVIEW_TOKEN, getAuditPreviewSession, isAuditPreviewActive } from './index.js';
import {
  AVATAR_ME,
  FRAME_CATALOG,
  STUDENTS_DIRECTORY,
  getMockState,
  makeSvgMediaPreview,
  nextMockId
} from './mockData.js';
import { isAnswerCorrect } from '@bdu/shared/grammar-answers';

export class AuditPreviewMaintenanceError extends Error {
  constructor({ group = '', title = '', message = '' } = {}) {
    super(message || title || 'Hệ thống đang bảo trì.');
    this.name = 'AuditPreviewMaintenanceError';
    this.status = 503;
    this.code = 'MAINTENANCE';
    this.group = group;
    this.title = title;
    this.details = { maintenance: true, group, title, message };
  }
}

function clone(value) {
  return value === undefined ? undefined : JSON.parse(JSON.stringify(value));
}

function parseUrl(rawPath) {
  const url = new URL(String(rawPath || '/'), 'https://audit-preview.local');
  return { pathname: url.pathname, params: url.searchParams };
}

function parseBody(body) {
  if (!body) return {};
  if (typeof body === 'string') {
    try {
      return JSON.parse(body);
    } catch {
      return {};
    }
  }
  return body;
}

function resolveApiFeatureGroup(pathname) {
  if (
    pathname === '/api/status'
    || pathname === '/api/version'
    || pathname === '/api/login'
    || pathname === '/api/telemetry/events'
    || pathname === '/api/ttcds/capabilities'
    || pathname === '/api/students/me/presentation'
    || pathname.startsWith('/api/notifications')
  ) {
    return null;
  }
  if (pathname.startsWith('/api/wordfmt/')) return 'wordfmt';
  if (pathname.startsWith('/api/survey/')) return 'survey';
  if (pathname.startsWith('/api/training-score/')) return 'training';
  if (pathname.startsWith('/api/enrollment/')) return 'enrollment';
  if (pathname.startsWith('/api/english/')) return 'english';
  if (pathname.startsWith('/api/learning/')) return 'learning';
  if (pathname.startsWith('/api/community/clans') || pathname.startsWith('/api/community/polls')) return 'clubs';
  if (pathname.startsWith('/api/community/')) return 'community';
  if (pathname.startsWith('/api/vocab/')) return 'vocab';
  if (pathname.startsWith('/api/grammar/')) return 'grammar';
  if (pathname.startsWith('/api/ttcds/')) return 'ttcds';
  return null;
}

function assertGroupNotInMaintenance(pathname) {
  const group = resolveApiFeatureGroup(pathname);
  if (!group) return;
  const state = getMockState();
  const groupState = state.maintenanceGroups?.[group];
  if (groupState?.locked) {
    throw new AuditPreviewMaintenanceError({
      group,
      title: groupState.title || `Nhóm ${group} đang bảo trì`,
      message: groupState.message || 'Chức năng đang trong trạng thái khóa bảo trì mô phỏng.'
    });
  }
}

function findStudent(mssv) {
  const clean = String(mssv || '').trim().toUpperCase();
  return STUDENTS_DIRECTORY.find((item) => item.mssv.toUpperCase() === clean) || STUDENTS_DIRECTORY[0];
}

function getMeSummary(state) {
  return {
    mssv: state.presentation.mssv,
    name: state.presentation.name,
    full_name: state.presentation.name,
    avatar_url: state.presentation.avatar_url,
    photo_url: state.presentation.avatar_url,
    is_anonymous: false,
    equipped_frame_id: state.presentation.equipped_frame_id,
    titles: state.presentation.selected_titles
  };
}

function toPublicStudent(student) {
  return {
    mssv: student.mssv,
    full_name: student.full_name,
    class_code: student.class_code,
    faculty_code: student.faculty_code,
    ten_khoa: student.ten_khoa,
    nien_khoa: student.nien_khoa,
    avatar_url: student.avatar_url,
    equipped_frame_id: student.equipped_frame_id,
    selected_titles: student.selected_titles,
    gpa_10: student.gpa_10,
    gpa_4: student.gpa_4,
    earned_credits: student.earned_credits,
    classification: student.classification
  };
}

function buildSchedulePayload(semesterParam) {
  const semesters = [
    { hoc_ky: '20252', ten_hoc_ky: 'Học kỳ 2 - Năm học 2025-2026' },
    { hoc_ky: '20251', ten_hoc_ky: 'Học kỳ 1 - Năm học 2025-2026' }
  ];
  const selectedHocKy = semesterParam || '20252';
  const itemsBySemester = {
    '20252': [
      {
        occurrenceKey: 'INF1003-mon-1',
        courseCode: 'INF1003',
        courseName: 'Nhập môn Điện toán đám mây',
        credits: 3,
        day: 'Thứ 2',
        displayDate: '07/12',
        periods: 'Tiết 1–3 (07:00–09:30)',
        room: 'P.A304',
        lecturer: 'ThS. Lê Hoàng Minh',
        status: 'upcoming',
        startAt: '2026-12-07T07:00:00+07:00'
      },
      {
        occurrenceKey: 'INT1312-wed-1',
        courseCode: 'INT1312',
        courseName: 'Lập trình Web nâng cao',
        credits: 3,
        day: 'Thứ 4',
        displayDate: '09/12',
        periods: 'Tiết 7–10 (13:00–16:20)',
        room: 'PM.B202',
        lecturer: 'TS. Nguyễn Quốc Bảo',
        status: 'upcoming',
        startAt: '2026-12-09T13:00:00+07:00'
      },
      {
        occurrenceKey: 'INF0983-fri-1',
        courseCode: 'INF0983',
        courseName: 'Kỹ năng mềm & Chuẩn đầu ra CNTT',
        credits: 2,
        day: 'Thứ 6',
        displayDate: '11/12',
        periods: 'Tiết 4–5 (09:40–11:20)',
        room: 'P.C105',
        lecturer: 'ThS. Phạm Minh Tâm',
        status: 'upcoming',
        startAt: '2026-12-11T09:40:00+07:00'
      }
    ],
    '20251': [
      {
        occurrenceKey: 'INT1340-tue-1',
        courseCode: 'INT1340',
        courseName: 'Cơ sở dữ liệu',
        credits: 3,
        day: 'Thứ 3',
        displayDate: '11/11',
        periods: 'Tiết 1–3 (07:00–09:30)',
        room: 'PM.B104',
        lecturer: 'ThS. Võ Thành Long',
        status: 'past',
        startAt: '2025-11-11T07:00:00+07:00'
      },
      {
        occurrenceKey: 'INT1332-thu-1',
        courseCode: 'INT1332',
        courseName: 'Lập trình hướng đối tượng',
        credits: 3,
        day: 'Thứ 5',
        displayDate: '13/11',
        periods: 'Tiết 7–9 (13:00–15:30)',
        room: 'P.A208',
        lecturer: 'TS. Trần Hữu Phước',
        status: 'past',
        startAt: '2025-11-13T13:00:00+07:00'
      }
    ]
  };
  const items = itemsBySemester[selectedHocKy] || itemsBySemester['20252'];
  const upcomingOccurrence = items.find((item) => item.status === 'upcoming') || items[0] || null;
  return {
    semesters,
    selectedHocKy,
    isCurrentWeek: selectedHocKy === '20252',
    week: { label: 'Tuần 12', startLabel: '07/12', endLabel: '13/12' },
    items,
    nextOccurrence: upcomingOccurrence,
    upcomingOccurrence
  };
}

function buildRankingsMe() {
  return {
    mssv: '24050126',
    gpa: 3.74,
    credits: 68,
    school_rank: 14,
    school_total: 4820,
    institute_rank: 1,
    institute_total: 640,
    faculty_rank: 2,
    faculty_total: 720,
    class_rank: 1,
    class_total: 42,
    xep_hang_noi_bat: {
      gpa_tich_luy: {
        pham_vi: 'Viện',
        hang: 1,
        tong_sinh_vien: 640,
        gia_tri: 3.74,
        top_phan_tram: 0.2
      },
      tin_chi_tich_luy: {
        pham_vi: 'Lớp',
        hang: 2,
        tong_sinh_vien: 42,
        gia_tri: 68,
        top_phan_tram: 4.8
      },
      tong_hop: {
        pham_vi: 'Viện',
        hang: 1,
        tong_sinh_vien: 640,
        gia_tri: 254.32,
        top_phan_tram: 0.2
      }
    }
  };
}

function buildLeaderboard(scope, metric) {
  const sorted = [...STUDENTS_DIRECTORY].sort((a, b) => {
    if (metric === 'credits') return b.earned_credits - a.earned_credits || b.gpa_4 - a.gpa_4;
    if (metric === 'overall') return (b.gpa_4 * 20 + b.earned_credits) - (a.gpa_4 * 20 + a.earned_credits);
    return b.gpa_4 - a.gpa_4 || b.earned_credits - a.earned_credits;
  });

  const filtered = scope === 'class'
    ? sorted.filter((s) => s.class_code === '24TH01')
    : scope === 'faculty' || scope === 'institute'
      ? sorted.filter((s) => s.faculty_code === 'TH')
      : sorted;

  const students = filtered.map((student, idx) => ({
    rank: idx + 1,
    hang: idx + 1,
    mssv: student.mssv,
    ho_ten: student.full_name,
    ma_lop: student.class_code,
    ten_khoa: student.ten_khoa,
    gpa_tich_luy: student.gpa_4,
    gpa: student.gpa_4,
    tin_chi_tich_luy: student.earned_credits,
    credits: student.earned_credits,
    gia_tri: metric === 'credits'
      ? student.earned_credits
      : metric === 'overall'
        ? Math.round((student.gpa_4 * 20 + student.earned_credits) * 10) / 10
        : student.gpa_4,
    la_sinh_vien_hien_tai: student.mssv === '24050126',
    equipped_frame_id: student.equipped_frame_id,
    selected_titles: student.selected_titles
  }));

  const myRank = students.find((item) => item.la_sinh_vien_hien_tai) || students[0];
  return {
    scope,
    metric,
    scopeName: scope === 'class' ? 'Lớp 24TH01' : scope === 'faculty' ? 'Khoa Công nghệ thông tin' : scope === 'institute' ? 'Viện Đào tạo & Phát triển' : 'Toàn trường',
    cohort: 24,
    context: { class_code: '24TH01', faculty_code: 'TH', institute_code: 'Viện CNTT & TT' },
    student_count: scope === 'school' ? 4820 : scope === 'institute' ? 640 : scope === 'faculty' ? 720 : 42,
    synced_at: new Date().toISOString(),
    myRank,
    students
  };
}

function buildTrainingCriteria(state) {
  const { roles, penalty, bonus616 } = state.trainingSelection;
  const muc5 = {
    so: '5',
    ten: 'Ý thức và kết quả tham gia các hoạt động phụ trách lớp, các đoàn thể, tổ chức khác trong nhà trường',
    diem: roles.includes('5.3') ? 7 : 0,
    diemToiDa: 10,
    cauHoi: [
      { so: '5.1', ten: 'BCH Đoàn Thanh niên/Hội Sinh viên cấp Trường, Chi ủy viên Chi bộ Đảng sinh viên', diem: roles.includes('5.1') ? 10 : 0, diemToiDa: 10, minhChung: [] },
      { so: '5.2', ten: 'BCH Đoàn/Hội cấp Khoa/Viện, Chủ nhiệm CLB sinh viên, Lớp trưởng', diem: roles.includes('5.2') ? 8 : 0, diemToiDa: 8, minhChung: [] },
      { so: '5.3', ten: 'Ban chủ nhiệm CLB sinh viên, Lớp phó / Bí thư', diem: roles.includes('5.3') ? 7 : 0, diemToiDa: 7, minhChung: ['Ban chủ nhiệm CLB Trí tuệ nhân tạo & Dev BDU'] },
      { so: '5.4', ten: 'Thành viên CLB/đội nhóm trực thuộc Trường quản lý', diem: roles.includes('5.4') ? 3 : 0, diemToiDa: 3, minhChung: [] },
      { so: '5.5', ten: 'Vi phạm kỷ luật trong công tác tổ chức / sinh hoạt tập thể', diem: penalty ? -10 : 0, diemToiDa: 0, minhChung: [] }
    ]
  };
  const muc6 = {
    so: '6',
    ten: 'Khen thưởng & điểm cộng đặc biệt',
    diem: Number(bonus616 ?? 10),
    diemToiDa: 10,
    cauHoi: [
      { so: '6.1.6', ten: 'Sinh viên tích cực tham gia chuyển đổi số / CTV Trung tâm CĐS', diem: Number(bonus616 ?? 10), diemToiDa: 10, minhChung: ['CTV Hỗ trợ chuyển đổi số & Cổng tự học BDU'] }
    ]
  };
  const groups = [
    { so: '1', ten: 'Ý thức học tập', diem: 20, diemToiDa: 20, cauHoi: [{ so: '1.1', ten: 'Kết quả học tập GPA >= 3.60', diem: 18, diemToiDa: 18, minhChung: ['GPA hiện tại 3.74 (Xuất sắc)'] }, { so: '1.2', ten: 'Tham gia NCKH / CLB học thuật', diem: 2, diemToiDa: 2, minhChung: ['Hackathon AI BDU'] }] },
    { so: '2', ten: 'Ý thức chấp hành nội quy, quy chế', diem: 25, diemToiDa: 25, cauHoi: [{ so: '2.1', ten: 'Chấp hành tốt quy chế thi & nội quy nhà trường', diem: 25, diemToiDa: 25, minhChung: [] }] },
    { so: '3', ten: 'Ý thức tham gia hoạt động chính trị - xã hội - văn hóa', diem: 20, diemToiDa: 20, cauHoi: [{ so: '3.1', ten: 'Tham gia ngày hội việc làm & tọa đàm CNTT', diem: 20, diemToiDa: 20, minhChung: ['Hội thảo AI & Cloud Computing 2026'] }] },
    { so: '4', ten: 'Ý thức công dân trong quan hệ cộng đồng', diem: 25, diemToiDa: 25, cauHoi: [{ so: '4.1', ten: 'Chấp hành pháp luật & tham gia tình nguyện Mùa hè xanh', diem: 25, diemToiDa: 25, minhChung: [] }] },
    muc5,
    muc6
  ];
  return {
    hocKy: state.trainingSelection.hocKy,
    roleOptions: [
      { code: '5.1', diem: 10, label: 'BCH Đoàn Thanh niên/Hội Sinh viên cấp Trường, Chi ủy viên Chi bộ Đảng sinh viên' },
      { code: '5.2', diem: 8, label: 'BCH Đoàn/Hội cấp Khoa/Viện, Chủ nhiệm CLB sinh viên, Ban cán sự lớp (Lớp trưởng)' },
      { code: '5.3', diem: 7, label: 'Ban chủ nhiệm CLB sinh viên, Ban cán sự lớp (Lớp phó/Bí thư)' },
      { code: '5.4', diem: 3, label: 'Thành viên CLB/đội nhóm trực thuộc Trường quản lý' }
    ],
    selection: clone(state.trainingSelection),
    summary: { groups, muc5, muc6 }
  };
}

function getVocabWordsForSet(state, setId) {
  if (state.vocab.wordsBySet[setId]) return state.vocab.wordsBySet[setId];
  const fallback = [
    { id: 901, term: 'deadline', pronunciation: '/ˈded.laɪn/', pos: 'noun', meaning: 'hạn chót hoàn thành công việc', example: 'We met the project deadline easily.', progress: 'learning', known_at: null },
    { id: 902, term: 'collaborate', pronunciation: '/kəˈlæb.ə.reɪt/', pos: 'verb', meaning: 'hợp tác làm việc cùng nhau', example: 'Students collaborate in team labs.', progress: 'known', known_at: new Date().toISOString() },
    { id: 903, term: 'implement', pronunciation: '/ˈɪm.plɪ.ment/', pos: 'verb', meaning: 'triển khai, thực thi kế hoạch', example: 'They will implement the new API tonight.', progress: 'learning', known_at: null },
    { id: 904, term: 'consistent', pronunciation: '/kənˈsɪs.tənt/', pos: 'adjective', meaning: 'nhất quán, ổn định', example: 'Consistent daily practice builds fluency.', progress: 'known', known_at: new Date().toISOString() },
    { id: 905, term: 'methodology', pronunciation: '/ˌmeθ.əˈdɒl.ə.dʒi/', pos: 'noun', meaning: 'phương pháp luận nghiên cứu', example: 'The thesis clearly explained its methodology.', progress: 'learning', known_at: null },
    { id: 906, term: 'allocate', pronunciation: '/ˈæl.ə.keɪt/', pos: 'verb', meaning: 'phân bổ nguồn lực hoặc thời gian', example: 'Allocate twenty minutes every evening for review.', progress: 'learning', known_at: null }
  ];
  state.vocab.wordsBySet[setId] = fallback;
  return fallback;
}

function findVocabWord(state, wordId) {
  for (const words of Object.values(state.vocab.wordsBySet)) {
    const found = words.find((item) => String(item.id) === String(wordId));
    if (found) return found;
  }
  return null;
}

function findGrammarQuestion(state, lessonId, questionId) {
  const detail = state.grammar.lessonDetails[lessonId];
  if (!detail) return null;
  return detail.exercises.find((item) => String(item.id) === String(questionId))
    || detail.extra_exercises?.find((item) => String(item.id) === String(questionId))
    || null;
}

function computeVocabDueWords(state) {
  const all = [];
  for (const [setId, words] of Object.entries(state.vocab.wordsBySet)) {
    for (const w of words) {
      all.push({ ...w, set_id: setId, due_bucket: w.progress === 'known' ? 'due_month' : 'due_day' });
    }
  }
  return all;
}

function buildTtcStudentDetail(mssv) {
  const student = findStudent(mssv);
  return {
    ...toPublicStudent(student),
    idsv: `SV${student.mssv}`,
    email: `${student.mssv}@student.bdu.edu.vn`,
    phone: '0909 240 501',
    status: 'Đang học',
    semesters: [
      { hoc_ky: '20252', ten_hoc_ky: 'HK2 2025-2026', gpa_4: student.gpa_4, gpa_10: student.gpa_10, credits: 14 },
      { hoc_ky: '20251', ten_hoc_ky: 'HK1 2025-2026', gpa_4: Math.max(2.5, Number((student.gpa_4 - 0.08).toFixed(2))), gpa_10: Number((student.gpa_10 - 0.12).toFixed(2)), credits: 18 }
    ]
  };
}

function handleCommunityRoute(state, pathname, params, method, body) {
  const me = getMeSummary(state);

  if (pathname === '/api/community/posts') {
    if (method === 'GET') {
      const scope = params.get('scope') || 'school';
      const scopeId = params.get('scopeId');
      const filter = params.get('filter') || 'all';
      const source = params.get('source') || 'all';
      const category = params.get('category');
      const limit = Number(params.get('limit') || 20);
      const offset = Number(params.get('offset') || 0);

      let list = [];
      if (scope === 'clan' && scopeId) {
        list = [...(state.clanPostsById[String(scopeId)] || [])];
      } else {
        list = state.posts.filter((post) => {
          if (!scope || scope === 'forum' || scope === 'school' || scope === 'all') return true;
          return post.scope === scope;
        });
      }

      if (filter === 'mine') list = list.filter((post) => post.is_mine);
      else if (filter === 'anon' || filter === 'anonymous') {
        list = list.filter((post) => Boolean(post.is_anonymous || post.author?.is_anonymous));
      } else if (filter === 'identified') {
        list = list.filter((post) => !post.is_anonymous && !post.author?.is_anonymous);
      }

      if (source && source !== 'all') {
        const normalizedSource = source === 'web' ? 'portal' : source === 'fb' ? 'facebook' : source;
        list = list.filter((post) => {
          const postSource = post.source || 'portal';
          if (normalizedSource === 'portal') return postSource !== 'facebook';
          return postSource === normalizedSource;
        });
      }
      if (category && category !== 'all') list = list.filter((post) => post.category === category);

      const sliced = list.slice(offset, offset + limit);
      return {
        result: true,
        data: {
          posts: clone(sliced),
          total: list.length,
          has_more: offset + sliced.length < list.length
        }
      };
    }

    if (method === 'POST') {
      const id = nextMockId();
      const isAnonymous = Boolean(body.is_anonymous ?? body.isAnonymous);
      const scopeIdVal = body.scope_id ?? body.scopeId ?? null;
      const created = {
        id,
        title: String(body.title || '').trim(),
        content: String(body.content || '').trim(),
        mentions: Array.isArray(body.mentions) ? body.mentions : [],
        scope: body.scope || 'school',
        scope_id: scopeIdVal,
        category: body.category || 'confession',
        source: 'portal',
        is_anonymous: isAnonymous,
        is_mine: true,
        can_edit: true,
        can_delete: true,
        like_count: 0,
        is_liked: false,
        comment_count: 0,
        is_pinned: false,
        created_at: new Date().toISOString(),
        edited_at: null,
        attachments: Array.isArray(body.attachments) ? clone(body.attachments) : [],
        poll: body.poll
          ? {
            id: nextMockId(),
            question: body.poll.question,
            options: (body.poll.options || []).map((opt, idx) => ({
              id: nextMockId() + idx,
              text: typeof opt === 'string' ? opt : opt.text,
              vote_count: 0,
              percentage: 0,
              is_voted: false
            }))
          }
          : null,
        author: isAnonymous ? { is_anonymous: true } : clone(me)
      };

      if (created.scope === 'clan' && created.scope_id) {
        const key = String(created.scope_id);
        state.clanPostsById[key] = [created, ...(state.clanPostsById[key] || [])];
      } else {
        state.posts = [created, ...state.posts];
      }
      return { result: true, data: clone(created) };
    }
  }

  if (pathname === '/api/community/media' && method === 'POST') {
    const url = makeSvgMediaPreview('Ảnh bài viết cộng đồng');
    return { result: true, data: { url, type: 'image' } };
  }

  const pollVoteMatch = pathname.match(/^\/api\/community\/polls\/([^/]+)\/vote$/);
  if (pollVoteMatch && method === 'POST') {
    const pollId = decodeURIComponent(pollVoteMatch[1]);
    const optionId = body.optionId;
    for (const postList of Object.values(state.clanPostsById)) {
      const target = postList.find((post) => String(post.poll?.id) === String(pollId));
      if (target?.poll) {
        target.poll.options = target.poll.options.map((opt) => {
          const isChosen = String(opt.id) === String(optionId);
          if (opt.is_voted && !isChosen) return { ...opt, is_voted: false, vote_count: Math.max(0, opt.vote_count - 1) };
          if (!opt.is_voted && isChosen) return { ...opt, is_voted: true, vote_count: opt.vote_count + 1 };
          return opt;
        });
        const totalVotes = target.poll.options.reduce((sum, opt) => sum + opt.vote_count, 0) || 1;
        target.poll.options = target.poll.options.map((opt) => ({
          ...opt,
          percentage: Math.round((opt.vote_count / totalVotes) * 100)
        }));
        return { result: true, data: clone(target.poll) };
      }
    }
    return { result: true, data: { ok: true } };
  }

  const postLikeMatch = pathname.match(/^\/api\/community\/posts\/([^/]+)\/like$/);
  if (postLikeMatch && method === 'POST') {
    const postId = decodeURIComponent(postLikeMatch[1]);
    const allLists = [state.posts, ...Object.values(state.clanPostsById)];
    for (const list of allLists) {
      const post = list.find((item) => String(item.id) === String(postId));
      if (post) {
        post.is_liked = !post.is_liked;
        post.like_count = Math.max(0, (post.like_count || 0) + (post.is_liked ? 1 : -1));
        return { result: true, data: { id: post.id, is_liked: post.is_liked, like_count: post.like_count } };
      }
    }
    return { result: true, data: { is_liked: true, like_count: 1 } };
  }

  const postCommentsMatch = pathname.match(/^\/api\/community\/posts\/([^/]+)\/comments$/);
  if (postCommentsMatch) {
    const postId = decodeURIComponent(postCommentsMatch[1]);
    if (method === 'GET') {
      return { result: true, data: clone(state.commentsByPostId[postId] || []) };
    }
    if (method === 'POST') {
      const isAnon = Boolean(body.is_anonymous ?? body.isAnonymous);
      const comment = {
        id: nextMockId(),
        parent_id: body.parent_id ?? body.parentId ?? null,
        content: String(body.content || '').trim(),
        mentions: Array.isArray(body.mentions) ? body.mentions : [],
        created_at: new Date().toISOString(),
        is_deleted: false,
        attachments: Array.isArray(body.attachments) ? clone(body.attachments) : [],
        author: isAnon ? { is_anonymous: true } : { mssv: me.mssv, name: me.name, avatar_url: me.avatar_url, is_anonymous: false }
      };
      state.commentsByPostId[postId] = [...(state.commentsByPostId[postId] || []), comment];
      for (const list of [state.posts, ...Object.values(state.clanPostsById)]) {
        const post = list.find((item) => String(item.id) === String(postId));
        if (post) post.comment_count = (post.comment_count || 0) + 1;
      }
      return { result: true, data: clone(comment) };
    }
  }

  const singleCommentMatch = pathname.match(/^\/api\/community\/posts\/([^/]+)\/comments\/([^/]+)$/);
  if (singleCommentMatch) {
    const postId = decodeURIComponent(singleCommentMatch[1]);
    const commentId = decodeURIComponent(singleCommentMatch[2]);
    const list = state.commentsByPostId[postId] || [];
    const target = list.find((c) => String(c.id) === String(commentId));
    if (method === 'PATCH' && target) {
      target.content = String(body.content ?? target.content);
      target.edited_at = new Date().toISOString();
      return { result: true, data: clone(target) };
    }
    if (method === 'DELETE' && target) {
      target.is_deleted = true;
      target.content = '[Bình luận đã bị xóa]';
      return { result: true, ok: true };
    }
  }

  const singlePostMatch = pathname.match(/^\/api\/community\/posts\/([^/]+)$/);
  if (singlePostMatch) {
    const postId = decodeURIComponent(singlePostMatch[1]);
    if (method === 'PATCH') {
      for (const list of [state.posts, ...Object.values(state.clanPostsById)]) {
        const post = list.find((item) => String(item.id) === String(postId));
        if (post) {
          if (body.title !== undefined) post.title = String(body.title);
          if (body.content !== undefined) post.content = String(body.content);
          if (body.attachments !== undefined) post.attachments = clone(body.attachments);
          if (body.is_anonymous !== undefined || body.isAnonymous !== undefined) {
            const nextAnon = Boolean(body.is_anonymous ?? body.isAnonymous);
            post.is_anonymous = nextAnon;
            post.author = nextAnon ? { is_anonymous: true } : clone(me);
          }
          post.edited_at = new Date().toISOString();
          return { result: true, data: clone(post) };
        }
      }
    }
    if (method === 'DELETE') {
      state.posts = state.posts.filter((item) => String(item.id) !== String(postId));
      for (const key of Object.keys(state.clanPostsById)) {
        state.clanPostsById[key] = state.clanPostsById[key].filter((item) => String(item.id) !== String(postId));
      }
      return { result: true, ok: true };
    }
  }

  if (pathname === '/api/community/clans') {
    if (method === 'GET') {
      return {
        result: true,
        data: clone(state.clans),
        can_create_clan: Boolean(state.presentation.can_create_clan)
      };
    }
    if (method === 'POST') {
      const id = nextMockId();
      const newClan = {
        id,
        name: String(body.name || 'CLB Mới'),
        code: String(body.code || `CLB_${id}`),
        tag: String(body.tag || 'NEW'),
        description: String(body.description || 'CLB mới tạo trong chế độ Audit Preview.'),
        avatar_url: AVATAR_ME,
        level: 1,
        xp: 0,
        member_count: 1,
        pending_request_count: 0,
        is_joined: true,
        has_pending_request: false,
        my_role: 'leader',
        role_labels: null
      };
      state.clans = [newClan, ...state.clans];
      state.clanPostsById[String(id)] = [];
      state.clanMembersById[String(id)] = [{ mssv: me.mssv, full_name: me.name, role: 'leader', contribution_points: 100, avatar_url: me.avatar_url }];
      return { result: true, data: clone(newClan) };
    }
  }

  const clanQuizMatch = pathname.match(/^\/api\/community\/clans\/([^/]+)\/quiz$/);
  if (clanQuizMatch) {
    const clanId = decodeURIComponent(clanQuizMatch[1]);
    if (method === 'GET') {
      return { result: true, data: clone(state.clanQuizById[clanId] || { enabled: false, min_correct: 0, total: 0, questions: [] }) };
    }
    if (method === 'PUT') {
      state.clanQuizById[clanId] = clone(body);
      return { result: true, data: clone(state.clanQuizById[clanId]) };
    }
  }

  const clanJoinMatch = pathname.match(/^\/api\/community\/clans\/([^/]+)\/join$/);
  if (clanJoinMatch && method === 'POST') {
    const clanId = decodeURIComponent(clanJoinMatch[1]);
    const clan = state.clans.find((c) => String(c.id) === String(clanId));
    if (clan) {
      clan.has_pending_request = true;
      clan.pending_request_count = (clan.pending_request_count || 0) + 1;
    }
    return { result: true, data: { status: 'pending', quiz_passed: true } };
  }

  const clanLeaveMatch = pathname.match(/^\/api\/community\/clans\/([^/]+)\/leave$/);
  if (clanLeaveMatch && method === 'POST') {
    const clanId = decodeURIComponent(clanLeaveMatch[1]);
    const clan = state.clans.find((c) => String(c.id) === String(clanId));
    if (clan) {
      clan.is_joined = false;
      clan.my_role = null;
      clan.member_count = Math.max(0, (clan.member_count || 1) - 1);
    }
    return { result: true, ok: true };
  }

  const clanReqReviewMatch = pathname.match(/^\/api\/community\/clans\/([^/]+)\/join-requests\/([^/]+)\/review$/);
  if (clanReqReviewMatch && method === 'POST') {
    const clanId = decodeURIComponent(clanReqReviewMatch[1]);
    const reqId = decodeURIComponent(clanReqReviewMatch[2]);
    const list = state.clanRequestsById[clanId] || [];
    const reqItem = list.find((r) => String(r.id) === String(reqId));
    state.clanRequestsById[clanId] = list.filter((r) => String(r.id) !== String(reqId));
    const clan = state.clans.find((c) => String(c.id) === String(clanId));
    if (clan) {
      clan.pending_request_count = state.clanRequestsById[clanId].length;
      if (body.action === 'approve' && reqItem) {
        clan.member_count += 1;
        state.clanMembersById[clanId] = [
          ...(state.clanMembersById[clanId] || []),
          { mssv: reqItem.mssv, full_name: reqItem.full_name, role: 'recruit', contribution_points: 0, avatar_url: reqItem.avatar_url }
        ];
      }
    }
    return { result: true, data: { reviewed: true, action: body.action } };
  }

  const clanReqsMatch = pathname.match(/^\/api\/community\/clans\/([^/]+)\/join-requests$/);
  if (clanReqsMatch) {
    const clanId = decodeURIComponent(clanReqsMatch[1]);
    if (method === 'GET') return { result: true, data: clone(state.clanRequestsById[clanId] || []) };
    if (method === 'DELETE') {
      const clan = state.clans.find((c) => String(c.id) === String(clanId));
      if (clan) clan.has_pending_request = false;
      return { result: true, ok: true };
    }
  }

  const clanMemberRoleMatch = pathname.match(/^\/api\/community\/clans\/([^/]+)\/members\/([^/]+)\/role$/);
  if (clanMemberRoleMatch && method === 'PATCH') {
    const clanId = decodeURIComponent(clanMemberRoleMatch[1]);
    const mssv = decodeURIComponent(clanMemberRoleMatch[2]);
    const list = state.clanMembersById[clanId] || [];
    const member = list.find((m) => m.mssv === mssv);
    if (member) member.role = body.role;
    return { result: true, data: clone(member || { mssv, role: body.role }) };
  }

  const clanMemberMatch = pathname.match(/^\/api\/community\/clans\/([^/]+)\/members\/([^/]+)$/);
  if (clanMemberMatch && method === 'DELETE') {
    const clanId = decodeURIComponent(clanMemberMatch[1]);
    const mssv = decodeURIComponent(clanMemberMatch[2]);
    state.clanMembersById[clanId] = (state.clanMembersById[clanId] || []).filter((m) => m.mssv !== mssv);
    return { result: true, ok: true };
  }

  const clanMembersMatch = pathname.match(/^\/api\/community\/clans\/([^/]+)\/members$/);
  if (clanMembersMatch && method === 'GET') {
    const clanId = decodeURIComponent(clanMembersMatch[1]);
    return { result: true, data: clone(state.clanMembersById[clanId] || []) };
  }

  const clanDocsMatch = pathname.match(/^\/api\/community\/clans\/([^/]+)\/documents$/);
  if (clanDocsMatch && method === 'GET') {
    const clanId = decodeURIComponent(clanDocsMatch[1]);
    const type = params.get('type') || 'all';
    const search = (params.get('search') || '').trim().toLowerCase();
    let docs = state.clanDocsById[clanId] || [];
    if (type !== 'all') docs = docs.filter((d) => d.type === type);
    if (search) docs = docs.filter((d) => d.title.toLowerCase().includes(search));
    return { result: true, data: { items: clone(docs), total: docs.length } };
  }

  const clanRolesMatch = pathname.match(/^\/api\/community\/clans\/([^/]+)\/roles$/);
  if (clanRolesMatch) {
    const clanId = decodeURIComponent(clanRolesMatch[1]);
    const clan = state.clans.find((c) => String(c.id) === String(clanId));
    if (method === 'GET') {
      const rolesObj = clan?.role_labels || {};
      const arr = Object.entries(rolesObj).map(([role_key, cfg]) => ({ role_key, ...cfg }));
      return { result: true, data: arr };
    }
    if (method === 'PUT' && clan) {
      const nextLabels = {};
      for (const item of body.roles || []) {
        nextLabels[item.role_key || item.key] = { display_name: item.display_name, color: item.color };
      }
      clan.role_labels = nextLabels;
      return { result: true, data: clone(body.roles || []) };
    }
  }

  const singleClanMatch = pathname.match(/^\/api\/community\/clans\/([^/]+)$/);
  if (singleClanMatch) {
    const clanId = decodeURIComponent(singleClanMatch[1]);
    const clan = state.clans.find((c) => String(c.id) === String(clanId));
    if (method === 'PATCH' && clan) {
      Object.assign(clan, body);
      return { result: true, data: clone(clan) };
    }
    if (method === 'DELETE') {
      state.clans = state.clans.filter((c) => String(c.id) !== String(clanId));
      return { result: true, ok: true };
    }
  }

  return null;
}

function handleLearningRoute(state, pathname, params, method, body) {
  const me = getMeSummary(state);

  if (pathname === '/api/learning/resources' && method === 'GET') {
    return { result: true, data: { courses: clone(state.learningCourses) } };
  }

  const pbMatch = pathname.match(/^\/api\/learning\/courses\/([^/]+)\/practice-bank(?:\/(.*))?$/);
  if (pbMatch) {
    const courseCode = decodeURIComponent(pbMatch[1]);
    const sub = pbMatch[2] || '';
    const bankData = state.practiceBankByCourse[courseCode];
    if (!bankData) return { result: true, data: { enabled: false } };

    if (!sub && method === 'GET') {
      const total = bankData.questions.length;
      const answered = bankData.questions.filter((q) => q.user_answer != null).length;
      const correct = bankData.questions.filter((q) => q.is_correct === true).length;
      bankData.stats = {
        total_questions: total,
        answered_count: answered,
        accuracy_percent: answered ? Math.round((correct / answered) * 100) : 0,
        wrong_count: bankData.questions.filter((q) => q.is_correct === false).length,
        bookmarked_count: bankData.questions.filter((q) => q.bookmarked).length,
        completion_percent: total ? Math.round((answered / total) * 100) : 0
      };
      return {
        result: true,
        data: {
          enabled: true,
          bank: clone(bankData.bank),
          banks: clone(bankData.banks),
          stats: clone(bankData.stats),
          chapters: clone(bankData.chapters)
        }
      };
    }
    if (sub === 'questions' && method === 'GET') {
      const chapter = params.get('chapter') || 'all';
      const filter = params.get('filter') || 'all';
      const search = (params.get('search') || '').trim().toLowerCase();
      let qs = bankData.questions;
      if (chapter !== 'all') qs = qs.filter((q) => String(q.chapter_index) === String(chapter));
      if (filter === 'wrong') qs = qs.filter((q) => q.is_correct === false);
      else if (filter === 'unanswered') qs = qs.filter((q) => q.user_answer == null);
      else if (filter === 'bookmarked') qs = qs.filter((q) => q.bookmarked);
      if (search) qs = qs.filter((q) => q.question_text.toLowerCase().includes(search));
      return { result: true, data: { questions: clone(qs) } };
    }
    if (sub === 'answer' && method === 'POST') {
      const q = bankData.questions.find((item) => String(item.id) === String(body.question_id));
      if (q) {
        q.user_answer = body.selected_answer;
        q.is_correct = body.selected_answer === q.correct_answer;
      }
      return { result: true, data: { question: clone(q), is_correct: q?.is_correct ?? false, correct_answer: q?.correct_answer, explanation: q?.explanation } };
    }
    if (sub === 'bookmark' && method === 'POST') {
      const q = bankData.questions.find((item) => String(item.id) === String(body.question_id));
      if (q) q.bookmarked = Boolean(body.bookmarked);
      return { result: true, data: { question: clone(q) } };
    }
    if (sub === 'mock-exam/start' && method === 'POST') {
      const count = Number(body.count || 50);
      return { result: true, data: { exam_id: `mock-${Date.now()}`, questions: clone(bankData.questions.slice(0, count)) } };
    }
    if (sub === 'mock-exam/submit' && method === 'POST') {
      const answers = body.answers || {};
      let correctCount = 0;
      const review = bankData.questions.map((q) => {
        const chosen = answers[q.id] ?? null;
        const ok = chosen === q.correct_answer;
        if (ok) correctCount += 1;
        return { ...clone(q), chosen, is_correct: ok };
      });
      return { result: true, data: { score_10: Number(((correctCount / (review.length || 1)) * 10).toFixed(2)), correct_count: correctCount, total_count: review.length, duration_seconds: body.duration_seconds || 0, results: review } };
    }
    if (sub === 'reset' && method === 'POST') {
      bankData.questions.forEach((q) => {
        q.user_answer = null;
        q.is_correct = null;
        if (!body.keep_bookmarks) q.bookmarked = false;
      });
      return { result: true, ok: true };
    }
  }

  const coursePostsMatch = pathname.match(/^\/api\/learning\/courses\/([^/]+)\/posts$/);
  if (coursePostsMatch) {
    const code = decodeURIComponent(coursePostsMatch[1]);
    if (method === 'GET') {
      return { result: true, data: clone(state.coursePostsByCode[code] || []) };
    }
    if (method === 'POST') {
      const post = {
        id: nextMockId(),
        kind: body.kind || 'document',
        title: String(body.title || ''),
        content: String(body.content || ''),
        url: body.url || '',
        is_mine: true,
        is_liked: false,
        like_count: 0,
        comment_count: 0,
        created_at: new Date().toISOString(),
        attachments: Array.isArray(body.attachments) ? clone(body.attachments) : [],
        author: clone(me)
      };
      state.coursePostsByCode[code] = [post, ...(state.coursePostsByCode[code] || [])];
      return { result: true, data: clone(post) };
    }
  }

  const coursePostLikeMatch = pathname.match(/^\/api\/learning\/courses\/([^/]+)\/posts\/([^/]+)\/like$/);
  if (coursePostLikeMatch && method === 'POST') {
    const code = decodeURIComponent(coursePostLikeMatch[1]);
    const postId = decodeURIComponent(coursePostLikeMatch[2]);
    const post = (state.coursePostsByCode[code] || []).find((p) => String(p.id) === String(postId));
    if (post) {
      post.is_liked = !post.is_liked;
      post.like_count = Math.max(0, (post.like_count || 0) + (post.is_liked ? 1 : -1));
      return { result: true, data: { is_liked: post.is_liked, like_count: post.like_count } };
    }
    return { result: true, data: { is_liked: true, like_count: 1 } };
  }

  const coursePostCommentsMatch = pathname.match(/^\/api\/learning\/courses\/([^/]+)\/posts\/([^/]+)\/comments$/);
  if (coursePostCommentsMatch) {
    const postId = `cp-${decodeURIComponent(coursePostCommentsMatch[2])}`;
    if (method === 'GET') return { result: true, data: clone(state.commentsByPostId[postId] || []) };
    if (method === 'POST') {
      const comment = {
        id: nextMockId(),
        parent_id: body.parent_id ?? null,
        content: String(body.content || ''),
        mentions: [],
        created_at: new Date().toISOString(),
        is_deleted: false,
        attachments: [],
        author: { mssv: me.mssv, name: me.name, avatar_url: me.avatar_url, is_anonymous: false }
      };
      state.commentsByPostId[postId] = [...(state.commentsByPostId[postId] || []), comment];
      return { result: true, data: clone(comment) };
    }
  }

  const coursePostDelMatch = pathname.match(/^\/api\/learning\/courses\/([^/]+)\/posts\/([^/]+)$/);
  if (coursePostDelMatch && method === 'DELETE') {
    const code = decodeURIComponent(coursePostDelMatch[1]);
    const postId = decodeURIComponent(coursePostDelMatch[2]);
    state.coursePostsByCode[code] = (state.coursePostsByCode[code] || []).filter((p) => String(p.id) !== String(postId));
    return { result: true, ok: true };
  }

  const quizSetsMatch = pathname.match(/^\/api\/learning\/courses\/([^/]+)\/quiz-sets$/);
  if (quizSetsMatch) {
    const code = decodeURIComponent(quizSetsMatch[1]);
    if (method === 'GET') return { result: true, data: clone(state.quizSetsByCourse[code] || []) };
    if (method === 'POST') {
      const setId = nextMockId();
      const qs = Array.isArray(body.questions) ? body.questions : [];
      const created = {
        id: setId,
        title: String(body.title || 'Bộ đề mới'),
        description: String(body.description || ''),
        question_count: qs.length || 1,
        part_count: 1,
        part_sizes: [qs.length || 1],
        minutes_per_part: Number(body.minutes_per_part || 15),
        is_mine: true,
        author: clone(me),
        progress: []
      };
      state.quizSetsByCourse[code] = [created, ...(state.quizSetsByCourse[code] || [])];
      state.quizPartsById[`${setId}:0`] = {
        set: { id: setId, title: created.title, minutes_per_part: created.minutes_per_part },
        part_index: 0,
        questions: qs.length ? qs : [{ id: nextMockId(), question: 'Câu hỏi mẫu?', option_a: 'A', option_b: 'B', option_c: 'C', option_d: 'D', correct_answer: 'A', explanation: '' }]
      };
      return { result: true, data: clone(created) };
    }
  }

  const quizPartActionMatch = pathname.match(/^\/api\/learning\/courses\/([^/]+)\/quiz-sets\/([^/]+)\/parts\/([^/]+)(?:\/(start|answer|progress))?$/);
  if (quizPartActionMatch) {
    const code = decodeURIComponent(quizPartActionMatch[1]);
    const setId = decodeURIComponent(quizPartActionMatch[2]);
    const partIndex = Number(quizPartActionMatch[3]);
    const action = quizPartActionMatch[4] || '';
    const part = state.quizPartsById[`${setId}:${partIndex}`] || {
      set: { id: Number(setId), title: 'Bộ đề trắc nghiệm', minutes_per_part: 10 },
      part_index: partIndex,
      questions: []
    };
    if (!action && method === 'GET') {
      const setItem = (state.quizSetsByCourse[code] || []).find((s) => String(s.id) === String(setId));
      const prog = setItem?.progress?.find((p) => Number(p.part_index) === partIndex) || { part_index: partIndex, review: null, test: null };
      return { result: true, data: { ...clone(part), progress: clone(prog) } };
    }
    if (action === 'start' && method === 'POST') {
      return { result: true, data: { started_at: new Date().toISOString(), part_index: partIndex, mode: body.mode || 'review', questions: clone(part.questions) } };
    }
    if (action === 'answer' && method === 'POST') {
      const q = part.questions.find((item) => String(item.id) === String(body.questionId));
      const isCorrect = q ? String(body.response).toUpperCase() === String(q.correct_answer).toUpperCase() : false;
      return { result: true, data: { is_correct: isCorrect, correct_answer: q?.correct_answer, explanation: q?.explanation || '' } };
    }
    if (action === 'progress' && method === 'POST') {
      return { result: true, data: { saved: true, completed: Boolean(body.completed), responses: clone(body.responses || {}) } };
    }
  }

  const quizSetDelMatch = pathname.match(/^\/api\/learning\/courses\/([^/]+)\/quiz-sets\/([^/]+)$/);
  if (quizSetDelMatch && method === 'DELETE') {
    const code = decodeURIComponent(quizSetDelMatch[1]);
    const setId = decodeURIComponent(quizSetDelMatch[2]);
    state.quizSetsByCourse[code] = (state.quizSetsByCourse[code] || []).filter((s) => String(s.id) !== String(setId));
    return { result: true, ok: true };
  }

  if (pathname.includes('/guides/') || pathname.endsWith('/guide')) {
    if (pathname.endsWith('/guide')) {
      return {
        result: true,
        data: {
          available: true,
          lessons: [
            { id: 'bai-2', title: 'Hướng dẫn triển khai Node.js + Nginx trên EC2', steps: [{ id: 'step-1', title: 'Cài đặt Node.js LTS & Nginx', done: true }, { id: 'step-2', title: 'Cấu hình reverse proxy', done: false }] }
          ]
        }
      };
    }
    if (pathname.endsWith('/progress')) {
      return { result: true, data: { completedSteps: ['step-1'], workdir: '/home/ubuntu/bdu-app' } };
    }
    return { result: true, data: { ok: true, passed: true, token: 'audit-lab-key' } };
  }

  return null;
}

export async function handleAuditPreviewRequest(path, { method = 'GET', body, token, responseType = 'json' } = {}) {
  if (!isAuditPreviewActive()) {
    throw new Error('Audit preview is not active.');
  }

  const upperMethod = String(method || 'GET').toUpperCase();
  const { pathname, params } = parseUrl(path);
  const parsedBody = parseBody(body);

  assertGroupNotInMaintenance(pathname);

  const state = getMockState();
  const me = getMeSummary(state);

  // 1. System / Status / Auth
  if (pathname === '/api/status') {
    return {
      result: true,
      ok: true,
      data: {
        maintenance: false,
        title: '',
        message: '',
        groups: clone(state.maintenanceGroups)
      }
    };
  }
  if (pathname === '/api/version') {
    return { result: true, buildId: 'audit-preview-local', version: 'audit-preview' };
  }
  if (pathname === '/api/telemetry/events') {
    return { result: true, ok: true };
  }
  if (pathname === '/api/login') {
    const session = getAuditPreviewSession();
    return {
      result: true,
      token: AUDIT_PREVIEW_TOKEN,
      refresh_token: session.refreshToken,
      expiresAt: session.expiresAt,
      user: session.user
    };
  }

  // 2. Academics
  if (pathname === '/api/grades') {
    return { result: true, data: clone(state.grades) };
  }
  if (pathname === '/api/profile') {
    const student = findStudent(params.get('mssv') || params.get('idsv') || '24050126');
    const majorName = student.faculty_code === 'KT' ? 'Quản trị kinh doanh' : 'Công nghệ thông tin';
    const profileFields = {
      student_image: student.avatar_url,
      ho_ten: student.full_name,
      ma_sinh_vien: student.mssv,
      ngay_sinh: '15/08/2006',
      gioi_tinh: student.mssv === '24050188' || student.mssv === '24050144' ? 'Nữ' : 'Nam',
      noi_sinh: 'Bình Dương',
      email: `${student.mssv}@student.bdu.edu.vn`,
      dien_thoai: '0909 123 456',
      ma_lop: student.class_code,
      ten_lop: student.class_code,
      ten_khoa: student.ten_khoa,
      nien_khoa: student.nien_khoa,
      bac_he_dao_tao: 'Đại học chính quy',
      ten_nganh: majorName,
      ten_chuyen_nganh: majorName,
      chuyen_nganh: majorName,
      ten_co_van_hoc_tap: 'ThS. Lê Hoàng Minh',
      ma_co_van_hoc_tap: 'GV.TH012',
      dia_chi: '504 Đại lộ Bình Dương, P. Hiệp Thành, TP. Thủ Dầu Một, Bình Dương',
      trang_thai: 'Đang học'
    };
    return { result: true, ...profileFields, data: profileFields };
  }
  if (pathname === '/api/schedule') {
    const semesterCode = params.get('hoc_ky') || params.get('semester') || parsedBody.hoc_ky || null;
    return { result: true, data: buildSchedulePayload(semesterCode) };
  }
  if (pathname === '/api/rankings/me') {
    return { result: true, data: buildRankingsMe() };
  }
  if (pathname === '/api/rankings/leaderboard') {
    return {
      result: true,
      data: buildLeaderboard(params.get('scope') || 'school', params.get('metric') || 'gpa')
    };
  }

  // 3. Identity & Students
  if (pathname === '/api/students/me/presentation') {
    if (upperMethod === 'GET') {
      return { result: true, data: clone(state.presentation) };
    }
    if (upperMethod === 'PUT') {
      const requestedRaw = parsedBody.selected_title_ids ?? parsedBody.selectedTitleIds;
      const requestedIds = Array.isArray(requestedRaw) ? requestedRaw : [];
      const availableMap = new Map(state.presentation.available_titles.map((item) => [item.id, item]));
      const nextIds = requestedIds.filter((id) => availableMap.has(id)).slice(0, state.presentation.max_titles);
      state.presentation.selected_title_ids = nextIds;
      state.presentation.selected_titles = nextIds.map((id) => availableMap.get(id));
      state.posts.forEach((post) => {
        if (post.is_mine && !post.is_anonymous && post.author) {
          post.author.titles = clone(state.presentation.selected_titles);
        }
      });
      return { result: true, data: clone(state.presentation) };
    }
  }

  if (pathname === '/api/identity/frames' && upperMethod === 'GET') {
    return { result: true, data: { frames: clone(FRAME_CATALOG), access: clone(state.presentation.frame_access) } };
  }

  if (pathname === '/api/students/me/cosmetics/frame' && upperMethod === 'PUT') {
    state.presentation.equipped_frame_id = parsedBody.frame_id ?? parsedBody.frameId ?? null;
    state.posts.forEach((post) => {
      if (post.is_mine && !post.is_anonymous && post.author) {
        post.author.equipped_frame_id = state.presentation.equipped_frame_id;
      }
    });
    return { result: true, data: clone(state.presentation) };
  }

  if (pathname === '/api/me/avatar') {
    if (upperMethod === 'POST') {
      const nextUrl = makeSvgMediaPreview('Avatar đã cập nhật');
      state.presentation.avatar_url = nextUrl;
      state.presentation.avatar_source = 'custom';
      return { result: true, data: { avatar_url: nextUrl, avatar_source: 'custom' } };
    }
    if (upperMethod === 'DELETE') {
      state.presentation.avatar_url = AVATAR_ME;
      state.presentation.avatar_source = 'bdu';
      return { result: true, data: { avatar_url: AVATAR_ME, avatar_source: 'bdu' } };
    }
  }

  if (pathname === '/api/students/search' && upperMethod === 'GET') {
    const q = (params.get('q') || '').trim().toLowerCase();
    const limit = Number(params.get('limit') || 8);
    const items = STUDENTS_DIRECTORY.filter(
      (s) => !q || s.mssv.toLowerCase().includes(q) || s.full_name.toLowerCase().includes(q)
    ).slice(0, limit);
    return { result: true, data: items.map((s) => ({ mssv: s.mssv, full_name: s.full_name, class_code: s.class_code, avatar_url: s.avatar_url })) };
  }

  const studentProfileMatch = pathname.match(/^\/api\/students\/([^/]+)\/profile$/);
  if (studentProfileMatch && upperMethod === 'GET') {
    return { result: true, data: toPublicStudent(findStudent(decodeURIComponent(studentProfileMatch[1]))) };
  }

  // 4. Notifications & Reminders
  if (pathname === '/api/notifications/unread-count' && upperMethod === 'GET') {
    const unread = state.notifications.filter((n) => !n.is_read).length;
    return { result: true, data: { unread } };
  }
  if (pathname === '/api/notifications/read-all' && upperMethod === 'POST') {
    state.notifications.forEach((n) => { n.is_read = true; });
    return { result: true, data: { ok: true } };
  }
  const notifReadMatch = pathname.match(/^\/api\/notifications\/([^/]+)\/read$/);
  if (notifReadMatch && upperMethod === 'POST') {
    const id = decodeURIComponent(notifReadMatch[1]);
    const item = state.notifications.find((n) => String(n.id) === String(id));
    if (item) item.is_read = true;
    return { result: true, data: clone(item || { id, is_read: true }) };
  }
  if (pathname === '/api/notifications' && upperMethod === 'GET') {
    const limit = Number(params.get('limit') || 20);
    const offset = Number(params.get('offset') || 0);
    return { result: true, data: { items: clone(state.notifications.slice(offset, offset + limit)) } };
  }

  if (pathname === '/api/reminders/prefs') {
    return { result: true, data: clone(state.reminderPrefs) };
  }
  if (pathname === '/api/reminders/consent' && upperMethod === 'POST') {
    state.reminderPrefs.consented = true;
    return { result: true, data: clone(state.reminderPrefs) };
  }
  if (pathname === '/api/reminders/revoke' && upperMethod === 'POST') {
    state.reminderPrefs.consented = false;
    state.reminderPrefs.discord_linked = false;
    return { result: true, data: clone(state.reminderPrefs) };
  }
  if (pathname === '/api/reminders/discord/code' && upperMethod === 'POST') {
    return { result: true, data: { code: 'BDU-AUDIT-2405', expires_in: 600 } };
  }
  if (pathname === '/api/reminders/discord/oauth-url' && upperMethod === 'POST') {
    return { result: true, data: { url: 'https://discord.com/oauth2/authorize?client_id=audit-preview' } };
  }
  if (pathname === '/api/reminders/discord/link' && upperMethod === 'DELETE') {
    state.reminderPrefs.discord_linked = false;
    state.reminderPrefs.discord_username = '';
    return { result: true, data: clone(state.reminderPrefs) };
  }
  if (pathname === '/api/reminders/discord/test' && upperMethod === 'POST') {
    return { result: true, data: { ok: true, sent: true } };
  }

  // 5. Community & Learning
  if (pathname.startsWith('/api/community/')) {
    const handled = handleCommunityRoute(state, pathname, params, upperMethod, parsedBody);
    if (handled) return handled;
  }
  if (pathname.startsWith('/api/learning/')) {
    const handled = handleLearningRoute(state, pathname, params, upperMethod, parsedBody);
    if (handled) return handled;
  }

  // 6. Vocab
  if (pathname === '/api/vocab/themes' && upperMethod === 'GET') {
    return { result: true, data: clone(state.vocab.themes) };
  }
  const vocabThemeSetsMatch = pathname.match(/^\/api\/vocab\/themes\/([^/]+)\/sets$/);
  if (vocabThemeSetsMatch && upperMethod === 'GET') {
    const slug = decodeURIComponent(vocabThemeSetsMatch[1]);
    return { result: true, data: clone(state.vocab.setsByTheme[slug] || []) };
  }
  const vocabThemeMatch = pathname.match(/^\/api\/vocab\/themes\/([^/]+)$/);
  if (vocabThemeMatch && upperMethod === 'GET') {
    const slug = decodeURIComponent(vocabThemeMatch[1]);
    return { result: true, data: clone(state.vocab.themes.find((t) => t.slug === slug) || null) };
  }
  const vocabSetWordsMatch = pathname.match(/^\/api\/vocab\/sets\/([^/]+)\/words$/);
  if (vocabSetWordsMatch && upperMethod === 'GET') {
    const setId = decodeURIComponent(vocabSetWordsMatch[1]);
    const setObj = Object.values(state.vocab.setsByTheme).flat().find((s) => s.id === setId) || null;
    let words = getVocabWordsForSet(state, setId);
    const q = (params.get('q') || '').trim().toLowerCase();
    const status = params.get('status') || '';
    if (q) words = words.filter((w) => w.term.toLowerCase().includes(q) || w.meaning.toLowerCase().includes(q));
    if (status === 'known' || status === 'learning') words = words.filter((w) => w.progress === status);
    return { result: true, data: { set: clone(setObj), words: clone(words) } };
  }
  const vocabSetMatch = pathname.match(/^\/api\/vocab\/sets\/([^/]+)$/);
  if (vocabSetMatch && upperMethod === 'GET') {
    const setId = decodeURIComponent(vocabSetMatch[1]);
    const setObj = Object.values(state.vocab.setsByTheme).flat().find((s) => s.id === setId) || null;
    return { result: true, data: clone(setObj) };
  }
  if (pathname === '/api/vocab/progress' && upperMethod === 'POST') {
    const word = findVocabWord(state, parsedBody.word_id);
    if (word) {
      word.progress = parsedBody.status || 'known';
      word.known_at = word.progress === 'known' ? new Date().toISOString() : null;
    }
    return { result: true, data: { word_id: parsedBody.word_id, status: word?.progress || parsedBody.status } };
  }
  if (pathname === '/api/vocab/progress/batch' && upperMethod === 'POST') {
    for (const item of parsedBody.items || []) {
      const word = findVocabWord(state, item.word_id);
      if (word) {
        word.progress = item.status || 'known';
        word.known_at = word.progress === 'known' ? new Date().toISOString() : null;
      }
    }
    return { result: true, data: { updated: (parsedBody.items || []).length } };
  }
  if (pathname === '/api/vocab/review/summary' && upperMethod === 'GET') {
    const all = computeVocabDueWords(state);
    const knownCount = all.filter((w) => w.progress === 'known').length;
    return {
      result: true,
      data: {
        due_day: all.filter((w) => w.due_bucket === 'due_day').length,
        due_week: all.length,
        due_month: knownCount,
        mastered: Math.max(1, knownCount - 2),
        known_total: knownCount
      }
    };
  }
  if (pathname === '/api/vocab/review/words' && upperMethod === 'GET') {
    const all = computeVocabDueWords(state);
    const limit = Number(params.get('limit') || 20);
    return { result: true, data: clone(all.slice(0, limit)) };
  }
  if (pathname === '/api/vocab/review' && upperMethod === 'POST') {
    const word = findVocabWord(state, parsedBody.word_id);
    if (word && parsedBody.result === 'correct') {
      word.progress = 'known';
      word.known_at = new Date().toISOString();
    }
    return { result: true, data: { ok: true, word_id: parsedBody.word_id } };
  }

  // 7. Grammar
  if (pathname === '/api/grammar/groups' && upperMethod === 'GET') {
    return { result: true, data: clone(state.grammar.groups) };
  }
  const grammarPathMatch = pathname.match(/^\/api\/grammar\/paths\/([^/]+)$/);
  if (grammarPathMatch && upperMethod === 'GET') {
    const pathId = decodeURIComponent(grammarPathMatch[1]);
    return { result: true, data: clone(state.grammar.lessonsByPath[pathId] || null) };
  }
  const grammarLessonMatch = pathname.match(/^\/api\/grammar\/lessons\/([^/]+)$/);
  if (grammarLessonMatch && upperMethod === 'GET') {
    const lessonId = decodeURIComponent(grammarLessonMatch[1]);
    return { result: true, data: clone(state.grammar.lessonDetails[lessonId] || null) };
  }
  if (pathname === '/api/grammar/answer' && upperMethod === 'POST') {
    const q = findGrammarQuestion(state, parsedBody.lesson_id, parsedBody.question_id);
    const correct = q ? isAnswerCorrect(q.type, parsedBody.response, q.correct_answer) : false;
    return {
      result: true,
      data: {
        question_id: parsedBody.question_id,
        correct,
        correct_answer: q?.correct_answer || '',
        explanation: q?.explanation || ''
      }
    };
  }
  if ((pathname === '/api/grammar/progress' || pathname === '/api/grammar/extra-progress') && upperMethod === 'POST') {
    const detail = state.grammar.lessonDetails[parsedBody.lesson_id];
    if (detail) {
      const targetKey = pathname.endsWith('/extra-progress') ? 'extra_progress' : 'progress';
      detail[targetKey] = {
        answered: Number(parsedBody.answered || 0),
        correct_count: Number(parsedBody.correct_count || 0),
        best_correct: Number(parsedBody.correct_count || 0),
        best_total: Number(parsedBody.answered || 0),
        attempts: (detail[targetKey]?.attempts || 0) + 1,
        completed_at: parsedBody.completed ? new Date().toISOString() : null,
        responses: clone(parsedBody.responses || [])
      };
    }
    return { result: true, data: { saved: true } };
  }

  // 8. TTCDS
  if (pathname === '/api/ttcds/capabilities' && upperMethod === 'GET') {
    const enabled = state.scenario === 'ttcds';
    return { result: true, can_access: enabled, level: enabled ? 'mentor' : null };
  }
  if (pathname === '/api/ttcds/groups') {
    if (upperMethod === 'GET') return { result: true, data: clone(state.ttcdsGroups) };
    if (upperMethod === 'POST') {
      const group = {
        id: nextMockId(),
        name: String(parsedBody.name || 'Nhóm mới'),
        mentor: String(parsedBody.mentor || me.name),
        member_count: 0
      };
      state.ttcdsGroups = [group, ...state.ttcdsGroups];
      state.ttcdsGroupMembers[String(group.id)] = [];
      return { result: true, data: clone(group) };
    }
  }
  const ttcdsGroupMembersMatch = pathname.match(/^\/api\/ttcds\/groups\/([^/]+)\/members(?:\/([^/]+))?$/);
  if (ttcdsGroupMembersMatch) {
    const groupId = decodeURIComponent(ttcdsGroupMembersMatch[1]);
    const mssv = ttcdsGroupMembersMatch[2] ? decodeURIComponent(ttcdsGroupMembersMatch[2]) : '';
    const list = state.ttcdsGroupMembers[groupId] || [];
    if (upperMethod === 'GET') {
      return { result: true, data: list.map((item) => ({ ...toPublicStudent(findStudent(item.mssv)), note: item.note || '' })) };
    }
    if (upperMethod === 'POST') {
      const entry = { mssv: String(parsedBody.mssv || '').trim().toUpperCase(), note: parsedBody.note || '' };
      if (entry.mssv && !list.some((item) => item.mssv === entry.mssv)) {
        state.ttcdsGroupMembers[groupId] = [...list, entry];
      }
      const grp = state.ttcdsGroups.find((g) => String(g.id) === String(groupId));
      if (grp) grp.member_count = state.ttcdsGroupMembers[groupId].length;
      return { result: true, data: toPublicStudent(findStudent(entry.mssv)) };
    }
    if (upperMethod === 'DELETE' && mssv) {
      state.ttcdsGroupMembers[groupId] = list.filter((item) => item.mssv !== mssv);
      const grp = state.ttcdsGroups.find((g) => String(g.id) === String(groupId));
      if (grp) grp.member_count = state.ttcdsGroupMembers[groupId].length;
      return { result: true, ok: true };
    }
  }
  const ttcdsGroupDelMatch = pathname.match(/^\/api\/ttcds\/groups\/([^/]+)$/);
  if (ttcdsGroupDelMatch && upperMethod === 'DELETE') {
    const groupId = decodeURIComponent(ttcdsGroupDelMatch[1]);
    state.ttcdsGroups = state.ttcdsGroups.filter((g) => String(g.id) !== String(groupId));
    return { result: true, ok: true };
  }
  if (pathname === '/api/ttcds/students/search' && upperMethod === 'GET') {
    const q = (params.get('q') || '').trim().toLowerCase();
    const limit = Number(params.get('limit') || 20);
    const items = STUDENTS_DIRECTORY.filter(
      (s) => !q || s.mssv.toLowerCase().includes(q) || s.full_name.toLowerCase().includes(q)
    ).slice(0, limit);
    return { result: true, data: { items: items.map(toPublicStudent), total: items.length } };
  }
  const ttcdsAttMatch = pathname.match(/^\/api\/ttcds\/students\/([^/]+)\/diem-danh$/);
  if (ttcdsAttMatch && upperMethod === 'GET') {
    return {
      result: true,
      data: {
        items: [
          { date: '2026-12-03', course: 'INF1003 - Nhập môn Điện toán đám mây', status: 'Có mặt' },
          { date: '2026-12-01', course: 'INT1312 - Lập trình Web nâng cao', status: 'Có mặt' }
        ]
      }
    };
  }
  const ttcdsStudentMatch = pathname.match(/^\/api\/ttcds\/students\/([^/]+)$/);
  if (ttcdsStudentMatch && upperMethod === 'GET') {
    return { result: true, data: buildTtcStudentDetail(decodeURIComponent(ttcdsStudentMatch[1])) };
  }

  // 9. Tools (Survey, Training Score, Enrollment, WordFmt, English)
  if (pathname === '/api/survey/forms' && upperMethod === 'GET') {
    return { result: true, data: { items: clone(state.surveyCourses) } };
  }
  if (pathname === '/api/survey/runs' && upperMethod === 'POST') {
    const selected = Array.isArray(parsedBody.selectedSurveys) ? parsedBody.selectedSurveys : [];
    state.surveyCourses.forEach((course) => {
      if (selected.includes(course.surveyKey)) course.completed = true;
    });
    return {
      result: true,
      data: {
        runId: `survey-preview-${Date.now()}`,
        status: 'success',
        completedKeys: selected,
        logs: selected.map((key) => ({ time: new Date().toISOString(), text: `Đã hoàn thành đánh giá mẫu ${key} (Audit Preview)` }))
      }
    };
  }
  if (pathname.startsWith('/api/survey/runs/')) {
    return { result: true, data: { status: 'success', logs: [] } };
  }

  if (pathname === '/api/training-score/semesters' && upperMethod === 'GET') {
    return {
      result: true,
      data: {
        items: [
          { hocKy: 20252, tenHocKy: 'Học kỳ 2 - Năm học 2025-2026', hienThiDiem: true },
          { hocKy: 20251, tenHocKy: 'Học kỳ 1 - Năm học 2025-2026', hienThiDiem: false }
        ]
      }
    };
  }
  if (pathname === '/api/training-score/criteria' && upperMethod === 'GET') {
    return { result: true, data: buildTrainingCriteria(state) };
  }
  if (pathname === '/api/training-score/cds-sync' && upperMethod === 'POST') {
    state.trainingSelection.bonus616 = 10;
    return { result: true, data: { synced: true, bonus616: 10, message: 'Đã đồng bộ 10 điểm CĐS (Audit Preview).' } };
  }
  if (pathname === '/api/training-score/submit' && upperMethod === 'POST') {
    state.trainingSelection = {
      ...state.trainingSelection,
      ...parsedBody
    };
    return { result: true, data: { saved: true, selection: clone(state.trainingSelection) } };
  }

  if (pathname === '/api/enrollment/priority') {
    if (upperMethod === 'GET') return { result: true, data: { items: clone(state.enrollmentPriority) } };
    if (upperMethod === 'PUT') {
      state.enrollmentPriority = clone(parsedBody.items || []);
      return { result: true, data: { items: clone(state.enrollmentPriority) } };
    }
  }
  if (pathname === '/api/enrollment/schedule' && upperMethod === 'GET') {
    return {
      result: true,
      data: {
        semesterKey: '20261',
        semesterLabel: 'Học kỳ 1 · Năm học 2026–2027',
        hours: { open: '07:00', close: '21:00' },
        cohortYear: 2024,
        studentClass: '24TH01',
        primary: {
          roundId: 'dot1',
          roundLabel: 'Đợt 1',
          label: 'Đăng ký chính thức Khóa 24',
          date: '2026-12-20',
          opensAt: '2026-12-20T07:00',
          closesAt: '2026-12-20T21:00'
        },
        supplementary: {
          roundId: 'bo_sung',
          roundLabel: 'Đợt bổ sung',
          label: 'Đăng ký bổ sung & điều chỉnh',
          from: '2026-12-22',
          to: '2026-12-26',
          opensAt: '2026-12-22T07:00',
          closesAt: '2026-12-26T21:00'
        }
      }
    };
  }
  if (pathname === '/api/enrollment/filters' && upperMethod === 'GET') {
    return {
      result: true,
      data: {
        filters: [
          { value: 2, label: 'Môn trong CTĐT kế hoạch', isDefault: true },
          { value: 10, label: 'Lọc theo môn học' },
          { value: 0, label: 'Môn mở theo lớp sinh viên' },
          { value: 6, label: 'Môn chưa học trong CTĐT kế hoạch' },
          { value: 1, label: 'Môn cần học lại (đã rớt)' },
          { value: 3, label: 'Lọc theo khoa quản lý môn học' },
          { value: 4, label: 'Lọc theo lớp' }
        ]
      }
    };
  }
  if (pathname === '/api/enrollment/catalog' && upperMethod === 'GET') {
    return {
      result: true,
      data: {
        hocKyDangKy: 'Học kỳ 1 - Năm học 2026-2027',
        dienGiaiEnableChung: 'Cổng đăng ký mô phỏng (Audit Preview)',
        trongThoiGianDangKy: true,
        dsNhomTo: [
          {
            maMon: 'INT1401',
            tenMon: 'Trí tuệ nhân tạo ứng dụng',
            soTc: 3,
            idToHoc: 'TO-INT1401-01',
            nhomTo: '01',
            lop: '24TH01',
            tkb: 'Thứ 3, tiết 1 -> 3, P.A302',
            slCp: 45,
            slCl: 18,
            enable: true,
            isCtdt: true,
            isChctdt: true,
            isRot: false,
            dsLop: ['24TH01'],
            dsKhoa: ['TH']
          },
          {
            maMon: 'INT1415',
            tenMon: 'Kiểm thử và Đảm bảo chất lượng phần mềm',
            soTc: 3,
            idToHoc: 'TO-INT1415-01',
            nhomTo: '01',
            lop: '24TH01',
            tkb: 'Thứ 5, tiết 7 -> 9, PM.B201',
            slCp: 40,
            slCl: 24,
            enable: true,
            isCtdt: true,
            isChctdt: true,
            isRot: false,
            dsLop: ['24TH01'],
            dsKhoa: ['TH']
          },
          {
            maMon: 'INF1003',
            tenMon: 'Nhập môn Điện toán đám mây',
            soTc: 3,
            idToHoc: 'TO-INF1003-01',
            nhomTo: '01',
            lop: '24TH01',
            tkb: 'Thứ 2, tiết 1 -> 3, P.A304',
            slCp: 50,
            slCl: 12,
            enable: true,
            isCtdt: true,
            isChctdt: false,
            isRot: false,
            dsLop: ['24TH01'],
            dsKhoa: ['TH']
          }
        ]
      }
    };
  }
  if (pathname === '/api/enrollment/registered' && upperMethod === 'GET') {
    return {
      result: true,
      data: {
        dsKqdkmh: clone(state.enrollmentRegistered),
        soTinChiMin: 14
      }
    };
  }
  if (pathname === '/api/enrollment/withdraw' && upperMethod === 'POST') {
    state.enrollmentRegistered = state.enrollmentRegistered.filter((r) => r.to_hoc?.id_to_hoc !== parsedBody.id_to_hoc);
    return { result: true, data: { ok: true } };
  }
  if (pathname === '/api/enrollment/session' && upperMethod === 'GET') {
    return { result: true, data: { valid: true, expiresAt: Date.now() + 3600_000 } };
  }
  if (pathname === '/api/enrollment/runs/latest' && upperMethod === 'GET') {
    return { result: true, data: null };
  }

  if (pathname === '/api/wordfmt/scan-cover') {
    return {
      result: true,
      cover: { title: 'BÁO CÁO ĐỒ ÁN MÔN HỌC', studentName: me.name, mssv: me.mssv, classCode: '24TH01', lecturer: 'ThS. Lê Hoàng Minh' }
    };
  }
  if (pathname === '/api/wordfmt/preview' || pathname.startsWith('/api/wordfmt/preview/')) {
    return {
      result: true,
      preview: {
        sections: [{ heading: 'CHƯƠNG 1. TỔNG QUAN HỆ THỐNG', level: 1 }, { heading: '1.1. Mục tiêu đề tài', level: 2 }],
        wordCount: 2480,
        pageEstimate: 12,
        issues: []
      }
    };
  }
  if (pathname === '/api/wordfmt/format') {
    return {
      result: true,
      filename: 'bao-cao-chuan-hoa-bdu.docx',
      downloadUrl: '/api/wordfmt/download/bao-cao-chuan-hoa-bdu.docx',
      stats: { headingsNormalized: 8, paragraphsFixed: 42 }
    };
  }
  if (responseType === 'blob' || pathname.startsWith('/api/wordfmt/download/')) {
    return new Blob(['BDU Audit Preview Document'], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  if (pathname === '/api/english/answers') {
    if (upperMethod === 'GET') return { result: true, data: [] };
    if (upperMethod === 'POST') return { result: true, data: { id: nextMockId(), ...parsedBody } };
  }
  if (pathname === '/api/english/login' && upperMethod === 'POST') {
    return { result: true, data: { sessionId: 'english-preview-1', courses: [{ id: 101, fullname: 'Tiếng Anh Chuyên Ngành CNTT (Audit Preview)' }] } };
  }

  // Safe generic fallback for any other /api/* request in Audit Preview
  return { result: true, data: null };
}
