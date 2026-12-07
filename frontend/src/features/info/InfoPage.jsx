import { lazy, Suspense, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { getProfile } from '../../api/academics.js';
import { getMyIdentityPresentation } from '../../api/identity.js';
import { useAuth, useToasts } from '../../app/providers.jsx';
import { SkeletonBlock } from '../../components/feedback/Loading.jsx';
import '../achievement-showcase/achievement-trigger.css';

const AchievementShowcaseModal = lazy(() => import('../achievement-showcase/AchievementShowcaseModal.jsx'));

const PROFILE_RECORD_KEYS = ['ds_thong_tin_sinh_vien', 'thong_tin_sinh_vien', 'student', 'sinh_vien'];
const PROFILE_FIELD_KEYS = new Set([
  'ho_ten', 'ho_va_ten', 'ten_day_du', 'ten_sinh_vien', 'name',
  'ma_sinh_vien', 'ma_sv', 'mssv', 'userName', 'username', 'user_name',
  'ngay_sinh', 'ngay_thang_nam_sinh', 'gioi_tinh', 'ten_gioi_tinh',
  'lop', 'lop_hanh_chinh', 'ma_lop', 'nganh', 'ten_nganh', 'khoa', 'ten_khoa',
  'student_image', 'hinh_anh', 'url_hinh_anh', 'image', 'anh_the', 'avatar'
]);

function parseProfileValue(value) {
  if (typeof value !== 'string') return value;
  const raw = value.trim();
  if (!raw || (!raw.startsWith('{') && !raw.startsWith('['))) return value;
  try { return JSON.parse(raw); } catch { return value; }
}

function profileRecord(response) {
  const queue = [parseProfileValue(response)];
  const seen = new Set();

  while (queue.length) {
    const current = parseProfileValue(queue.shift());
    if (!current || (typeof current !== 'object' && !Array.isArray(current))) continue;
    if (seen.has(current)) continue;
    seen.add(current);

    if (Array.isArray(current)) {
      queue.push(...current);
      continue;
    }

    // The proxy attaches `student_image` at the response root. Inspect the
    // actual data/record container first, otherwise that metadata object would
    // win and every academic field would look empty.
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
    if (keys.some((key) => PROFILE_FIELD_KEYS.has(key))) return current;
  }

  return {};
}

function field(profile, keys, fallback = '---') {
  return keys.map((key) => profile?.[key]).find((val) => val !== undefined && val !== null && String(val).trim() !== '') || fallback;
}

function getInitials(name) {
  const parts = String(name || 'SV').trim().split(/\s+/);
  return parts.length > 1 ? `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase() : parts[0].slice(0, 2).toUpperCase();
}

function InfoPageSkeleton() {
  return (
    <section id="tab-profile" className="tab-pane active" role="status" aria-label="Đang tải hồ sơ sinh viên">
      <div className="section-header-box glass-panel">
        <div className="skeleton-copy">
          <SkeletonBlock className="skeleton-line heading" />
          <SkeletonBlock className="skeleton-line wide" />
        </div>
      </div>
      <div className="bdu-profile-bento-grid">
        <div className="profile-hero-card glass-panel">
          <div className="hero-card-body">
            <SkeletonBlock className="skeleton-avatar profile" />
            <div className="skeleton-copy skeleton-profile-copy">
              <SkeletonBlock className="skeleton-line title" />
              <SkeletonBlock className="skeleton-line medium" />
              <div className="skeleton-chip-row">
                {[1, 2, 3].map((chip) => <SkeletonBlock className="skeleton-chip" key={chip} />)}
              </div>
            </div>
          </div>
        </div>
        <div className="profile-sub-grid">
          {[1, 2].map((card) => (
            <div className="sub-bento-card glass-panel" key={card}>
              <SkeletonBlock className="skeleton-line heading" />
              <div className="skeleton-table compact">
                {[1, 2, 3, 4].map((row) => <SkeletonBlock className="skeleton-table-row" key={row} />)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default function InfoPage() {
  const auth = useAuth();
  const { notify } = useToasts();
  const [showcaseOpen, setShowcaseOpen] = useState(false);
  const showcaseOpenerRef = useRef(null);

  const profile = useQuery({
    queryKey: ['profile', auth.user?.mssv],
    queryFn: ({ signal }) => getProfile(auth.token, { idsv: auth.user?.idsv, mssv: auth.user?.mssv, signal }),
    enabled: Boolean(auth.token),
    retry: (failureCount, error) => error?.status !== 401 && failureCount < 2,
    refetchOnReconnect: true,
    refetchOnWindowFocus: true
  });

  const presentation = useQuery({
    queryKey: ['identity-presentation', auth.user?.mssv],
    queryFn: ({ signal }) => getMyIdentityPresentation(auth.token, { signal }),
    enabled: Boolean(auth.token)
  });

  const storedProfile = presentation.data || {};
  const person = { ...storedProfile, ...profileRecord(profile.data) };
  const fullName = field(person, ['ho_ten', 'ho_va_ten', 'ten_day_du', 'ten_sinh_vien', 'name'], auth.user?.name || 'Sinh viên BDU');
  const mssv = field(person, ['ma_sinh_vien', 'ma_sv', 'mssv', 'userName', 'username', 'user_name'], auth.user?.mssv || '---');
  const dob = field(person, ['ngay_sinh', 'ngay_thang_nam_sinh', 'birth_date']);
  const gender = field(person, ['gioi_tinh', 'ten_gioi_tinh', 'gioi_tinh_name']);
  const faculty = field(person, ['ten_khoa', 'ten_khoa_quan_ly', 'khoa', 'khoa_quan_ly', 'faculty_name', 'student_faculty_code']);
  const major = field(person, ['ten_chuyen_nganh', 'ten_nganh', 'ten_nganh_dao_tao', 'nganh_dao_tao', 'nganh', 'major_name']);
  const className = field(person, ['ten_lop', 'ten_lop_hanh_chinh', 'lop_hanh_chinh', 'lop', 'ma_lop', 'student_class_code']);
  const status = field(person, ['ten_tinh_trang', 'tinh_trang_hoc', 'trang_thai_hoc', 'hien_dien_sv', 'trang_thai'], 'Đang học');
  const cohort = field(person, ['nien_khoa', 'ten_nien_khoa', 'khoa_hoc', 'nien_khoa_dao_tao', 'student_cohort']);
  const advisor = field(person, ['ten_co_van_hoc_tap', 'ho_ten_co_van_hoc_tap', 'ten_cvht', 'ho_ten_cvht', 'ten_giang_vien'], 'Chưa cập nhật');
  const advisorId = field(person, ['ma_co_van_hoc_tap', 'ma_cvht', 'tai_khoan_cvht', 'ma_giang_vien'], '--');
  const photo = profile.data?.student_image
    || person.student_image
    || person.avatar_url
    || person.hinh_anh
    || person.url_hinh_anh
    || person.image
    || person.anh_the
    || person.avatar;

  const copyMssv = () => {
    if (mssv && mssv !== '---') {
      navigator.clipboard?.writeText(mssv);
      notify(`Đã sao chép MSSV: ${mssv}`, 'success');
    }
  };

  if (profile.isLoading) return <InfoPageSkeleton />;

  return (
    <section id="tab-profile" className="tab-pane active">
      <div className="section-header-box glass-panel">
        <img className="brand-watermark" src="/assets/images/logo-bdu-eng.png" alt="" aria-hidden="true" />
        <div>
          <h2 className="section-title">Lý Lịch & Hồ Sơ Sinh Viên</h2>
          <p className="section-desc">Thông tin học vụ cá nhân được đồng bộ từ cổng quản lý sinh viên BDU</p>
        </div>
        <div className="achv-hero-action-slot">
          <button
            ref={showcaseOpenerRef}
            id="btn-info-achievement-showcase"
            type="button"
            className="achv-trigger-btn"
            onClick={() => setShowcaseOpen(true)}
          >
            <span className="achv-trigger-spark" aria-hidden="true">✦</span>
            <span>Chứng nhận</span>
          </button>
        </div>
      </div>

      <div className="bdu-profile-bento-grid">
        {/* 1. Hero Master Student Card */}
        <div className="profile-hero-card glass-panel">
          <div className="hero-card-header">
            <div className="bdu-badge-brand">
              <img
                className="bdu-badge-logo"
                src="/assets/images/logo-hao-quang-transparent.png"
                alt="Logo Đại học Bình Dương"
              />
              <span>TRƯỜNG ĐẠI HỌC BÌNH DƯƠNG</span>
              <span className="badge-pipe">|</span>
              <span className="brand-sub">CỔNG QUẢN LÝ ĐÀO TẠO BDU</span>
            </div>
            <div className="live-sync-badge">
              <span className="pulse-dot"></span>
              <span>Đồng bộ thời gian thực</span>
            </div>
          </div>

          <div className="hero-card-body">
            <div className="student-avatar-box">
              <div className="avatar-ring">
                {photo ? (
                  <img id="profile-student-photo" src={photo} alt="Ảnh sinh viên" className="student-avatar-img" />
                ) : (
                  <div id="card-avatar" className="student-avatar-fallback">
                    {getInitials(fullName)}
                  </div>
                )}
              </div>
              <div className="student-status-badge">
                <span className="status-indicator"></span>
                <span id="p-status">{status}</span>
              </div>
            </div>

            <div className="student-core-info">
              <div className="name-row">
                <h2 id="p-fullname" className="student-main-name">{fullName}</h2>
                <span className="verified-icon" title="Hồ sơ đã xác thực từ BDU">✓</span>
              </div>

              <div className="mssv-copy-row">
                <div
                  className="mssv-badge"
                  onClick={copyMssv}
                  style={{ cursor: 'pointer' }}
                  title="Bấm để sao chép MSSV"
                >
                  <span className="mssv-label">MSSV:</span>
                  <strong id="p-mssv" className="mssv-number">{mssv}</strong>
                </div>
                <span className="meta-tag">
                  <span id="p-dob">{dob}</span>
                </span>
                <span className="meta-tag">
                  <span id="p-gender">{gender}</span>
                </span>
              </div>

              <div className="quick-chips-row">
                <div className="info-chip">
                  <div className="chip-content">
                    <span className="chip-title">Khoa</span>
                    <span id="p-faculty" className="chip-val">{faculty}</span>
                  </div>
                </div>

                <div className="info-chip">
                  <div className="chip-content">
                    <span className="chip-title">Ngành</span>
                    <span id="p-major" className="chip-val">{major}</span>
                  </div>
                </div>

                <div className="info-chip">
                  <div className="chip-content">
                    <span className="chip-title">Lớp</span>
                    <span id="p-class" className="chip-val chip-highlight">{className}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* 2. Dual Sub Bento Grid */}
        <div className="profile-sub-grid">
          {/* Sub Card A: Chi tiết học vụ */}
          <div className="sub-bento-card glass-panel">
            <div className="card-head-mini">
              <div className="card-head-title">
                <h3>Thông Tin Khóa Học & Đào Tạo</h3>
              </div>
              <span className="badge-mini badge-pill-blue">Chính Quy</span>
            </div>

            <div className="bento-list-items">
              <div className="bento-item">
                <div className="item-left">
                  <span className="item-label">Bậc hệ đào tạo</span>
                </div>
                <strong id="p-education-level" className="item-value">Đại học chính quy</strong>
              </div>

              <div className="bento-item">
                <div className="item-left">
                  <span className="item-label">Niên khóa đào tạo</span>
                </div>
                <strong id="p-cohort-years" className="item-value text-blue">{cohort}</strong>
              </div>

              <div className="bento-item">
                <div className="item-left">
                  <span className="item-label">Hình thức học</span>
                </div>
                <span className="item-value">Tích lũy tín chỉ</span>
              </div>

              <div className="bento-item">
                <div className="item-left">
                  <span className="item-label">Trạng thái hồ sơ</span>
                </div>
                <span className="item-value text-emerald">Đầy đủ & Hợp lệ</span>
              </div>
            </div>
          </div>

          {/* Sub Card B: Cố vấn học tập */}
          <div className="sub-bento-card glass-panel">
            <div className="card-head-mini">
              <div className="card-head-title">
                <h3>Cố Vấn Học Tập (CVHT)</h3>
              </div>
              <span className="badge-mini badge-pill-emerald">Quản Nhiệm</span>
            </div>

            <div className="advisor-profile-box">
              <div className="advisor-header-inline">
                <div className="advisor-avatar-circle">
                  <span>GV</span>
                </div>
                <div className="advisor-title-info">
                  <h4 id="p-advisor-name" className="advisor-name">{advisor}</h4>
                  <div className="advisor-sub">
                    <span>Mã CB: <strong id="p-advisor-id">{advisorId}</strong></span>
                    <span className="dot-separator">•</span>
                    <span>BDU</span>
                  </div>
                </div>
              </div>

              <div className="advisor-actions">
                <a
                  id="btn-mail-advisor"
                  href={advisor !== 'Chưa cập nhật' ? `mailto:${advisorId}@bdu.edu.vn` : '#'}
                  className="btn-advisor-action"
                  title="Gửi email cho cố vấn"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <rect width="20" height="16" x="2" y="4" rx="2" />
                    <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                  </svg>
                  <span>Gửi email trao đổi</span>
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>

      {showcaseOpen && (
        <Suspense fallback={null}>
          <AchievementShowcaseModal
            open={showcaseOpen}
            onClose={() => setShowcaseOpen(false)}
            openerRef={showcaseOpenerRef}
          />
        </Suspense>
      )}
    </section>
  );
}
