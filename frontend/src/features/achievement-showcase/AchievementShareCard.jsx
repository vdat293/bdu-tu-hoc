import { useMemo } from 'react';
import {
  getTierTheme,
  profileFromAchievementAttachment,
  resolveStudentHonorTitle
} from './achievementData.js';
import { getPenStyleMeta, prepareSignatureForPlayback } from './signatureMath.js';
import './achievement-showcase.css';

function signatureToSvgPaths(signature) {
  const prepared = prepareSignatureForPlayback(signature);
  if (!prepared || !prepared.strokes.length) return [];
  return prepared.strokes.map((s) => (
    s.points
      .map((pt, idx) => `${idx === 0 ? 'M' : 'L'}${(pt.x * 320).toFixed(1)} ${(pt.y * 132).toFixed(1)}`)
      .join(' ')
  ));
}

/**
 * Giấy Chứng Nhận Thành Tích BDU hiển thị trong bài viết BDU Confession
 * (`attachment.type === 'achievement_card'`).
 * Bố cục trang trọng kiểu văn bằng chứng nhận, Logo BDU và chữ ký tay sinh viên
 * nằm tinh tế dưới lớp nền giấy ngà.
 */
export default function AchievementShareCard({ card, author = null, onReplay }) {
  const profile = useMemo(() => profileFromAchievementAttachment(card, author), [card, author]);
  const theme = getTierTheme(profile.tier);
  const honorTitle = resolveStudentHonorTitle(profile);
  const sigPaths = useMemo(
    () => (profile.isAnonymous ? [] : signatureToSvgPaths(card?.signature)),
    [card?.signature, profile.isAnonymous]
  );
  const penMeta = getPenStyleMeta(card?.signature?.penStyle || 'obsidian-ink');

  if (!card) return null;

  const gpa4Text = profile.gpa4 !== null ? profile.gpa4.toFixed(2) : '--';
  const gpa10Text = profile.gpa10 !== null ? profile.gpa10.toFixed(2) : '--';

  return (
    <div
      className={`achv-feed-card is-tier-${profile.tier}`}
      data-achievement-tier={profile.tier}
      role="region"
      aria-label={`Giấy chứng nhận thành tích của ${profile.fullName}`}
    >
      {/* Viền chỉ kép & 4 góc họa tiết kiểu giấy chứng nhận */}
      <span className="achv-cert-inner-frame" aria-hidden="true" />

      {/* Lớp nền chìm: Logo BDU ở góc trên phải, Chữ ký tay sinh viên nổi bật ở góc đối diện */}
      <div className="achv-cert-backdrop" aria-hidden="true">
        <img
          className="achv-feed-crest-watermark"
          src="/assets/images/logo-hao-quang-transparent.png"
          width={188}
          height={188}
          alt=""
          decoding="async"
        />
        {sigPaths.length > 0 && (
          <svg
            className="achv-cert-bg-signature"
            viewBox="0 0 320 132"
            fill="none"
            data-testid="achievement-cert-bg-signature"
          >
            {sigPaths.map((d, idx) => (
              <path
                key={idx}
                d={d}
                stroke={penMeta.stops[0]}
                strokeWidth="4.4"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ))}
          </svg>
        )}
      </div>

      {/* 1. Đầu văn bằng: Banner chính thống BDU & Huy hiệu xếp loại */}
      <div className="achv-feed-top">
        <div className="achv-cert-banner-wrap">
          <img
            src="/assets/images/logo-bdu-eng.png"
            width={168}
            height={52}
            alt="Đại học Bình Dương"
            className="achv-cert-banner-img"
            decoding="async"
          />
        </div>
        <span className="achv-feed-tier-pill">✦ {profile.classification || theme.label}</span>
      </div>

      {/* 2. Quốc hiệu / Tiêu đề Giấy chứng nhận & Thông tin sinh viên */}
      <div className="achv-cert-head">
        <span className="achv-cert-doc-title">GIẤY CHỨNG NHẬN</span>
        <span className="achv-cert-doc-sub">Chứng nhận thành tích học tập sinh viên</span>
        <div className="achv-cert-rule" aria-hidden="true">
          <span className="achv-cert-rule-line" />
          <span className="achv-cert-rule-diamond">◆</span>
          <span className="achv-cert-rule-line" />
        </div>
        <span className="achv-cert-honor-kicker">{honorTitle}</span>
        <h4 className="achv-feed-name">{profile.fullName}</h4>
        {!profile.isAnonymous && profile.mssv && (
          <span className="achv-cert-mssv">MSSV · {profile.mssv}</span>
        )}
      </div>

      {/* 3. Thông tin Khóa · Khoa · Lớp · Thứ hạng */}
      <div className="achv-feed-meta">
        {profile.cohort && <span className="achv-feed-chip">Khóa <strong>{profile.cohort}</strong></span>}
        {profile.faculty && <span className="achv-feed-chip">Khoa <strong>{profile.faculty}</strong></span>}
        {!profile.isAnonymous && profile.className && (
          <span className="achv-feed-chip">Lớp <strong>{profile.className}</strong></span>
        )}
        {profile.rankLabel && <span className="achv-feed-chip is-accent">♛ {profile.rankLabel}</span>}
      </div>

      {/* 4. Bảng chỉ số học tập (nền kính mờ để nổi logo & chữ ký phía dưới) */}
      <div className="achv-feed-stats">
        <div className="achv-feed-stat is-hero">
          <span className="achv-feed-stat-label">GPA (4.0)</span>
          <strong className="achv-feed-stat-val">{gpa4Text}</strong>
        </div>
        <div className="achv-feed-stat">
          <span className="achv-feed-stat-label">GPA (10)</span>
          <strong className="achv-feed-stat-val">{gpa10Text}</strong>
        </div>
        <div className="achv-feed-stat">
          <span className="achv-feed-stat-label">Tín chỉ đạt</span>
          <strong className="achv-feed-stat-val">{profile.credits} TC</strong>
        </div>
      </div>

      {/* 5. Chân giấy chứng nhận: Xác nhận & nút mở trình chiếu chứng nhận */}
      <div className="achv-feed-footer">
        <div className="achv-cert-attest">
          <span className="achv-feed-verified">◈ BDU ACADEMIC VERIFIED</span>
          <span className="achv-cert-attest-sub">
            BDU Tự Học · {profile.academicYears || 'Học · Hỏi · Hiểu · Hành'}
          </span>
        </div>

        {onReplay && (
          <button
            type="button"
            className="achv-feed-replay-btn"
            onClick={() => onReplay(profile, profile.isAnonymous ? null : (card.signature || null))}
          >
            Xem chứng nhận
          </button>
        )}
      </div>
    </div>
  );
}
