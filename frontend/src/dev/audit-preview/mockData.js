import { getAuditPreviewScenario } from './index.js';

function makeSvgAvatar(initials, bgStart, bgEnd) {
  const safe = String(initials || 'SV').slice(0, 3);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${bgStart}"/><stop offset="100%" stop-color="${bgEnd}"/></linearGradient></defs><rect width="120" height="120" rx="28" fill="url(#g)"/><circle cx="96" cy="24" r="18" fill="rgba(255,255,255,0.14)"/><text x="60" y="72" text-anchor="middle" font-family="system-ui,Segoe UI,sans-serif" font-size="44" font-weight="800" fill="#ffffff">${safe}</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function makeSvgBanner(title, subtitle, accentA, accentB) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 420"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="${accentA}"/><stop offset="100%" stop-color="${accentB}"/></linearGradient></defs><rect width="800" height="420" rx="24" fill="url(#bg)"/><rect x="28" y="28" width="744" height="364" rx="18" fill="rgba(15,23,42,0.22)" stroke="rgba(255,255,255,0.28)" stroke-width="2"/><text x="60" y="135" font-family="system-ui,Segoe UI,sans-serif" font-size="22" font-weight="700" fill="#fde047">BDU TỰ HỌC · AUDIT PREVIEW</text><text x="60" y="205" font-family="system-ui,Segoe UI,sans-serif" font-size="38" font-weight="800" fill="#ffffff">${title}</text><text x="60" y="255" font-family="system-ui,Segoe UI,sans-serif" font-size="22" font-weight="500" fill="#e2e8f0">${subtitle}</text><rect x="60" y="300" width="210" height="44" rx="10" fill="#ffffff"/><text x="165" y="329" text-anchor="middle" font-family="system-ui,Segoe UI,sans-serif" font-size="18" font-weight="800" fill="#0f172a">Tài liệu học tập BDU</text></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export const AVATAR_ME = makeSvgAvatar('VĐ', '#1d4ed8', '#7c3aed');
export const AVATAR_KHOA = makeSvgAvatar('MK', '#059669', '#0284c7');
export const AVATAR_HAN = makeSvgAvatar('NH', '#db2777', '#9333ea');
export const AVATAR_NAM = makeSvgAvatar('HN', '#d97706', '#dc2626');
export const AVATAR_VY = makeSvgAvatar('TV', '#0891b2', '#2563eb');
export const AVATAR_BAO = makeSvgAvatar('GB', '#4f46e5', '#0f766e');

const POST_STUDY_IMAGE = makeSvgBanner(
  'Lộ trình ôn thi CSDL & Cloud INF1003',
  'Sơ đồ tổng hợp SQL, Indexing, Transaction & EC2/Nginx',
  '#1e3a8a',
  '#6d28d9'
);

export const FRAME_CATALOG = [
  { id: 'frame:violet-1', key: 'violet-1', label: 'Tử Tinh Sơ Khai', description: 'Khung fantasy bộ Tử Tinh.', rarity: 'common', collection: 'violet', asset_url: '/assets/frames/violet-1.webp', unlock_hint: 'Mở khóa khi đạt 20 tín chỉ', metadata: { collection: 'violet', asset_url: '/assets/frames/violet-1.webp', unlock_hint: 'Mở khóa khi đạt 20 tín chỉ' } },
  { id: 'frame:violet-2', key: 'violet-2', label: 'Tử Vũ Khai Hoa', description: 'Khung fantasy bộ Tử Tinh.', rarity: 'rare', collection: 'violet', asset_url: '/assets/frames/violet-2.webp', unlock_hint: 'Mở khóa khi đạt GPA >= 3.20', metadata: { collection: 'violet', asset_url: '/assets/frames/violet-2.webp', unlock_hint: 'Mở khóa khi đạt GPA >= 3.20' } },
  { id: 'frame:violet-3', key: 'violet-3', label: 'Tử Miện Huyền Quang', description: 'Khung fantasy bộ Tử Tinh.', rarity: 'epic', collection: 'violet', asset_url: '/assets/frames/violet-3.webp', unlock_hint: 'Hoàn thành 50 tín chỉ', metadata: { collection: 'violet', asset_url: '/assets/frames/violet-3.webp', unlock_hint: 'Hoàn thành 50 tín chỉ' } },
  { id: 'frame:violet-4', key: 'violet-4', label: 'Tử Tinh Hộ Giới', description: 'Khung fantasy bộ Tử Tinh.', rarity: 'epic', collection: 'violet', asset_url: '/assets/frames/violet-4.webp', unlock_hint: 'Top 5 Viện / Khoa', metadata: { collection: 'violet', asset_url: '/assets/frames/violet-4.webp', unlock_hint: 'Top 5 Viện / Khoa' } },
  { id: 'frame:violet-5', key: 'violet-5', label: 'Tử Vương Tinh Vực', description: 'Khung fantasy bộ Tử Tinh.', rarity: 'legendary', collection: 'violet', asset_url: '/assets/frames/violet-5.webp', unlock_hint: 'Top 1 toàn trường', metadata: { collection: 'violet', asset_url: '/assets/frames/violet-5.webp', unlock_hint: 'Top 1 toàn trường' } },
  { id: 'frame:relic-1', key: 'relic-1', label: 'Hổ Phách Hỏa Tinh', description: 'Khung fantasy bộ Thánh Vật.', rarity: 'epic', collection: 'relic', asset_url: '/assets/frames/relic-1.webp', unlock_hint: 'Chia sẻ tài liệu học tập', metadata: { collection: 'relic', asset_url: '/assets/frames/relic-1.webp', unlock_hint: 'Chia sẻ tài liệu học tập' } },
  { id: 'frame:relic-2', key: 'relic-2', label: 'Kim Tinh Vương Miện', description: 'Khung fantasy bộ Thánh Vật.', rarity: 'legendary', collection: 'relic', asset_url: '/assets/frames/relic-2.webp', unlock_hint: 'Đạt 3.80 GPA học kỳ', metadata: { collection: 'relic', asset_url: '/assets/frames/relic-2.webp', unlock_hint: 'Đạt 3.80 GPA học kỳ' } },
  { id: 'frame:relic-3', key: 'relic-3', label: 'Bạch Dực Hồng Tâm', description: 'Khung fantasy bộ Thánh Vật.', rarity: 'legendary', collection: 'relic', asset_url: '/assets/frames/relic-3.webp', unlock_hint: 'Thành tích cộng đồng xuất sắc', metadata: { collection: 'relic', asset_url: '/assets/frames/relic-3.webp', unlock_hint: 'Thành tích cộng đồng xuất sắc' } },
  { id: 'frame:relic-4', key: 'relic-4', label: 'Thạch Ấn Cổ Vệ', description: 'Khung fantasy bộ Thánh Vật.', rarity: 'common', collection: 'relic', asset_url: '/assets/frames/relic-4.webp', unlock_hint: 'Gia nhập CLB học tập', metadata: { collection: 'relic', asset_url: '/assets/frames/relic-4.webp', unlock_hint: 'Gia nhập CLB học tập' } },
  { id: 'frame:relic-5', key: 'relic-5', label: 'Đồng Giáp Lam Quang', description: 'Khung fantasy bộ Thánh Vật.', rarity: 'rare', collection: 'relic', asset_url: '/assets/frames/relic-5.webp', unlock_hint: 'Hoàn thành 10 bài luyện ngữ pháp', metadata: { collection: 'relic', asset_url: '/assets/frames/relic-5.webp', unlock_hint: 'Hoàn thành 10 bài luyện ngữ pháp' } }
];

const TITLES_CATALOG = {
  'member:bdu': { id: 'member:bdu', label: 'Sinh viên BDU', detail: 'Thành viên cộng đồng Đại học Bình Dương', tone: 'member' },
  'title:hoc-ba': { id: 'title:hoc-ba', label: '#Học bá', detail: 'Thành tích học tập nổi bật toàn khóa', tone: 'emerald', rarity: 'epic', asset_key: 'tinh-hoa-bdu' },
  'title:pha-vo-gioi-han': { id: 'title:pha-vo-gioi-han', label: '#Phá vỡ giới hạn', detail: 'Vượt ngưỡng tín chỉ & điểm xuất sắc', tone: 'violet', rarity: 'legendary', asset_key: 'con-nha-nguoi-ta', gem_asset: 'purple' },
  'title:hoc-than': { id: 'title:hoc-than', label: '#Học thần', detail: 'GPA tích lũy từ 3.60 trở lên (Xuất sắc)', tone: 'gold', rarity: 'legendary', asset_key: 'hoc-than' },
  'rank:gpa_tich_luy:vien': { id: 'rank:gpa_tich_luy:vien', label: '#1 Viện · GPA', detail: 'Top 1/640 sinh viên Viện Đào tạo & Phát triển', tone: 'gold', rarity: 'epic' },
  'title:ttcds': { id: 'title:ttcds', label: '#TTCDS', detail: 'Trung tâm Chuyển đổi số BDU', tone: 'gold', rarity: 'vip', asset_key: 'ttcds', gem_asset: 'gold' },
  'title:dev': { id: 'title:dev', label: '#Dev', detail: 'Dành cho sinh viên Khoa Tin học (TH)', tone: 'emerald', rarity: 'epic', asset_key: 'dev' },
  'title:bat-bai-mon-phai': { id: 'title:bat-bai-mon-phai', label: '#Bất bại môn phái', detail: 'Tích lũy từ 50 tín chỉ trở lên và chưa từng rớt môn', tone: 'gold', rarity: 'epic', asset_key: 'bat-bai-mon-phai' },
  'title:tho-san-tin-chi': { id: 'title:tho-san-tin-chi', label: '#Thợ săn tín chỉ', detail: 'Tích lũy từ 80 tín chỉ trở lên toàn khóa', tone: 'blue', rarity: 'epic', asset_key: 'tho-san-tin-chi' },
  'title:cu-dem-luyen-thi': { id: 'title:cu-dem-luyen-thi', label: '#Cú đêm luyện thi', detail: 'Hoàn thành từ 18 tín chỉ một kỳ với GPA từ 3.00', tone: 'violet', rarity: 'rare', asset_key: 'cu-dem-luyen-thi' },
  'title:tay-to-ganh-team': { id: 'title:tay-to-ganh-team', label: '#Tay to gánh team', detail: 'Thành viên tích cực gánh team và chia sẻ tài liệu', tone: 'blue', rarity: 'rare', asset_key: 'tay-to-ganh-team' }
};

function buildScenarioPresentation(scenario) {
  const baseClans = [
    { id: 1, name: 'CLB Trí tuệ nhân tạo & Dev BDU', tag: 'AI-DEV', role: 'leader' },
    { id: 2, name: 'Cộng đồng Luyện thi Tiếng Anh BDU', tag: 'ENG', role: 'member' }
  ];

  if (scenario === 'minimal') {
    const selectedIds = ['member:bdu'];
    return {
      mssv: '24050126',
      name: 'Nguyễn Vũ Đạt',
      avatar_url: AVATAR_ME,
      avatar_source: 'bdu',
      student_class_code: '24TH01',
      student_faculty_code: 'TH',
      student_cohort: 24,
      max_titles: 4,
      can_create_clan: false,
      clans: baseClans,
      available_titles: [TITLES_CATALOG['member:bdu']],
      frame_access: { all: false, keys: [] },
      equipped_frame_id: null,
      selected_title_ids: selectedIds,
      selected_titles: selectedIds.map((id) => TITLES_CATALOG[id])
    };
  }

  if (scenario === 'ttcds') {
    const availableIds = [
      'title:ttcds',
      'title:hoc-than',
      'title:dev',
      'rank:gpa_tich_luy:vien',
      'title:hoc-ba',
      'title:pha-vo-gioi-han',
      'title:bat-bai-mon-phai',
      'title:tho-san-tin-chi',
      'title:cu-dem-luyen-thi',
      'title:tay-to-ganh-team',
      'member:bdu'
    ];
    const selectedIds = ['title:ttcds', 'title:hoc-than', 'title:dev', 'rank:gpa_tich_luy:vien'];
    return {
      mssv: '24050126',
      name: 'Nguyễn Vũ Đạt',
      avatar_url: AVATAR_ME,
      avatar_source: 'bdu',
      student_class_code: '24TH01',
      student_faculty_code: 'TH',
      student_cohort: 24,
      max_titles: 4,
      can_create_clan: true,
      clans: baseClans,
      available_titles: availableIds.map((id) => TITLES_CATALOG[id]),
      frame_access: {
        all: true,
        keys: [
          'aidti-bdu', 'khoa-th-1', 'khoa-th-2', 'vien-1', 'truong-1', 'truong-2', 'truong-3', 'lop-1',
          'anime-gojo', 'anime-itachi', 'anime-sukuna',
          'violet-1', 'violet-2', 'violet-3', 'violet-4', 'violet-5',
          'relic-1', 'relic-2', 'relic-3', 'relic-4', 'relic-5'
        ]
      },
      equipped_frame_id: 'frame:aidti-bdu',
      selected_title_ids: selectedIds,
      selected_titles: selectedIds.map((id) => TITLES_CATALOG[id])
    };
  }

  // 'default' scenario
  const availableIds = [
    'title:hoc-ba',
    'title:pha-vo-gioi-han',
    'title:hoc-than',
    'rank:gpa_tich_luy:vien',
    'title:dev',
    'title:bat-bai-mon-phai',
    'title:tho-san-tin-chi',
    'title:cu-dem-luyen-thi',
    'title:tay-to-ganh-team',
    'member:bdu'
  ];
  const selectedIds = ['title:hoc-ba', 'title:pha-vo-gioi-han', 'title:hoc-than', 'rank:gpa_tich_luy:vien'];
  return {
    mssv: '24050126',
    name: 'Nguyễn Vũ Đạt',
    avatar_url: AVATAR_ME,
    avatar_source: 'bdu',
    student_class_code: '24TH01',
    student_faculty_code: 'TH',
    student_cohort: 24,
    max_titles: 4,
    can_create_clan: false,
    clans: baseClans,
    available_titles: availableIds.map((id) => TITLES_CATALOG[id]),
    frame_access: {
      all: false,
      keys: [
        'khoa-th-1', 'khoa-th-2', 'vien-1', 'truong-3', 'lop-1',
        'anime-gojo', 'anime-sukuna',
        'violet-1', 'violet-2', 'violet-3',
        'relic-1', 'relic-2'
      ]
    },
    equipped_frame_id: 'frame:khoa-th-1',
    selected_title_ids: selectedIds,
    selected_titles: selectedIds.map((id) => TITLES_CATALOG[id])
  };
}

function isoHoursAgo(hours) {
  return new Date(Date.now() - hours * 3600_000).toISOString();
}

function buildInitialPosts() {
  return [
    {
      id: 1001,
      title: 'Kinh nghiệm cày đồ án Web + đạt A môn Cơ sở dữ liệu',
      content: 'Mình vừa hoàn thành kỳ thi cuối kỳ và chia sẻ lại bộ note SQL + chuẩn hóa 3NF cho anh em K24 đang ôn.\n\nNhờ @24050112 review giúp phần Index và Transaction mà lúc vào phòng thi làm dư hẳn 15 phút. Ai cần tài liệu slide + đề mẫu thì xem ở card điểm bên dưới hoặc comment nhé!',
      mentions: [{ mssv: '24050112', full_name: 'Trần Minh Khoa' }],
      scope: 'school',
      category: 'confession',
      source: 'portal',
      is_anonymous: false,
      is_mine: true,
      can_edit: true,
      can_delete: true,
      like_count: 48,
      is_liked: true,
      comment_count: 3,
      created_at: isoHoursAgo(2),
      edited_at: null,
      attachments: [
        {
          type: 'grade_card',
          course_name: 'Cơ sở dữ liệu',
          course_code: 'INT1340',
          semester: 'Học kỳ 1 - Năm học 2025-2026',
          credits: 3,
          score_10: 9.2,
          score_4: 4.0,
          letter: 'A',
          status: 'passed',
          tier: 'excellent'
        }
      ],
      author: {
        mssv: '24050126',
        name: 'Nguyễn Vũ Đạt',
        avatar_url: AVATAR_ME,
        photo_url: AVATAR_ME,
        is_anonymous: false,
        equipped_frame_id: 'frame:violet-3',
        titles: [TITLES_CATALOG['title:hoc-ba'], TITLES_CATALOG['title:hoc-than']]
      }
    },
    {
      id: 1002,
      title: 'Confession #4182 · Gửi bạn ngồi bàn đầu phòng A304 sáng thứ 4',
      content: 'Thật sự thì từ đầu kỳ tới giờ sáng nào đi học sớm cũng thấy bạn ngồi sẵn ở bàn đầu ghi chép cực kỳ chăm chú, xong còn hay cho cả tổ mượn bút dự phòng nữa.\n\nTuần sau thi kết thúc học phần rồi, chúc bạn làm bài thật tốt và đạt điểm A trọn vẹn nha. Nếu đọc được bài này thì tự tin bước vào phòng thi nhé, mọi người ở lớp đều quý tính cách nhẹ nhàng và nhiệt tình của bạn lắm đó!',
      mentions: [],
      scope: 'school',
      category: 'confession',
      source: 'portal',
      is_anonymous: true,
      is_mine: false,
      can_edit: false,
      can_delete: false,
      like_count: 92,
      is_liked: false,
      comment_count: 2,
      created_at: isoHoursAgo(5),
      edited_at: null,
      attachments: [],
      author: {
        is_anonymous: true
      }
    },
    {
      id: 1003,
      title: 'Tổng hợp tài liệu & sơ đồ ôn tập INF1003 Điện toán đám mây',
      content: 'Mình mới dựng xong bộ sơ đồ tóm tắt quy trình deploy ứng dụng lên EC2, cấu hình Nginx reverse proxy và kiểm tra biến môi trường cho môn INF1003.\n\nCác bạn @24050188 và @24050126 xem thử xem còn thiếu bước nào không để mình bổ sung trước buổi hướng dẫn thực hành cuối tuần nha.\n\nNgoài ra mình có đính kèm link thư mục Drive chứa checklist bài lab 1 và lab 2 để mọi người tải về luyện tập dần.',
      mentions: [
        { mssv: '24050188', full_name: 'Lê Ngọc Hân' },
        { mssv: '24050126', full_name: 'Nguyễn Vũ Đạt' }
      ],
      scope: 'faculty',
      category: 'confession',
      source: 'portal',
      is_anonymous: false,
      is_mine: false,
      can_edit: false,
      can_delete: false,
      like_count: 67,
      is_liked: false,
      comment_count: 2,
      created_at: isoHoursAgo(9),
      edited_at: null,
      attachments: [
        {
          type: 'image',
          url: POST_STUDY_IMAGE,
          title: 'Sơ đồ lộ trình ôn thi INF1003'
        },
        {
          type: 'drive_folder',
          url: 'https://drive.google.com/drive/folders/1BDU-INF1003-AuditPreview',
          title: 'Kho slide & checklist bài Lab INF1003'
        }
      ],
      author: {
        mssv: '24050112',
        name: 'Trần Minh Khoa',
        avatar_url: AVATAR_KHOA,
        photo_url: AVATAR_KHOA,
        is_anonymous: false,
        equipped_frame_id: 'frame:anime-sukuna',
        titles: [TITLES_CATALOG['title:dev'], TITLES_CATALOG['title:tay-to-ganh-team']]
      }
    },
    {
      id: 1004,
      title: 'Confession #4179 · Có ai cũng thức tới 2h sáng làm lab không?',
      content: 'Tự hứa với lòng học kỳ này sẽ đi ngủ trước 11h tối để giữ sức khỏe, ai ngờ đụng môn Lập trình Web nâng cao với Đồ án nhóm là lại ngồi debug tới tận 2h sáng.\n\nMay mà có bộ công cụ chuẩn hóa Word BDU và tự học tiếng Anh trên cổng giúp tiết kiệm biết bao nhiêu thời gian trình bày báo cáo. Cố lên tôi ơi, chỉ còn 2 tuần nữa là hoàn thành mục tiêu học bổng rồi!',
      mentions: [],
      scope: 'school',
      category: 'confession',
      source: 'portal',
      is_anonymous: true,
      is_mine: true,
      can_edit: true,
      can_delete: true,
      like_count: 34,
      is_liked: true,
      comment_count: 1,
      created_at: isoHoursAgo(14),
      edited_at: isoHoursAgo(13),
      attachments: [],
      author: {
        is_anonymous: true
      }
    },
    {
      id: 1005,
      title: 'Tìm teammate tham gia hackathon AI & Chuyển đổi số cuối tháng',
      content: 'CLB Trí tuệ nhân tạo & Dev BDU đang mở đăng ký team 4 người tham dự cuộc thi giải pháp số cho sinh viên.\n\nHiện team đã có 2 bạn phụ trách Backend Node.js và UI/UX React. Tụi mình cần thêm 1 bạn làm slide/pitching và 1 bạn chuyên xử lý dữ liệu hoặc kiểm thử.\n\nBạn nào hứng thú cứ comment bên dưới hoặc ghé thẳng CLB trên thanh điều hướng bên trái nhé!',
      mentions: [],
      scope: 'institute',
      category: 'confession',
      source: 'portal',
      is_anonymous: false,
      is_mine: false,
      can_edit: false,
      can_delete: false,
      like_count: 55,
      is_liked: false,
      comment_count: 1,
      created_at: isoHoursAgo(22),
      edited_at: null,
      attachments: [],
      author: {
        mssv: '24050188',
        name: 'Lê Ngọc Hân',
        avatar_url: AVATAR_HAN,
        photo_url: AVATAR_HAN,
        is_anonymous: false,
        equipped_frame_id: null,
        titles: [TITLES_CATALOG['title:pha-vo-gioi-han'], TITLES_CATALOG['title:cu-dem-luyen-thi']]
      }
    },
    {
      id: 1006,
      title: '[FB Confession #9821] Review thầy cô và lịch học khu A sáng thứ 2',
      content: 'Mọi người cho em hỏi sáng thứ 2 có xe buýt tuyến nào ghé thẳng cổng chính BDU trước 6h50 không ạ? Tuần sau bắt đầu ca 1 tiết 1 lúc 7h00 mà em sợ kẹt xe ngã tư Sở Sao quá.\n\nTiện thể xin review các anh chị khóa trước về môn Trí tuệ nhân tạo ứng dụng để em chuẩn bị tinh thần ôn tập sớm ạ!',
      mentions: [],
      scope: 'school',
      category: 'confession',
      source: 'facebook',
      is_anonymous: true,
      is_mine: false,
      can_edit: false,
      can_delete: false,
      like_count: 118,
      is_liked: false,
      comment_count: 2,
      created_at: isoHoursAgo(28),
      edited_at: null,
      attachments: [
        { type: 'link', url: 'https://www.facebook.com/groups/bduconfession/posts/9821', title: 'Bài gốc trên Facebook' }
      ],
      author: {
        is_anonymous: true
      }
    },
    {
      id: 1007,
      title: '[FB Confession #9818] Chia sẻ lộ trình đạt 750+ TOEIC trước khi ra trường',
      content: 'Chào các bạn BDU, mình vừa lấy chứng chỉ TOEIC tháng rồi và muốn chia sẻ lại cách mình dùng mục Luyện từ vựng + Luyện ngữ pháp ngay trên cổng tự học mỗi tối 25 phút.\n\nChỉ cần kiên trì ôn lại những từ đến hạn theo ngày và làm đều phần Destination + TOEIC grammar là điểm đọc tăng cực kỳ rõ rệt luôn.',
      mentions: [],
      scope: 'school',
      category: 'confession',
      source: 'facebook',
      is_anonymous: false,
      is_mine: false,
      can_edit: false,
      can_delete: false,
      like_count: 74,
      is_liked: true,
      comment_count: 1,
      created_at: isoHoursAgo(36),
      edited_at: null,
      attachments: [
        { type: 'link', url: 'https://www.facebook.com/groups/bduconfession/posts/9818', title: 'Bài gốc trên Facebook' }
      ],
      author: {
        mssv: '24050205',
        name: 'Phạm Hoàng Nam',
        avatar_url: AVATAR_NAM,
        photo_url: AVATAR_NAM,
        is_anonymous: false,
        equipped_frame_id: null,
        titles: [TITLES_CATALOG['title:tho-san-tin-chi']]
      }
    },
    {
      id: 1008,
      title: '[FB Confession #9810] Nhắc nhẹ anh em K24 kiểm tra lịch đăng ký tín chỉ',
      content: 'Sắp tới đợt đăng ký học phần kỳ mới rồi, các bạn nhớ kiểm tra danh sách môn ưu tiên, tránh trùng tiết và xem kỹ số tín chỉ tối thiểu trước giờ mở cổng nhé.\n\nChúc toàn thể sinh viên BDU một học kỳ thật nhiều năng lượng và GPA bay cao!',
      mentions: [],
      scope: 'faculty',
      category: 'confession',
      source: 'facebook',
      is_anonymous: false,
      is_mine: false,
      can_edit: false,
      can_delete: false,
      like_count: 61,
      is_liked: false,
      comment_count: 0,
      created_at: isoHoursAgo(48),
      edited_at: null,
      attachments: [
        { type: 'link', url: 'https://www.facebook.com/groups/bduconfession/posts/9810', title: 'Bài gốc trên Facebook' }
      ],
      author: {
        mssv: '24050144',
        name: 'Võ Thảo Vy',
        avatar_url: AVATAR_VY,
        photo_url: AVATAR_VY,
        is_anonymous: false,
        equipped_frame_id: null,
        titles: [TITLES_CATALOG['member:bdu']]
      }
    }
  ];
}

function buildInitialComments() {
  return {
    '1001': [
      {
        id: 5001,
        parent_id: null,
        content: 'Đỉnh quá @24050126 ơi! Cho mình xin note phần Transaction isolation level với nha.',
        mentions: [{ mssv: '24050126', full_name: 'Nguyễn Vũ Đạt' }],
        created_at: isoHoursAgo(1.6),
        is_deleted: false,
        attachments: [],
        author: { mssv: '24050112', name: 'Trần Minh Khoa', avatar_url: AVATAR_KHOA, is_anonymous: false }
      },
      {
        id: 5002,
        parent_id: 5001,
        content: 'Mình vừa đẩy bản tóm tắt lên mục Kho Tài Liệu môn INT1340 rồi đó bạn!',
        mentions: [],
        created_at: isoHoursAgo(1.2),
        is_deleted: false,
        attachments: [],
        author: { mssv: '24050126', name: 'Nguyễn Vũ Đạt', avatar_url: AVATAR_ME, is_anonymous: false }
      },
      {
        id: 5003,
        parent_id: null,
        content: 'Xin vía 9.2 Cơ sở dữ liệu kỳ này ạ 🔥',
        mentions: [],
        created_at: isoHoursAgo(0.5),
        is_deleted: false,
        attachments: [],
        author: { is_anonymous: true }
      }
    ],
    '1002': [
      {
        id: 5004,
        parent_id: null,
        content: 'Dễ thương quá vậy trời, chúc bạn thi thật tốt nha!',
        mentions: [],
        created_at: isoHoursAgo(4.2),
        is_deleted: false,
        attachments: [],
        author: { is_anonymous: true }
      },
      {
        id: 5005,
        parent_id: null,
        content: 'Hóng cái kết có hậu sau kỳ thi cuối kỳ nè.',
        mentions: [],
        created_at: isoHoursAgo(3.1),
        is_deleted: false,
        attachments: [],
        author: { mssv: '24050188', name: 'Lê Ngọc Hân', avatar_url: AVATAR_HAN, is_anonymous: false }
      }
    ],
    '1003': [
      {
        id: 5006,
        parent_id: null,
        content: 'Tài liệu rõ ràng quá, cảm ơn @24050112 nhiều nha!',
        mentions: [{ mssv: '24050112', full_name: 'Trần Minh Khoa' }],
        created_at: isoHoursAgo(7.5),
        is_deleted: false,
        attachments: [],
        author: { mssv: '24050188', name: 'Lê Ngọc Hân', avatar_url: AVATAR_HAN, is_anonymous: false }
      },
      {
        id: 5007,
        parent_id: 5006,
        content: 'Nhớ kiểm tra thêm mục HTTPS & healthcheck trong hướng dẫn thực hành bài 2 nha.',
        mentions: [],
        created_at: isoHoursAgo(6.0),
        is_deleted: false,
        attachments: [],
        author: { mssv: '24050126', name: 'Nguyễn Vũ Đạt', avatar_url: AVATAR_ME, is_anonymous: false }
      }
    ],
    '1004': [
      {
        id: 5008,
        parent_id: null,
        content: 'Same luôn bạn ơi, chúc bạn giữ vững phong độ nhé!',
        mentions: [],
        created_at: isoHoursAgo(11),
        is_deleted: false,
        attachments: [],
        author: { is_anonymous: true }
      }
    ],
    '1005': [
      {
        id: 5009,
        parent_id: null,
        content: 'Mình đăng ký slot thuyết trình + slide nhé!',
        mentions: [],
        created_at: isoHoursAgo(18),
        is_deleted: false,
        attachments: [],
        author: { mssv: '24050144', name: 'Võ Thảo Vy', avatar_url: AVATAR_VY, is_anonymous: false }
      }
    ],
    '1006': [
      {
        id: 5010,
        parent_id: null,
        content: 'Tuyến số 08 chạy ngang cổng trường từ 6h15 khá đúng giờ bạn nha.',
        mentions: [],
        created_at: isoHoursAgo(25),
        is_deleted: false,
        attachments: [],
        author: { mssv: '24050205', name: 'Phạm Hoàng Nam', avatar_url: AVATAR_NAM, is_anonymous: false }
      },
      {
        id: 5011,
        parent_id: null,
        content: 'Môn AI ứng dụng làm bài tập nhóm đều là điểm cao đó em.',
        mentions: [],
        created_at: isoHoursAgo(24),
        is_deleted: false,
        attachments: [],
        author: { is_anonymous: true }
      }
    ],
    '1007': [
      {
        id: 5012,
        parent_id: null,
        content: 'Cảm ơn tips luyện từ vựng mỗi tối, mình đang học theme TOEIC 600 thấy hiệu quả thật.',
        mentions: [],
        created_at: isoHoursAgo(30),
        is_deleted: false,
        attachments: [],
        author: { mssv: '24050126', name: 'Nguyễn Vũ Đạt', avatar_url: AVATAR_ME, is_anonymous: false }
      }
    ],
    '3001': [
      {
        id: 5101,
        parent_id: null,
        content: 'Tối thứ 7 mình rảnh, 19h30 là hợp lý nhất.',
        mentions: [],
        created_at: isoHoursAgo(3),
        is_deleted: false,
        attachments: [],
        author: { mssv: '24050112', name: 'Trần Minh Khoa', avatar_url: AVATAR_KHOA, is_anonymous: false }
      }
    ]
  };
}

export const STUDENTS_DIRECTORY = [
  {
    mssv: '24050126',
    full_name: 'Nguyễn Vũ Đạt',
    class_code: '24TH01',
    faculty_code: 'TH',
    ten_khoa: 'Khoa Công nghệ thông tin',
    nien_khoa: '2024 - 2028',
    avatar_url: AVATAR_ME,
    gpa_10: 8.85,
    gpa_4: 3.74,
    earned_credits: 68,
    classification: 'Xuất sắc',
    equipped_frame_id: 'frame:khoa-th-1',
    selected_titles: [TITLES_CATALOG['title:hoc-ba'], TITLES_CATALOG['title:hoc-than'], TITLES_CATALOG['rank:gpa_tich_luy:vien']]
  },
  {
    mssv: '24050112',
    full_name: 'Trần Minh Khoa',
    class_code: '24TH01',
    faculty_code: 'TH',
    ten_khoa: 'Khoa Công nghệ thông tin',
    nien_khoa: '2024 - 2028',
    avatar_url: AVATAR_KHOA,
    gpa_10: 8.62,
    gpa_4: 3.65,
    earned_credits: 66,
    classification: 'Xuất sắc',
    equipped_frame_id: 'frame:anime-sukuna',
    selected_titles: [TITLES_CATALOG['title:dev'], TITLES_CATALOG['title:tay-to-ganh-team']]
  },
  {
    mssv: '24050188',
    full_name: 'Lê Ngọc Hân',
    class_code: '24TH02',
    faculty_code: 'TH',
    ten_khoa: 'Khoa Công nghệ thông tin',
    nien_khoa: '2024 - 2028',
    avatar_url: AVATAR_HAN,
    gpa_10: 8.48,
    gpa_4: 3.55,
    earned_credits: 64,
    classification: 'Giỏi',
    equipped_frame_id: 'frame:violet-2',
    selected_titles: [TITLES_CATALOG['title:pha-vo-gioi-han'], TITLES_CATALOG['title:cu-dem-luyen-thi']]
  },
  {
    mssv: '24050205',
    full_name: 'Phạm Hoàng Nam',
    class_code: '24TH01',
    faculty_code: 'TH',
    ten_khoa: 'Khoa Công nghệ thông tin',
    nien_khoa: '2024 - 2028',
    avatar_url: AVATAR_NAM,
    gpa_10: 8.21,
    gpa_4: 3.42,
    earned_credits: 65,
    classification: 'Giỏi',
    equipped_frame_id: null,
    selected_titles: [TITLES_CATALOG['title:tho-san-tin-chi']]
  },
  {
    mssv: '24050144',
    full_name: 'Võ Thảo Vy',
    class_code: '24KT01',
    faculty_code: 'KT',
    ten_khoa: 'Khoa Kinh tế',
    nien_khoa: '2024 - 2028',
    avatar_url: AVATAR_VY,
    gpa_10: 8.54,
    gpa_4: 3.58,
    earned_credits: 62,
    classification: 'Giỏi',
    equipped_frame_id: null,
    selected_titles: [TITLES_CATALOG['member:bdu']]
  },
  {
    mssv: '24050169',
    full_name: 'Đỗ Gia Bảo',
    class_code: '24TH02',
    faculty_code: 'TH',
    ten_khoa: 'Khoa Công nghệ thông tin',
    nien_khoa: '2024 - 2028',
    avatar_url: AVATAR_BAO,
    gpa_10: 7.95,
    gpa_4: 3.24,
    earned_credits: 60,
    classification: 'Giỏi',
    equipped_frame_id: null,
    selected_titles: [TITLES_CATALOG['title:dev']]
  }
];

function buildInitialClans(canCreateClan) {
  return [
    {
      id: 1,
      name: 'CLB Trí tuệ nhân tạo & Dev BDU',
      code: 'CLB_AIDEV',
      tag: 'AI-DEV',
      description: 'Chia sẻ kiến thức Web, Cloud, AI, tổ chức workshop coding và ôn thi các học phần CNTT.',
      avatar_url: AVATAR_ME,
      level: 4,
      xp: 1480,
      member_count: 68,
      pending_request_count: 2,
      is_joined: true,
      has_pending_request: false,
      my_role: 'leader',
      role_labels: {
        leader: { display_name: 'Trưởng CLB', color: '#b45309' },
        vice_leader: { display_name: 'Phó CLB', color: '#2563eb' },
        elder: { display_name: 'Cố vấn kỹ thuật', color: '#6d28d9' },
        member: { display_name: 'Thành viên', color: '#475569' },
        recruit: { display_name: 'Tân binh', color: '#78716c' }
      }
    },
    {
      id: 2,
      name: 'Cộng đồng Luyện thi Tiếng Anh BDU',
      code: 'CLB_ENG',
      tag: 'ENG',
      description: 'Cùng luyện TOEIC, tiếng Anh giao tiếp và ôn bài tập Moodle mỗi tuần.',
      avatar_url: AVATAR_HAN,
      level: 3,
      xp: 920,
      member_count: 114,
      pending_request_count: 0,
      is_joined: true,
      has_pending_request: false,
      my_role: 'member',
      role_labels: null
    },
    {
      id: 3,
      name: 'CLB Thiết kế & Truyền thông Số',
      code: 'CLB_DESIGN',
      tag: 'DESIGN',
      description: 'UI/UX, Figma, đồ họa truyền thông và sản phẩm sáng tạo sinh viên.',
      avatar_url: AVATAR_VY,
      level: 2,
      xp: 540,
      member_count: 43,
      pending_request_count: 0,
      is_joined: false,
      has_pending_request: false,
      my_role: null,
      role_labels: null,
      can_create_clan: canCreateClan
    }
  ];
}

function buildInitialClanPosts() {
  return {
    '1': [
      {
        id: 3001,
        title: 'Bình chọn khung giờ Workshop React & Cloud tuần này',
        content: 'Anh em chọn khung giờ thuận tiện nhất để CLB chốt lịch phòng lab và link Meet nhé.',
        scope: 'clan',
        scope_id: 1,
        category: 'poll',
        is_mine: true,
        like_count: 19,
        is_liked: true,
        comment_count: 1,
        is_pinned: true,
        created_at: isoHoursAgo(4),
        attachments: [],
        poll: {
          id: 901,
          question: 'Workshop triển khai Web & Cloud tuần này học lúc nào?',
          options: [
            { id: 9011, text: 'Tối Thứ 7 · 19:30', vote_count: 18, percentage: 56, is_voted: true },
            { id: 9012, text: 'Sáng Chủ nhật · 09:00', vote_count: 10, percentage: 31, is_voted: false },
            { id: 9013, text: 'Tối Thứ 5 · 20:00', vote_count: 4, percentage: 13, is_voted: false }
          ]
        },
        author: { mssv: '24050126', name: 'Nguyễn Vũ Đạt', avatar_url: AVATAR_ME, clan_role: 'leader' }
      },
      {
        id: 3002,
        title: 'Slide tổng hợp React Query & Architecture cho dự án nhóm',
        content: 'Mình vừa cập nhật slide mới về cách tổ chức thư mục feature, tách tầng API và xử lý cache chuẩn chỉnh để mọi người áp dụng vào đồ án cuối kỳ.',
        scope: 'clan',
        scope_id: 1,
        category: 'material',
        is_mine: false,
        like_count: 25,
        is_liked: false,
        comment_count: 0,
        is_pinned: false,
        created_at: isoHoursAgo(15),
        attachments: [
          { type: 'drive_file', url: 'https://drive.google.com/file/d/bdu-react-architecture/view', title: 'Slide React Architecture 2026.pdf' }
        ],
        author: { mssv: '24050112', name: 'Trần Minh Khoa', avatar_url: AVATAR_KHOA, clan_role: 'vice_leader' }
      }
    ],
    '2': [
      {
        id: 3003,
        title: 'Lịch luyện đề TOEIC Part 5-6 tối Thứ 4',
        content: 'Nhóm sẽ giải 30 câu ngữ pháp trọng tâm về thì, mệnh đề quan hệ và từ loại lúc 20:00.',
        scope: 'clan',
        scope_id: 2,
        category: 'discussion',
        is_mine: false,
        like_count: 14,
        is_liked: false,
        comment_count: 0,
        is_pinned: false,
        created_at: isoHoursAgo(10),
        attachments: [],
        author: { mssv: '24050188', name: 'Lê Ngọc Hân', avatar_url: AVATAR_HAN, clan_role: 'leader' }
      }
    ],
    '3': []
  };
}

function buildInitialGrades() {
  return {
    ds_diem_hocky: [
      {
        hoc_ky: '20252',
        ten_hoc_ky: 'Học kỳ 2 - Năm học 2025-2026',
        dtb_hk_he10: '8.95',
        dtb_hk_he4: '3.82',
        dtb_tich_luy_he_10: '8.85',
        dtb_tich_luy_he_4: '3.74',
        so_tin_chi_dat_hk: '14',
        so_tin_chi_dat_tich_luy: '68',
        xep_loai_tkb_hk: 'Xuất sắc',
        ds_diem_mon_hoc: [
          {
            ma_mon: 'INF1003',
            ten_mon: 'Nhập môn Điện toán đám mây',
            so_tin_chi: 3,
            diem_chuyen_can: 10,
            diem_giua_ky: 9.0,
            diem_thi: '',
            diem_tk: '',
            diem_tk_so: '',
            diem_tk_chu: '',
            dat_hp: null,
            ds_diem_thanh_phan: [
              { ten_thanh_phan: 'Chuyên cần', trong_so: '10', diem: 10 },
              { ten_thanh_phan: 'Kiểm tra giữa kỳ', trong_so: '30', diem: 9.0 },
              { ten_thanh_phan: 'Thi kết thúc học phần', trong_so: '60', diem: '--' }
            ]
          },
          {
            ma_mon: 'INT1312',
            ten_mon: 'Lập trình Web nâng cao',
            so_tin_chi: 3,
            diem_chuyen_can: 9.5,
            diem_giua_ky: 8.8,
            diem_thi: '',
            diem_tk: '',
            diem_tk_so: '',
            diem_tk_chu: '',
            dat_hp: null,
            ds_diem_thanh_phan: [
              { ten_thanh_phan: 'Chuyên cần', trong_so: '10', diem: 9.5 },
              { ten_thanh_phan: 'Thực hành giữa kỳ', trong_so: '30', diem: 8.8 },
              { ten_thanh_phan: 'Đồ án cuối kỳ', trong_so: '60', diem: '--' }
            ]
          },
          {
            ma_mon: 'INF0983',
            ten_mon: 'Kỹ năng mềm & Chuẩn đầu ra CNTT',
            so_tin_chi: 2,
            diem_chuyen_can: 10,
            diem_giua_ky: 9.0,
            diem_thi: 9.2,
            diem_tk: '9.1',
            diem_tk_so: '4.0',
            diem_tk_chu: 'A',
            dat_hp: true,
            ds_diem_thanh_phan: [
              { ten_thanh_phan: 'Chuyên cần', trong_so: '10', diem: 10 },
              { ten_thanh_phan: 'Giữa kỳ', trong_so: '30', diem: 9.0 },
              { ten_thanh_phan: 'Thi cuối kỳ', trong_so: '60', diem: 9.2 }
            ]
          },
          {
            ma_mon: 'ENG2022',
            ten_mon: 'Tiếng Anh chuyên ngành CNTT',
            so_tin_chi: 3,
            diem_chuyen_can: 9.0,
            diem_giua_ky: 8.5,
            diem_thi: 8.8,
            diem_tk: '8.7',
            diem_tk_so: '4.0',
            diem_tk_chu: 'A',
            dat_hp: true,
            ds_diem_thanh_phan: [
              { ten_thanh_phan: 'Chuyên cần', trong_so: '10', diem: 9.0 },
              { ten_thanh_phan: 'Giữa kỳ', trong_so: '30', diem: 8.5 },
              { ten_thanh_phan: 'Thi cuối kỳ', trong_so: '60', diem: 8.8 }
            ]
          }
        ]
      },
      {
        hoc_ky: '20251',
        ten_hoc_ky: 'Học kỳ 1 - Năm học 2025-2026',
        dtb_hk_he10: '8.84',
        dtb_hk_he4: '3.76',
        dtb_tich_luy_he_10: '8.81',
        dtb_tich_luy_he_4: '3.71',
        so_tin_chi_dat_hk: '18',
        so_tin_chi_dat_tich_luy: '57',
        xep_loai_tkb_hk: 'Xuất sắc',
        ds_diem_mon_hoc: [
          {
            ma_mon: 'INT1340',
            ten_mon: 'Cơ sở dữ liệu',
            so_tin_chi: 3,
            diem_giua_ky: 9.0,
            diem_thi: 9.3,
            diem_tk: '9.2',
            diem_tk_so: '4.0',
            diem_tk_chu: 'A',
            dat_hp: true,
            ds_diem_thanh_phan: [
              { ten_thanh_phan: 'Giữa kỳ', trong_so: '40', diem: 9.0 },
              { ten_thanh_phan: 'Thi cuối kỳ', trong_so: '60', diem: 9.3 }
            ]
          },
          {
            ma_mon: 'INT1332',
            ten_mon: 'Lập trình hướng đối tượng',
            so_tin_chi: 3,
            diem_giua_ky: 8.5,
            diem_thi: 8.8,
            diem_tk: '8.7',
            diem_tk_so: '4.0',
            diem_tk_chu: 'A',
            dat_hp: true,
            ds_diem_thanh_phan: [
              { ten_thanh_phan: 'Giữa kỳ', trong_so: '40', diem: 8.5 },
              { ten_thanh_phan: 'Thi cuối kỳ', trong_so: '60', diem: 8.8 }
            ]
          },
          {
            ma_mon: 'INT1306',
            ten_mon: 'Cấu trúc dữ liệu và giải thuật',
            so_tin_chi: 3,
            diem_giua_ky: 8.0,
            diem_thi: 8.4,
            diem_tk: '8.2',
            diem_tk_so: '3.5',
            diem_tk_chu: 'B+',
            dat_hp: true,
            ds_diem_thanh_phan: [
              { ten_thanh_phan: 'Giữa kỳ', trong_so: '40', diem: 8.0 },
              { ten_thanh_phan: 'Thi cuối kỳ', trong_so: '60', diem: 8.4 }
            ]
          },
          {
            ma_mon: 'MAT1042',
            ten_mon: 'Xác suất thống kê',
            so_tin_chi: 3,
            diem_giua_ky: 7.5,
            diem_thi: 8.0,
            diem_tk: '7.8',
            diem_tk_so: '3.0',
            diem_tk_chu: 'B',
            dat_hp: true,
            ds_diem_thanh_phan: [
              { ten_thanh_phan: 'Giữa kỳ', trong_so: '40', diem: 7.5 },
              { ten_thanh_phan: 'Thi cuối kỳ', trong_so: '60', diem: 8.0 }
            ]
          }
        ]
      },
      {
        hoc_ky: '20242',
        ten_hoc_ky: 'Học kỳ 2 - Năm học 2024-2025',
        dtb_hk_he10: '8.65',
        dtb_hk_he4: '3.62',
        dtb_tich_luy_he_10: '8.74',
        dtb_tich_luy_he_4: '3.65',
        so_tin_chi_dat_hk: '20',
        so_tin_chi_dat_tich_luy: '39',
        xep_loai_tkb_hk: 'Xuất sắc',
        ds_diem_mon_hoc: [
          { ma_mon: 'INT1108', ten_mon: 'Kỹ thuật lập trình', so_tin_chi: 3, diem_giua_ky: 9.0, diem_thi: 9.5, diem_tk: '9.3', diem_tk_so: '4.0', diem_tk_chu: 'A', dat_hp: true },
          { ma_mon: 'INT1215', ten_mon: 'Kiến trúc máy tính', so_tin_chi: 3, diem_giua_ky: 8.0, diem_thi: 8.2, diem_tk: '8.1', diem_tk_so: '3.5', diem_tk_chu: 'B+', dat_hp: true },
          { ma_mon: 'PHI1005', ten_mon: 'Pháp luật đại cương', so_tin_chi: 2, diem_giua_ky: 7.0, diem_thi: 6.8, diem_tk: '6.9', diem_tk_so: '2.5', diem_tk_chu: 'C+', dat_hp: true }
        ]
      }
    ]
  };
}

function buildVocabThemesAndSets() {
  const themes = [
    { slug: 'it-terminology', title: 'Thuật ngữ Công nghệ thông tin', total_sets: 2, difficulty: 3, total_words: 12, known_words: 7 },
    { slug: 'toeic-600', title: 'TOEIC 600+ Trọng tâm', total_sets: 2, difficulty: 4, total_words: 12, known_words: 5 },
    { slug: 'business-english', title: 'Tiếng Anh Công sở & Giao tiếp', total_sets: 1, difficulty: 2, total_words: 6, known_words: 3 },
    { slug: 'academic-writing', title: 'Từ vựng Học thuật & Báo cáo', total_sets: 1, difficulty: 5, total_words: 6, known_words: 2 }
  ];

  const setsByTheme = {
    'it-terminology': [
      { id: 'set-it-1', theme_slug: 'it-terminology', theme_title: 'Thuật ngữ Công nghệ thông tin', name: 'Kiến trúc Hệ thống & Cloud', crawled: 6, vocab_count: 6, known_count: 4 },
      { id: 'set-it-2', theme_slug: 'it-terminology', theme_title: 'Thuật ngữ Công nghệ thông tin', name: 'Cơ sở dữ liệu & Bảo mật', crawled: 6, vocab_count: 6, known_count: 3 }
    ],
    'toeic-600': [
      { id: 'set-toeic-1', theme_slug: 'toeic-600', theme_title: 'TOEIC 600+ Trọng tâm', name: 'Hợp đồng & Thương lượng', crawled: 6, vocab_count: 6, known_count: 3 },
      { id: 'set-toeic-2', theme_slug: 'toeic-600', theme_title: 'TOEIC 600+ Trọng tâm', name: 'Vận hành & Logistics', crawled: 6, vocab_count: 6, known_count: 2 }
    ],
    'business-english': [
      { id: 'set-biz-1', theme_slug: 'business-english', theme_title: 'Tiếng Anh Công sở & Giao tiếp', name: 'Họp nhóm & Thuyết trình', crawled: 6, vocab_count: 6, known_count: 3 }
    ],
    'academic-writing': [
      { id: 'set-acad-1', theme_slug: 'academic-writing', theme_title: 'Từ vựng Học thuật & Báo cáo', name: 'Phân tích & Đánh giá', crawled: 6, vocab_count: 6, known_count: 2 }
    ]
  };

  const wordsBySet = {
    'set-it-1': [
      { id: 101, term: 'scalability', pronunciation: '/ˌskeɪ.ləˈbɪl.ə.ti/', pos: 'noun', meaning: 'khả năng mở rộng quy mô hệ thống', example: 'Cloud architecture improves application scalability under peak traffic.', progress: 'known', known_at: isoHoursAgo(48) },
      { id: 102, term: 'latency', pronunciation: '/ˈleɪ.tən.si/', pos: 'noun', meaning: 'độ trễ truyền tải dữ liệu', example: 'Caching static assets reduces network latency significantly.', progress: 'known', known_at: isoHoursAgo(24) },
      { id: 103, term: 'resilient', pronunciation: '/rɪˈzɪl.jənt/', pos: 'adjective', meaning: 'có khả năng phục hồi nhanh trước sự cố', example: 'We designed a resilient backend with automatic retries.', progress: 'learning', known_at: null },
      { id: 104, term: 'provision', pronunciation: '/prəˈvɪʒ.ən/', pos: 'verb', meaning: 'cấp phát tài nguyên hạ tầng', example: 'The script can provision a new container in seconds.', progress: 'known', known_at: isoHoursAgo(72) },
      { id: 105, term: 'throughput', pronunciation: '/ˈθruː.pʊt/', pos: 'noun', meaning: 'thông lượng xử lý của hệ thống', example: 'Load testing measured maximum API throughput per second.', progress: 'learning', known_at: null },
      { id: 106, term: 'deploy', pronunciation: '/dɪˈplɔɪ/', pos: 'verb', meaning: 'triển khai phần mềm lên môi trường chạy', example: 'The CI pipeline will deploy the build after tests pass.', progress: 'known', known_at: isoHoursAgo(12) }
    ],
    'set-it-2': [
      { id: 107, term: 'encryption', pronunciation: '/ɪnˈkrɪp.ʃən/', pos: 'noun', meaning: 'mã hóa dữ liệu', example: 'End-to-end encryption protects sensitive student records.', progress: 'known', known_at: isoHoursAgo(20) },
      { id: 108, term: 'redundancy', pronunciation: '/rɪˈdʌn.dən.si/', pos: 'noun', meaning: 'dự phòng dữ liệu / trùng lặp', example: 'Database normalization removes unnecessary data redundancy.', progress: 'learning', known_at: null },
      { id: 109, term: 'authenticate', pronunciation: '/ɔːˈθen.tɪ.keɪt/', pos: 'verb', meaning: 'xác thực danh tính', example: 'Tokens are used to authenticate every API request.', progress: 'known', known_at: isoHoursAgo(36) },
      { id: 110, term: 'vulnerability', pronunciation: '/ˌvʌl.nər.əˈbɪl.ə.ti/', pos: 'noun', meaning: 'lỗ hổng bảo mật', example: 'Regular audits help catch a security vulnerability early.', progress: 'learning', known_at: null },
      { id: 111, term: 'integrity', pronunciation: '/ɪnˈteɡ.rə.ti/', pos: 'noun', meaning: 'tính toàn vẹn của dữ liệu', example: 'Foreign keys enforce referential integrity in SQL tables.', progress: 'known', known_at: isoHoursAgo(96) },
      { id: 112, term: 'mitigate', pronunciation: '/ˈmɪt.ɪ.ɡeɪt/', pos: 'verb', meaning: 'giảm thiểu rủi ro hoặc tác động', example: 'Rate limiting helps mitigate brute-force login attempts.', progress: 'learning', known_at: null }
    ],
    'set-toeic-1': [
      { id: 201, term: 'abide by', pronunciation: '/əˈbaɪd baɪ/', pos: 'phrasal verb', meaning: 'tuân thủ theo quy định hoặc thỏa thuận', example: 'All contractors must abide by the safety regulations.', progress: 'known', known_at: isoHoursAgo(40) },
      { id: 202, term: 'negotiate', pronunciation: '/nɪˈɡəʊ.ʃi.eɪt/', pos: 'verb', meaning: 'đàm phán, thương lượng', example: 'Both teams met to negotiate the delivery schedule.', progress: 'known', known_at: isoHoursAgo(18) },
      { id: 203, term: 'provisionally', pronunciation: '/prəˈvɪʒ.ən.əl.i/', pos: 'adverb', meaning: 'tạm thời, dự kiến', example: 'The conference room is provisionally booked for Friday.', progress: 'learning', known_at: null },
      { id: 204, term: 'stipulate', pronunciation: '/ˈstɪp.jə.leɪt/', pos: 'verb', meaning: 'quy định rõ trong hợp đồng', example: 'The contract stipulations require notice 30 days in advance.', progress: 'learning', known_at: null },
      { id: 205, term: 'consensus', pronunciation: '/kənˈsen.səs/', pos: 'noun', meaning: 'sự đồng thuận chung', example: 'The committee reached a consensus on the budget.', progress: 'known', known_at: isoHoursAgo(70) },
      { id: 206, term: 'comply', pronunciation: '/kəmˈplaɪ/', pos: 'verb', meaning: 'tuân theo, chấp hành', example: 'Companies must comply with updated data privacy rules.', progress: 'learning', known_at: null }
    ]
  };

  return { themes, setsByTheme, wordsBySet };
}

function buildGrammarData() {
  const groups = [
    {
      id: 'group-destination',
      name: 'Destination B1 & B2',
      paths: [
        {
          id: 'dest-b1-tenses',
          name: 'Các thì hiện tại & quá khứ cốt lõi',
          banner_label: 'Destination B1',
          badge_label: 'Core',
          lesson_count: 2,
          question_count: 6,
          completed_lessons: 1,
          difficulty: 2,
          estimated_minutes: 15
        },
        {
          id: 'dest-b2-conditionals',
          name: 'Câu điều kiện & Mệnh đề quan hệ',
          banner_label: 'Destination B2',
          badge_label: 'Nâng cao',
          lesson_count: 1,
          question_count: 3,
          completed_lessons: 0,
          difficulty: 4,
          estimated_minutes: 20
        }
      ]
    },
    {
      id: 'group-toeic',
      name: 'Ngữ pháp TOEIC trọng tâm',
      paths: [
        {
          id: 'toeic-part5',
          name: 'Cấu trúc Part 5 & Từ loại',
          banner_label: 'TOEIC 600+',
          badge_label: 'Luyện thi',
          lesson_count: 1,
          question_count: 3,
          completed_lessons: 0,
          difficulty: 3,
          estimated_minutes: 12
        }
      ]
    }
  ];

  const lessonsByPath = {
    'dest-b1-tenses': {
      path: { id: 'dest-b1-tenses', name: 'Các thì hiện tại & quá khứ cốt lõi', group_name: 'Destination B1 & B2', difficulty: 2, estimated_minutes: 15 },
      summary: { lesson_count: 2, completed_lessons: 1, total_questions: 6 },
      lessons: [
        { id: 'gr-lesson-1', name: 'Unit 1: Present Simple & Present Continuous', order: 1, question_count: 3, completed: true, in_progress: false, progress_percent: 100, answered: 3, accuracy: 100, attempts: 1 },
        { id: 'gr-lesson-2', name: 'Unit 2: Past Simple & Present Perfect', order: 2, question_count: 3, completed: false, in_progress: true, progress_percent: 33, answered: 1, accuracy: 100, attempts: 1 }
      ]
    },
    'dest-b2-conditionals': {
      path: { id: 'dest-b2-conditionals', name: 'Câu điều kiện & Mệnh đề quan hệ', group_name: 'Destination B1 & B2', difficulty: 4, estimated_minutes: 20 },
      summary: { lesson_count: 1, completed_lessons: 0, total_questions: 3 },
      lessons: [
        { id: 'gr-lesson-3', name: 'Unit 3: Conditionals Types 1, 2, 3', order: 1, question_count: 3, completed: false, in_progress: false, progress_percent: 0, answered: 0, accuracy: 0, attempts: 0 }
      ]
    },
    'toeic-part5': {
      path: { id: 'toeic-part5', name: 'Cấu trúc Part 5 & Từ loại', group_name: 'Ngữ pháp TOEIC trọng tâm', difficulty: 3, estimated_minutes: 12 },
      summary: { lesson_count: 1, completed_lessons: 0, total_questions: 3 },
      lessons: [
        { id: 'gr-lesson-4', name: 'Word Forms & Prepositions in Business', order: 1, question_count: 3, completed: false, in_progress: false, progress_percent: 0, answered: 0, accuracy: 0, attempts: 0 }
      ]
    }
  };

  const lessonDetails = {
    'gr-lesson-1': {
      lesson: { id: 'gr-lesson-1', path_id: 'dest-b1-tenses', path_name: 'Các thì hiện tại & quá khứ cốt lõi', name: 'Unit 1: Present Simple & Present Continuous', description: 'Phân biệt thói quen hằng ngày và hành động đang diễn ra.' },
      rules: [
        {
          id: 'rule-1',
          title: '1. Thì Hiện tại đơn (Present Simple)',
          content: '<p>Dùng cho sự thật hiển nhiên, thói quen và lịch trình cố định.</p><table><thead><tr><th>Dạng</th><th>Công thức</th></tr></thead><tbody><tr><td>Khẳng định</td><td>S + V(s/es)</td></tr><tr><td>Phủ định</td><td>S + do/does + not + V</td></tr></tbody></table>'
        },
        {
          id: 'rule-2',
          title: '2. Thì Hiện tại tiếp diễn (Present Continuous)',
          content: '<p>Dùng cho hành động đang diễn ra ngay tại thời điểm nói hoặc kế hoạch sắp xảy ra.</p><p><strong>S + am/is/are + V-ing</strong></p>'
        }
      ],
      exercises: [
        { id: 'q-gr-1', type: 'multiple_choice', question: 'She usually ____ to the BDU library before class.', option_a: 'go', option_b: 'goes', option_c: 'is going', option_d: 'going', correct_answer: 'goes', hint: 'Chủ ngữ số ít kết hợp trạng từ usually.', explanation: 'Usually diễn tả thói quen, chia thì Hiện tại đơn với chủ ngữ She -> goes.' },
        { id: 'q-gr-2', type: 'fill_blank', question: 'Look! The students ____ (prepare) for their cloud computing presentation right now.', correct_answer: 'are preparing', hint: 'Có dấu hiệu Look! và right now.', explanation: 'Hành động đang diễn ra ngay lúc nói dùng Hiện tại tiếp diễn: are preparing.' },
        { id: 'q-gr-3', type: 'arrange_words', question: 'always / arrives / My team / on time / for lab sessions', option_a: 'always|arrives|My team|on time|for lab sessions', correct_answer: 'My team always arrives on time for lab sessions', hint: 'Trạng từ tần suất đứng trước động từ thường.', explanation: 'Trật tự chuẩn: My team always arrives on time for lab sessions.' }
      ],
      readings: [],
      extra_exercises: [],
      progress: { answered: 3, correct_count: 3, best_correct: 3, best_total: 3, attempts: 1, completed_at: isoHoursAgo(24), responses: [] },
      extra_progress: null
    }
  };

  // Fallback builder for lessons 2..4
  lessonDetails['gr-lesson-2'] = {
    lesson: { id: 'gr-lesson-2', path_id: 'dest-b1-tenses', path_name: 'Các thì hiện tại & quá khứ cốt lõi', name: 'Unit 2: Past Simple & Present Perfect', description: 'Phân biệt mốc thời gian đã chấm dứt với kết quả kéo dài tới hiện tại.' },
    rules: [
      { id: 'rule-2-1', title: '1. Quá khứ đơn vs Hiện tại hoàn thành', content: '<p><strong>Past Simple:</strong> có mốc thời gian rõ ràng trong quá khứ (yesterday, in 2024).</p><p><strong>Present Perfect:</strong> nhấn mạnh trải nghiệm hoặc kết quả còn liên quan hiện tại (since, for, already).</p>' }
    ],
    exercises: [
      { id: 'q-gr-2-1', type: 'multiple_choice', question: 'Our club ____ three technical workshops since September.', option_a: 'organizes', option_b: 'organized', option_c: 'has organized', option_d: 'is organizing', correct_answer: 'has organized', hint: 'Chú ý dấu hiệu "since September".', explanation: 'Since + mốc thời gian dùng Present Perfect -> has organized.' },
      { id: 'q-gr-2-2', type: 'fill_blank', question: 'We ____ (submit) the database project last Friday.', correct_answer: 'submitted', hint: 'Last Friday là mốc quá khứ đã kết thúc.', explanation: 'Quá khứ đơn của submit là submitted.' },
      { id: 'q-gr-2-3', type: 'multiple_choice', question: 'Have you ____ deployed a Vite app to Nginx?', option_a: 'ever', option_b: 'yesterday', option_c: 'ago', option_d: 'last week', correct_answer: 'ever', hint: 'Câu hỏi trải nghiệm với Have you ...', explanation: 'Dùng ever trong câu hỏi thì Hiện tại hoàn thành.' }
    ],
    readings: [],
    extra_exercises: [],
    progress: { answered: 0, correct_count: 0, attempts: 0, completed_at: null, responses: [] },
    extra_progress: null
  };

  lessonDetails['gr-lesson-3'] = {
    lesson: { id: 'gr-lesson-3', path_id: 'dest-b2-conditionals', path_name: 'Câu điều kiện & Mệnh đề quan hệ', name: 'Unit 3: Conditionals Types 1, 2, 3', description: 'Ôn tập 3 loại câu điều kiện phổ biến trong bài thi.' },
    rules: [{ id: 'rule-3-1', title: 'Tóm tắt câu điều kiện', content: '<p>Type 1: If + Present, will + V. Type 2: If + Past, would + V. Type 3: If + Past Perfect, would have + V3.</p>' }],
    exercises: [
      { id: 'q-gr-3-1', type: 'multiple_choice', question: 'If the server ____ down, the failover instance will handle requests.', option_a: 'go', option_b: 'goes', option_c: 'went', option_d: 'had gone', correct_answer: 'goes', hint: 'Mệnh đề chính dùng will handle (Loại 1).', explanation: 'Câu điều kiện loại 1 chia hiện tại đơn ở mệnh đề If.' },
      { id: 'q-gr-3-2', type: 'fill_blank', question: 'If I had studied harder, I would ____ (pass) with an A.', correct_answer: 'have passed', hint: 'Điều kiện loại 3.', explanation: 'would + have + V3 -> have passed.' },
      { id: 'q-gr-3-3', type: 'multiple_choice', question: 'If I ____ you, I would start revising early.', option_a: 'am', option_b: 'was', option_c: 'were', option_d: 'be', correct_answer: 'were', hint: 'Điều kiện loại 2 giả định trái hiện tại.', explanation: 'Dùng were cho mọi ngôi trong điều kiện loại 2 trang trọng.' }
    ],
    readings: [],
    extra_exercises: [],
    progress: null,
    extra_progress: null
  };

  lessonDetails['gr-lesson-4'] = {
    lesson: { id: 'gr-lesson-4', path_id: 'toeic-part5', path_name: 'Cấu trúc Part 5 & Từ loại', name: 'Word Forms & Prepositions in Business', description: 'Nhận diện nhanh vị trí danh/động/tính/trạng từ trong TOEIC Part 5.' },
    rules: [{ id: 'rule-4-1', title: 'Vị trí từ loại cơ bản', content: '<p>Sau mạo từ (a/an/the) và tính từ là Danh từ; bổ nghĩa cho động từ dùng Trạng từ.</p>' }],
    exercises: [
      { id: 'q-gr-4-1', type: 'multiple_choice', question: 'The engineering team completed the migration ____ ahead of schedule.', option_a: 'success', option_b: 'successful', option_c: 'successfully', option_d: 'succeed', correct_answer: 'successfully', hint: 'Cần trạng từ bổ nghĩa cho động từ completed.', explanation: 'Successfully là trạng từ.' },
      { id: 'q-gr-4-2', type: 'multiple_choice', question: 'Please submit your feedback form ____ Friday afternoon.', option_a: 'by', option_b: 'since', option_c: 'during', option_d: 'between', correct_answer: 'by', hint: 'Chỉ hạn chót (trước hoặc vào lúc).', explanation: 'By + mốc thời gian diễn tả deadline.' },
      { id: 'q-gr-4-3', type: 'fill_blank', question: 'Our department appreciates your ____ (participate) in the survey.', correct_answer: 'participation', hint: 'Sau tính từ sở hữu your cần danh từ.', explanation: 'Danh từ của participate là participation.' }
    ],
    readings: [],
    extra_exercises: [],
    progress: null,
    extra_progress: null
  };

  return { groups, lessonsByPath, lessonDetails };
}

let state = null;

function createFreshState() {
  const scenario = getAuditPreviewScenario();
  const presentation = buildScenarioPresentation(scenario);
  const vocab = buildVocabThemesAndSets();
  const grammar = buildGrammarData();

  return {
    scenario,
    maintenanceGroups: {
      wordfmt: { locked: false, title: '', message: '' },
      survey: { locked: false, title: '', message: '' },
      training: { locked: false, title: '', message: '' },
      enrollment: { locked: false, title: '', message: '' },
      english: { locked: false, title: '', message: '' },
      learning: { locked: false, title: '', message: '' },
      clubs: { locked: false, title: '', message: '' },
      community: { locked: false, title: '', message: '' },
      vocab: { locked: false, title: '', message: '' },
      grammar: { locked: false, title: '', message: '' },
      ttcds: { locked: false, title: '', message: '' }
    },
    presentation,
    grades: buildInitialGrades(),
    posts: buildInitialPosts(),
    commentsByPostId: buildInitialComments(),
    clans: buildInitialClans(presentation.can_create_clan),
    clanPostsById: buildInitialClanPosts(),
    clanMembersById: {
      '1': [
        { mssv: '24050126', full_name: 'Nguyễn Vũ Đạt', role: 'leader', contribution_points: 420, avatar_url: AVATAR_ME },
        { mssv: '24050112', full_name: 'Trần Minh Khoa', role: 'vice_leader', contribution_points: 355, avatar_url: AVATAR_KHOA },
        { mssv: '24050188', full_name: 'Lê Ngọc Hân', role: 'elder', contribution_points: 290, avatar_url: AVATAR_HAN },
        { mssv: '24050205', full_name: 'Phạm Hoàng Nam', role: 'member', contribution_points: 185, avatar_url: AVATAR_NAM },
        { mssv: '24050169', full_name: 'Đỗ Gia Bảo', role: 'recruit', contribution_points: 60, avatar_url: AVATAR_BAO }
      ],
      '2': [
        { mssv: '24050188', full_name: 'Lê Ngọc Hân', role: 'leader', contribution_points: 390, avatar_url: AVATAR_HAN },
        { mssv: '24050126', full_name: 'Nguyễn Vũ Đạt', role: 'member', contribution_points: 210, avatar_url: AVATAR_ME },
        { mssv: '24050205', full_name: 'Phạm Hoàng Nam', role: 'member', contribution_points: 175, avatar_url: AVATAR_NAM }
      ]
    },
    clanRequestsById: {
      '1': [
        { id: 701, mssv: '24050144', full_name: 'Võ Thảo Vy', message: 'Mình muốn học thêm về UI/UX và React ạ.', quiz_score: 2, quiz_total: 2, quiz_passed: true, created_at: isoHoursAgo(6), avatar_url: AVATAR_VY },
        { id: 702, mssv: '24050230', full_name: 'Huỳnh Anh Thư', message: 'Em là tân sinh viên K24 muốn tham gia workshop.', quiz_score: 2, quiz_total: 2, quiz_passed: true, created_at: isoHoursAgo(14), avatar_url: makeSvgAvatar('AT', '#0ea5e9', '#6366f1') }
      ]
    },
    clanQuizById: {
      '1': {
        enabled: true,
        min_correct: 1,
        total: 1,
        questions: [
          {
            id: 1,
            question: 'CLB Trí tuệ nhân tạo & Dev BDU sinh hoạt trọng tâm về nội dung nào?',
            options: ['Web, Cloud, AI và kỹ năng lập trình', 'Chỉ thể thao ngoài giờ']
          }
        ]
      },
      '3': {
        enabled: true,
        min_correct: 1,
        total: 1,
        questions: [
          {
            id: 1,
            question: 'Công cụ thiết kế giao diện chính được dùng trong CLB là gì?',
            options: ['Figma & Adobe Suite', 'Notepad']
          }
        ]
      }
    },
    clanDocsById: {
      '1': [
        { id: 801, type: 'drive_folder', title: 'Kho Slide Workshop React & Node 2026', url: 'https://drive.google.com/drive/folders/bdu-ai-dev', shared_by_name: 'Nguyễn Vũ Đạt', created_at: isoHoursAgo(12) },
        { id: 802, type: 'drive_file', title: 'Checklist Deploy Nginx + SSL trên Ubuntu.pdf', url: 'https://drive.google.com/file/d/bdu-nginx-ssl/view', shared_by_name: 'Trần Minh Khoa', created_at: isoHoursAgo(30) },
        { id: 803, type: 'video', title: 'Recap Workshop Git Workflow & Code Review', url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', shared_by_name: 'Lê Ngọc Hân', created_at: isoHoursAgo(60) }
      ],
      '2': [
        { id: 804, type: 'drive_file', title: '600 Từ vựng TOEIC hay gặp nhất.pdf', url: 'https://drive.google.com/file/d/bdu-toeic-600/view', shared_by_name: 'Lê Ngọc Hân', created_at: isoHoursAgo(24) }
      ]
    },
    notifications: [
      { id: 9001, type: 'mention', actor_name: 'Trần Minh Khoa', actor_is_anonymous: false, post_id: 1003, comment_id: null, post_title: 'Tổng hợp tài liệu & sơ đồ ôn tập INF1003 Điện toán đám mây', is_read: false, created_at: isoHoursAgo(1) },
      { id: 9002, type: 'reply', actor_name: 'Trần Minh Khoa', actor_is_anonymous: false, post_id: 1001, comment_id: 5001, post_title: 'Kinh nghiệm cày đồ án Web + đạt A môn Cơ sở dữ liệu', is_read: false, created_at: isoHoursAgo(1.6) },
      { id: 9003, type: 'mention', actor_name: null, actor_is_anonymous: true, post_id: 1001, comment_id: 5003, post_title: 'Kinh nghiệm cày đồ án Web + đạt A môn Cơ sở dữ liệu', is_read: true, created_at: isoHoursAgo(4) }
    ],
    reminderPrefs: {
      consented: true,
      discord_linked: true,
      discord_username: 'vudat.bdu#2405',
      discord_invite_url: 'https://discord.gg/bdu-preview',
      discord_dm_blocked: false
    },
    learningCourses: [
      {
        code: 'INF1003',
        display_code: 'INF1003',
        name: 'Nhập môn Điện toán đám mây',
        is_studying: true,
        has_final_grade: false,
        resource_count: 3,
        post_count: 5,
        request_count: 2,
        semesters: [{ code: '20252', name: 'Học kỳ 2 - Năm học 2025-2026', has_final_grade: false }]
      },
      {
        code: 'INT1312',
        display_code: 'INT1312',
        name: 'Lập trình Web nâng cao',
        is_studying: true,
        has_final_grade: false,
        resource_count: 2,
        post_count: 3,
        request_count: 1,
        semesters: [{ code: '20252', name: 'Học kỳ 2 - Năm học 2025-2026', has_final_grade: false }]
      },
      {
        code: 'INF0983',
        display_code: 'INF0983',
        name: 'Kỹ năng mềm & Chuẩn đầu ra CNTT',
        is_studying: false,
        has_final_grade: true,
        resource_count: 4,
        post_count: 4,
        request_count: 0,
        semesters: [{ code: '20252', name: 'Học kỳ 2 - Năm học 2025-2026', has_final_grade: true }]
      },
      {
        code: 'INT1340',
        display_code: 'INT1340',
        name: 'Cơ sở dữ liệu',
        is_studying: false,
        has_final_grade: true,
        resource_count: 3,
        post_count: 4,
        request_count: 1,
        semesters: [{ code: '20251', name: 'Học kỳ 1 - Năm học 2025-2026', has_final_grade: true }]
      }
    ],
    coursePostsByCode: {
      INF1003: [
        {
          id: 4101,
          kind: 'document',
          title: 'Tài liệu hướng dẫn deploy Nginx + Node.js trên AWS EC2',
          content: 'Tổng hợp đầy đủ các lệnh cấu hình UFW, systemd và reverse proxy dùng cho bài thực hành.',
          url: 'https://drive.google.com/file/d/inf1003-ec2-guide/view',
          is_mine: true,
          is_liked: true,
          like_count: 17,
          comment_count: 1,
          created_at: isoHoursAgo(8),
          attachments: [{ id: 1, type: 'drive_file', url: 'https://drive.google.com/file/d/inf1003-ec2-guide/view', title: 'INF1003 - Huong dan deploy EC2.pdf' }],
          author: { mssv: '24050126', name: 'Nguyễn Vũ Đạt', avatar_url: AVATAR_ME, titles: [TITLES_CATALOG['title:hoc-ba']] }
        },
        {
          id: 4102,
          kind: 'request',
          title: 'Hỏi cách cấu hình biến môi trường DB cho service systemd',
          content: 'Mọi người cho mình hỏi đặt EnvironmentFile ở đâu để khi restart VPS service tự nhận lại được ạ?',
          is_mine: false,
          is_liked: false,
          like_count: 5,
          comment_count: 0,
          created_at: isoHoursAgo(18),
          attachments: [],
          author: { mssv: '24050169', name: 'Đỗ Gia Bảo', avatar_url: AVATAR_BAO, titles: [TITLES_CATALOG['title:dev']] }
        }
      ],
      INT1340: [
        {
          id: 4201,
          kind: 'document',
          title: 'Bộ đề ôn tập SQL & Chuẩn hóa BCNF kèm đáp án',
          content: 'Gồm 40 câu truy vấn JOIN, GROUP BY và bài tập tìm khóa ứng viên.',
          url: 'https://drive.google.com/drive/folders/int1340-sql-review',
          is_mine: true,
          is_liked: true,
          like_count: 23,
          comment_count: 0,
          created_at: isoHoursAgo(36),
          attachments: [{ id: 2, type: 'drive_folder', url: 'https://drive.google.com/drive/folders/int1340-sql-review', title: 'Thư mục đề ôn tập CSDL' }],
          author: { mssv: '24050126', name: 'Nguyễn Vũ Đạt', avatar_url: AVATAR_ME, titles: [TITLES_CATALOG['title:hoc-than']] }
        }
      ]
    },
    quizSetsByCourse: {
      INF1003: [
        {
          id: 601,
          title: 'Bộ đề tổng hợp Điện toán đám mây (Giữa kỳ)',
          description: 'Ôn tập mô hình IaaS / PaaS / SaaS, ảo hóa và container cơ bản.',
          question_count: 6,
          part_count: 2,
          part_sizes: [3, 3],
          minutes_per_part: 10,
          is_mine: true,
          author: { mssv: '24050126', name: 'Nguyễn Vũ Đạt', avatar_url: AVATAR_ME, titles: [TITLES_CATALOG['title:hoc-ba']] },
          progress: [
            { part_index: 0, review: { answered: 2, total_count: 3, completed_at: null }, test: { attempts: 1, best_correct: 3, best_total: 3, completed_at: isoHoursAgo(12) } }
          ]
        }
      ]
    },
    quizPartsById: {
      '601:0': {
        set: { id: 601, title: 'Bộ đề tổng hợp Điện toán đám mây (Giữa kỳ)', minutes_per_part: 10 },
        part_index: 0,
        questions: [
          { id: 'qp-1', question: 'Mô hình nào cung cấp máy chủ ảo, lưu trữ và mạng trực tiếp cho người quản trị?', option_a: 'SaaS', option_b: 'PaaS', option_c: 'IaaS', option_d: 'FaaS', correct_answer: 'C', explanation: 'IaaS (Infrastructure as a Service) cung cấp hạ tầng ảo hóa ở mức máy chủ và mạng.' },
          { id: 'qp-2', question: 'Nginx thường đóng vai trò gì trước Node.js backend?', option_a: 'Trình biên dịch', option_b: 'Reverse Proxy & phục vụ static', option_c: 'Hệ quản trị CSDL', option_d: 'Trình duyệt web', correct_answer: 'B', explanation: 'Nginx làm reverse proxy và serve tài nguyên tĩnh hiệu quả.' },
          { id: 'qp-3', question: 'Cổng mặc định của giao thức HTTPS là bao nhiêu?', option_a: '80', option_b: '22', option_c: '443', option_d: '3000', correct_answer: 'C', explanation: 'HTTPS dùng cổng chuẩn 443.' }
        ]
      }
    },
    practiceBankByCourse: {
      INF0983: {
        enabled: true,
        bank: { id: 1, bank_key: 'default', title: 'Ngân hàng ôn tập Chuẩn đầu ra CNTT', description: 'Luyện theo từng chương hoặc thi thử 50 câu với giải thích chi tiết.', question_count: 4 },
        banks: [{ id: 1, bank_key: 'default', title: 'Ngân hàng ôn tập Chuẩn đầu ra CNTT', is_primary: true, question_count: 4 }],
        stats: { total_questions: 4, answered_count: 2, accuracy_percent: 100, wrong_count: 0, bookmarked_count: 1, completion_percent: 50 },
        chapters: [
          { chapter_index: 1, chapter_title: 'Chương 1: Kiến thức nền tảng & Mạng máy tính', question_count: 2, answered_count: 1 },
          { chapter_index: 2, chapter_title: 'Chương 2: An toàn thông tin & Đạo đức số', question_count: 2, answered_count: 1 }
        ],
        questions: [
          { id: 7001, chapter_index: 1, question_text: 'Giao thức nào dùng để phân giải tên miền thành địa chỉ IP?', options: { A: 'HTTP', B: 'DNS', C: 'FTP', D: 'SMTP' }, correct_answer: 'B', explanation: 'DNS (Domain Name System) phân giải tên miền thành IP.', user_answer: 'B', is_correct: true, bookmarked: true },
          { id: 7002, chapter_index: 1, question_text: 'Tầng nào trong mô hình OSI chịu trách nhiệm định tuyến gói tin?', options: { A: 'Physical', B: 'Data Link', C: 'Network', D: 'Session' }, correct_answer: 'C', explanation: 'Tầng Network (Layer 3) đảm nhận định tuyến IP.', user_answer: null, is_correct: null, bookmarked: false },
          { id: 7003, chapter_index: 2, question_text: 'Xác thực hai yếu tố (2FA) giúp tăng cường lớp bảo vệ nào?', options: { A: 'Tốc độ CPU', B: 'Bảo mật tài khoản khi lộ mật khẩu', C: 'Dung lượng RAM', D: 'Độ phân giải màn hình' }, correct_answer: 'B', explanation: '2FA yêu cầu thêm yếu tố thứ hai ngoài mật khẩu.', user_answer: 'B', is_correct: true, bookmarked: false },
          { id: 7004, chapter_index: 2, question_text: 'Hành vi gửi email giả mạo tổ chức uy tín nhằm đánh cắp thông tin gọi là gì?', options: { A: 'Phishing', B: 'Caching', C: 'Indexing', D: 'Sharding' }, correct_answer: 'A', explanation: 'Phishing là hình thức tấn công lừa đảo giả mạo.', user_answer: null, is_correct: null, bookmarked: false }
        ]
      }
    },
    vocab,
    grammar,
    surveyCourses: [
      { surveyKey: 'sv-inf1003', courseCode: 'INF1003', courseName: 'Nhập môn Điện toán đám mây', lecturer: 'ThS. Lê Hoàng Minh', completed: false },
      { surveyKey: 'sv-int1312', courseCode: 'INT1312', courseName: 'Lập trình Web nâng cao', lecturer: 'TS. Nguyễn Quốc Bảo', completed: false },
      { surveyKey: 'sv-inf0983', courseCode: 'INF0983', courseName: 'Kỹ năng mềm & Chuẩn đầu ra CNTT', lecturer: 'ThS. Phạm Minh Tâm', completed: true }
    ],
    trainingSelection: {
      hocKy: 20252,
      roles: ['5.3'],
      penalty: false,
      bonus616: null,
      ghiChuSv: 'Tham gia Workshop CLB AI-DEV BDU (+4đ)'
    },
    enrollmentPriority: [
      { maMon: 'INT1401', tenMon: 'Trí tuệ nhân tạo ứng dụng', soTc: 3, idToHoc: 'TO-INT1401-01', nhomTo: '01', lop: '24TH01', loai: 'chinh', thuTu: 1 },
      { maMon: 'INT1415', tenMon: 'Kiểm thử và Đảm bảo chất lượng phần mềm', soTc: 3, idToHoc: 'TO-INT1415-01', nhomTo: '01', lop: '24TH01', loai: 'chinh', thuTu: 2 }
    ],
    enrollmentRegistered: [
      {
        id_kqdk: 'KQ-01',
        ngay_dang_ky: '2026-12-01 08:30',
        trang_thai: 'Đã đăng ký',
        to_hoc: { id_to_hoc: 'TO-INF1003-01', ma_mon: 'INF1003', ten_mon: 'Nhập môn Điện toán đám mây', nhom_to: '01', so_tc: 3, lop: '24TH01', tkb: 'Thứ 2, tiết 1 -> 3, P.A304' }
      }
    ],
    ttcdsGroups: [
      { id: 1, name: 'K24 · Tân sinh viên Khoa CNTT (Nhóm A)', mentor: 'Nguyễn Vũ Đạt', member_count: 3 },
      { id: 2, name: 'Nhóm Hỗ trợ Học tập & Tiếng Anh K24', mentor: 'Nguyễn Vũ Đạt', member_count: 2 }
    ],
    ttcdsGroupMembers: {
      '1': [{ mssv: '24050112' }, { mssv: '24050188' }, { mssv: '24050169' }],
      '2': [{ mssv: '24050205' }, { mssv: '24050144' }]
    },
    nextId: 20000
  };
}

export function getMockState() {
  const currentScenario = getAuditPreviewScenario();
  if (!state) {
    state = createFreshState();
  } else if (state.scenario !== currentScenario) {
    state.scenario = currentScenario;
    state.presentation = buildScenarioPresentation(currentScenario);
    state.clans = state.clans.map((clan) => ({
      ...clan,
      can_create_clan: state.presentation.can_create_clan
    }));
  }
  return state;
}

export function resetMockState() {
  state = createFreshState();
  return state;
}

export function setSimulatedMaintenanceGroup(groupId) {
  const current = getMockState();
  for (const key of Object.keys(current.maintenanceGroups)) {
    current.maintenanceGroups[key] = { locked: false, title: '', message: '' };
  }
  if (groupId && Object.prototype.hasOwnProperty.call(current.maintenanceGroups, groupId)) {
    current.maintenanceGroups[groupId] = {
      locked: true,
      title: `Mô phỏng bảo trì nhóm "${groupId}"`,
      message: 'Đây là trạng thái khóa bảo trì giả lập trong chế độ Audit Preview. Các trang thuộc nhóm khác vẫn hoạt động bình thường.'
    };
  }
  return current.maintenanceGroups;
}

export function getSimulatedMaintenanceGroup() {
  const current = getMockState();
  const entry = Object.entries(current.maintenanceGroups).find(([, value]) => value?.locked);
  return entry ? entry[0] : null;
}

export function nextMockId() {
  const current = getMockState();
  current.nextId += 1;
  return current.nextId;
}

export function makeSvgMediaPreview(label = 'Ảnh đính kèm (Audit Preview)') {
  return makeSvgBanner(label, 'Tải lên giả lập trên bộ nhớ trình duyệt', '#0f766e', '#1d4ed8');
}
