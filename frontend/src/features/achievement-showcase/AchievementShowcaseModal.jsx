import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { createCommunityPost } from '../../api/community.js';
import { useAuth, useToasts } from '../../app/providers.jsx';
import { useViewportDialog } from '../../components/ViewportModal.jsx';
import { buildAchievementCardPayload } from './achievementData.js';
import { createAchievementStage } from './AchievementScene3D.js';
import {
  exportAchievementPng,
  isVideoRecordingSupported,
  recordAchievementVideo
} from './exportPipeline.js';
import SignaturePad from './SignaturePad.jsx';
import { RECORDING_DURATION_SEC } from './timeline.js';
import { useAchievementData } from './useAchievementData.js';
import './achievement-showcase.css';

function ShareArrowIcon() {
  return (
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 4l7 7-7 7" />
      <path d="M21 11H11a7 7 0 0 0-7 7v2" />
    </svg>
  );
}

function ReplayIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M3 12a9 9 0 1 0 3-6.7L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

function CreateCertificateIcon() {
  return (
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l1.9 4.6L18.5 9.5l-4.6 1.9L12 16l-1.9-4.6L5.5 9.5l4.6-1.9L12 3z" />
      <path d="M19 15v6" />
      <path d="M16 18h6" />
    </svg>
  );
}

/**
 * Trình chiếu Khoe Thành Tích 9:16 theo phong cách Facebook Reels tinh gọn:
 *  - Không còn hộp viền hay bảng công cụ bên phải: chỉ giữ khung 9:16 ở trung tâm
 *    cùng đúng 1 nút tròn Share nổi bên ngoài góc dưới phải (bấm mở menu xuất
 *    PNG / Video / Confession / Phát lại / Ký lại).
 *  - Ảnh đại diện luôn đồng bộ theo ảnh sinh viên đã tải lên (`showAvatar: true`).
 */
export default function AchievementShowcaseModal({
  open,
  onClose,
  externalProfile = null,
  externalSignature = null,
  onCreateOwn = null,
  openerRef = null
}) {
  const [switchedToOwn, setSwitchedToOwn] = useState(false);
  const isReplayOnly = Boolean(externalProfile) && !switchedToOwn;
  const auth = useAuth();
  const { notify } = useToasts();
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const dialogRef = useRef(null);
  const closeBtnRef = useRef(null);
  const stageHostRef = useRef(null);
  const stageCtrlRef = useRef(null);
  const recordAbortRef = useRef(null);
  const shareWrapRef = useRef(null);

  const ownData = useAchievementData({ enabled: open && !isReplayOnly });
  const profile = isReplayOnly ? externalProfile : ownData.profile;
  const savedSignature = isReplayOnly ? externalSignature : ownData.signature;
  const hasSavedSignature = isReplayOnly ? Boolean(externalSignature?.strokes?.length) : ownData.hasSignature;
  const isDataLoading = !isReplayOnly && ownData.isLoading;

  const [view, setView] = useState('loading'); // 'loading' | 'setup' | 'stage' | 'share'
  const [shareMenuOpen, setShareMenuOpen] = useState(false);
  const [exportingPng, setExportingPng] = useState(false);
  const [recordingPct, setRecordingPct] = useState(null);
  const [shareCaption, setShareCaption] = useState('');
  const [shareAnonymous, setShareAnonymous] = useState(false);
  const [shareSubmitted, setShareSubmitted] = useState(false);
  const [stageNonce, setStageNonce] = useState(0);

  const displayOptions = useMemo(() => ({
    showMssv: true,
    showAvatar: true,
    showRank: true
  }), []);

  const handleClose = useCallback(() => {
    recordAbortRef.current?.abort?.();
    recordAbortRef.current = null;
    setRecordingPct(null);
    setShareMenuOpen(false);
    setShareSubmitted(false);
    setShareCaption('');
    setShareAnonymous(false);
    setSwitchedToOwn(false);
    onClose?.();
  }, [onClose]);

  useViewportDialog(open, handleClose, dialogRef, closeBtnRef, openerRef);

  useEffect(() => {
    if (!open || externalProfile) {
      setSwitchedToOwn(false);
    }
  }, [open, externalProfile]);

  // Đóng popover Share khi bấm ra ngoài
  useEffect(() => {
    if (!shareMenuOpen) return undefined;
    const onDocPointerDown = (event) => {
      if (shareWrapRef.current && !shareWrapRef.current.contains(event.target)) {
        setShareMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onDocPointerDown);
    return () => document.removeEventListener('pointerdown', onDocPointerDown);
  }, [shareMenuOpen]);

  // Chọn màn hình mở đầu
  useEffect(() => {
    if (!open) {
      setView('loading');
      setShareMenuOpen(false);
      return;
    }
    if (isReplayOnly) {
      setView('stage');
      return;
    }
    if (ownData.signatureLoading || ownData.isLoading) {
      setView('loading');
      return;
    }
    setView((prev) => {
      if (prev === 'share') return prev;
      if (prev === 'stage' && hasSavedSignature) return prev;
      return hasSavedSignature ? 'stage' : 'setup';
    });
  }, [open, isReplayOnly, ownData.signatureLoading, ownData.isLoading, hasSavedSignature]);

  const profileRef = useRef(profile);
  profileRef.current = profile;
  const savedSignatureRef = useRef(savedSignature);
  savedSignatureRef.current = savedSignature;

  // Khóa ổn định chỉ đổi khi dữ liệu hiển thị thật sự thay đổi, tránh refetch nền làm reset WebGL giữa chừng
  const stageDataKey = useMemo(() => {
    if (!profile) return '';
    return JSON.stringify({
      n: profile.fullName,
      m: profile.mssv,
      c: profile.className,
      k: profile.cohort,
      f: profile.faculty,
      ay: profile.academicYears,
      g4: profile.gpa4,
      g10: profile.gpa10,
      cr: profile.credits,
      pc: profile.passedCourses,
      cl: profile.classification,
      tr: profile.tier,
      rk: profile.rankLabel,
      rkt: profile.rankTopCaption,
      an: Boolean(profile.isAnonymous),
      av: profile.avatarUrl,
      avc: (profile.avatarCandidates || []).join('|'),
      sp: savedSignature?.penStyle || '',
      sw: savedSignature?.strokeWidth || 0,
      sc: savedSignature?.strokes?.length || 0,
      s0: savedSignature?.strokes?.[0]?.[0]?.x || 0
    });
  }, [profile, savedSignature]);

  // Khởi tạo / dọn dẹp Three.js 9:16 Stage
  useEffect(() => {
    if (!open || view !== 'stage' || !stageHostRef.current || !profileRef.current) {
      return undefined;
    }
    let cancelled = false;
    const host = stageHostRef.current;

    (async () => {
      const ctrl = await createAchievementStage({
        host,
        profile: profileRef.current,
        signature: savedSignatureRef.current,
        displayOptions
      });
      if (cancelled) {
        ctrl?.dispose?.();
        return;
      }
      stageCtrlRef.current = ctrl;
    })();

    return () => {
      cancelled = true;
      recordAbortRef.current?.abort?.();
      recordAbortRef.current = null;
      stageCtrlRef.current?.dispose?.();
      stageCtrlRef.current = null;
    };
  }, [open, view, stageDataKey, displayOptions, stageNonce]);

  const handleSaveSignature = async (normalizedSignature) => {
    try {
      await ownData.saveSignature(normalizedSignature);
      notify('Đã lưu chữ ký mẫu vào tài khoản BDU!', 'success');
      setView('stage');
      setStageNonce((n) => n + 1);
    } catch (err) {
      notify(err?.message || 'Không thể lưu chữ ký lên server, thử lại sau.', 'error');
    }
  };

  const handleReplay = () => {
    if (recordingPct !== null) return;
    setShareMenuOpen(false);
    stageCtrlRef.current?.playFromStart?.();
  };

  const handleCreateOwn = () => {
    if (recordingPct !== null) return;
    setShareMenuOpen(false);
    setShareSubmitted(false);
    setShareCaption('');
    setShareAnonymous(false);
    setView('loading');
    if (typeof onCreateOwn === 'function') {
      onCreateOwn();
    } else {
      setSwitchedToOwn(true);
    }
  };

  const handleExportPng = async () => {
    if (!profile || exportingPng) return;
    setShareMenuOpen(false);
    setExportingPng(true);
    try {
      await exportAchievementPng({
        profile,
        signature: savedSignature,
        displayOptions
      });
      notify('Đã tải xuống ảnh thành tích 9:16 (1080×1920 PNG)!', 'success');
    } catch (err) {
      notify(err?.message || 'Không thể xuất ảnh PNG 9:16.', 'error');
    } finally {
      setExportingPng(false);
    }
  };

  const handleRecordVideo = async () => {
    if (!stageCtrlRef.current || recordingPct !== null) return;
    setShareMenuOpen(false);
    const canvas = stageCtrlRef.current.getCanvas?.();
    if (!isVideoRecordingSupported(canvas)) {
      notify('Trình duyệt này chưa hỗ trợ quay video trực tiếp. Bạn hãy tải ảnh PNG 9:16 nhé!', 'warning');
      return;
    }

    const controller = new window.AbortController();
    recordAbortRef.current = controller;
    setRecordingPct(1);
    try {
      const result = await recordAchievementVideo({
        stage: stageCtrlRef.current,
        profile,
        durationSec: RECORDING_DURATION_SEC,
        fps: 30,
        onProgress: (pct) => setRecordingPct(pct),
        signal: controller.signal
      });
      notify(`Đã xuất video 9:16 (${result.ext.toUpperCase()}) thành công!`, 'success');
    } catch (err) {
      if (err?.name !== 'AbortError') {
        notify(err?.message || 'Không thể xuất video 9:16.', 'error');
      }
    } finally {
      recordAbortRef.current = null;
      setRecordingPct(null);
    }
  };

  const handleCancelRecording = () => {
    recordAbortRef.current?.abort?.();
  };

  const confessionPayload = useMemo(() => {
    if (!profile) return null;
    return buildAchievementCardPayload(profile, savedSignature, {
      isAnonymous: shareAnonymous,
      displayOptions
    });
  }, [profile, savedSignature, shareAnonymous, displayOptions]);

  const shareMutation = useMutation({
    mutationFn: async () => {
      if (!confessionPayload) throw new Error('Không tìm thấy dữ liệu thành tích.');
      return createCommunityPost(auth.token, {
        title: 'BDU Confession',
        content: shareCaption.trim(),
        scope: 'school',
        scopeId: null,
        category: 'confession',
        isAnonymous: shareAnonymous,
        attachments: [confessionPayload]
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['confession'] });
      setShareSubmitted(true);
      notify('Đã chia sẻ thẻ thành tích lên BDU Confession!', 'success');
    },
    onError: (err) => {
      notify(err?.message || 'Không thể đăng thẻ thành tích lên Confession.', 'error');
    }
  });

  if (!open) return null;

  const isRecording = recordingPct !== null;

  return createPortal(
    <div
      id="achievement-showcase-modal"
      className="achv-modal-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isRecording) handleClose();
      }}
    >
      <div
        ref={dialogRef}
        className={view === 'stage' ? 'achv-reels-dialog' : 'achv-compact-dialog'}
        role="dialog"
        aria-modal="true"
        aria-label="Trình chiếu chứng nhận BDU"
        tabIndex={-1}
      >
        {/* Nút đóng tinh gọn góc trên phải màn hình (nằm trong dialogRef để Tab focus trap bao phủ đầy đủ) */}
        <button
          ref={closeBtnRef}
          type="button"
          className="achv-viewport-close-btn"
          onClick={handleClose}
          disabled={isRecording}
          aria-label="Đóng trình chiếu thành tích"
          title="Đóng (Esc)"
        >
          ✕
        </button>
        {view === 'loading' && (
          <div className="achv-loading-box" role="status">
            <div className="achv-spinner" aria-hidden="true" />
            <p>{isDataLoading ? 'Đang đồng bộ bảng điểm, hồ sơ & chữ ký BDU…' : 'Đang chuẩn bị sân khấu 9:16…'}</p>
          </div>
        )}

        {view === 'setup' && !isReplayOnly && (
          <SignaturePad
            initialSignature={savedSignature}
            onSaveAndPlay={handleSaveSignature}
            onCancel={hasSavedSignature ? () => setView('stage') : undefined}
            saving={ownData.savingSignature}
            hasExisting={hasSavedSignature}
          />
        )}

        {view === 'stage' && profile && (
          <div className="achv-reels-wrap">
            {/* CHỈ KHUNG 9:16 THUẦN TÚY Ở GIỮA */}
            <div className="achv-reels-frame" ref={stageHostRef}>
              {isRecording && (
                <div className="achv-recording-overlay" role="status" aria-live="polite">
                  <span className="achv-rec-dot" />
                  <span>Đang ghi video 9:16… {recordingPct}%</span>
                  <button type="button" className="achv-rec-cancel" onClick={handleCancelRecording}>
                    Hủy
                  </button>
                </div>
              )}
            </div>

            {/* Bảng điều khiển nổi bên ngoài khung 9:16: Phát lại + Tạo của bạn khi xem của người khác; Chia sẻ khi xem bản cá nhân */}
            {isReplayOnly ? (
              <div className="achv-reels-rail is-replay-rail">
                <button
                  type="button"
                  className="achv-reels-action"
                  onClick={handleReplay}
                  disabled={isRecording}
                  aria-label="Phát lại chứng nhận từ đầu"
                  title="Phát lại từ đầu"
                >
                  <span className="achv-reels-share-orb" aria-hidden="true">
                    <ReplayIcon />
                  </span>
                  <span className="achv-reels-orb-label">Phát lại</span>
                </button>
                <button
                  type="button"
                  className="achv-reels-action is-create-cta"
                  onClick={handleCreateOwn}
                  disabled={isRecording}
                  aria-label="Tạo chứng nhận của bạn"
                  title="Tạo chứng nhận thành tích của riêng bạn"
                >
                  <span className="achv-reels-create-orb" aria-hidden="true">
                    <CreateCertificateIcon />
                  </span>
                  <span className="achv-reels-orb-label is-create-label">Tạo của bạn</span>
                </button>
              </div>
            ) : (
              <div className="achv-reels-rail" ref={shareWrapRef}>
                {shareMenuOpen && (
                  <div className="achv-share-popover" role="menu" aria-label="Tùy chọn chia sẻ 9:16">
                    <button
                      type="button"
                      role="menuitem"
                      className="achv-share-item"
                      onClick={handleExportPng}
                      disabled={exportingPng || isRecording}
                    >
                      <span aria-hidden="true">⬇</span>
                      <span>{exportingPng ? 'Đang tạo PNG…' : 'Tải ảnh 9:16 (PNG)'}</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="achv-share-item"
                      onClick={handleRecordVideo}
                      disabled={isRecording || exportingPng}
                    >
                      <span aria-hidden="true">▶</span>
                      <span>Xuất Video 9:16</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="achv-share-item"
                      onClick={() => {
                        setShareMenuOpen(false);
                        setShareSubmitted(false);
                        setView('share');
                      }}
                      disabled={isRecording}
                    >
                      <span aria-hidden="true">✦</span>
                      <span>Chia sẻ lên BDU Confession</span>
                    </button>
                    <div className="achv-share-divider" />
                    <button
                      type="button"
                      role="menuitem"
                      className="achv-share-item"
                      onClick={handleReplay}
                      disabled={isRecording}
                    >
                      <span aria-hidden="true">↻</span>
                      <span>Phát lại từ đầu</span>
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      className="achv-share-item"
                      onClick={() => {
                        setShareMenuOpen(false);
                        setView('setup');
                      }}
                      disabled={isRecording}
                    >
                      <span aria-hidden="true">✎</span>
                      <span>Ký lại chữ ký mẫu</span>
                    </button>
                  </div>
                )}

                <button
                  type="button"
                  className={`achv-reels-action${shareMenuOpen ? ' is-open' : ''}`}
                  onClick={() => setShareMenuOpen((prev) => !prev)}
                  disabled={isRecording}
                  aria-label="Chia sẻ thành tích 9:16"
                  aria-haspopup="menu"
                  aria-expanded={shareMenuOpen}
                  title="Chia sẻ / Tải xuống"
                >
                  <span className={`achv-reels-share-orb${shareMenuOpen ? ' is-open' : ''}`} aria-hidden="true">
                    <ShareArrowIcon />
                  </span>
                  <span className="achv-reels-orb-label">Chia sẻ</span>
                </button>
              </div>
            )}

            {/* Tóm tắt semantic cho trình đọc màn hình & kiểm thử */}
            <div className="achv-sr-only" data-testid="achievement-sr-summary">
              <span>{profile.fullName}</span>
              {profile.cohort && <span>Khóa {profile.cohort}</span>}
              {profile.faculty && <span>Khoa {profile.faculty}</span>}
              {profile.className && <span>Lớp {profile.className}</span>}
              <span>GPA 4.0: {profile.gpa4 !== null ? profile.gpa4.toFixed(2) : '--'}</span>
              <span>GPA 10: {profile.gpa10 !== null ? profile.gpa10.toFixed(2) : '--'}</span>
              <span>Tín chỉ: {profile.credits} TC</span>
              <span>Xếp loại: {profile.classification}</span>
            </div>
          </div>
        )}

        {view === 'share' && !isReplayOnly && profile && (
          <div className="achv-share-box">
            <div className="achv-sig-head">
              <span className="achv-sig-eyebrow">BDU CONFESSION · THẺ VINH DANH</span>
              <h3 className="achv-sig-title">Chia sẻ thành tích lên bảng tin trường</h3>
            </div>

            {shareSubmitted ? (
              <div className="achv-share-done">
                <p>Thẻ chứng nhận của bạn đã xuất hiện trên <strong>BDU Confession</strong>. Mọi người có thể bấm <strong>Xem chứng nhận</strong> ngay trên thẻ!</p>
                <div className="achv-sig-footer">
                  <button type="button" className="achv-btn-secondary" onClick={() => setView('stage')}>
                    Quay lại thẻ 9:16
                  </button>
                  <button
                    type="button"
                    className="achv-btn-primary"
                    onClick={() => {
                      handleClose();
                      navigate('/confession');
                    }}
                  >
                    Mở BDU Confession →
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div className="achv-share-preview-summary">
                  <div>
                    <strong>{shareAnonymous ? 'Sinh viên BDU ẩn danh' : profile.fullName}</strong>
                    <span>
                      {[
                        profile.cohort && `Khóa ${profile.cohort}`,
                        profile.faculty && `Khoa ${profile.faculty}`,
                        !shareAnonymous && profile.className && `Lớp ${profile.className}`
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'Đại học Bình Dương'}
                    </span>
                  </div>
                  <div className="achv-share-preview-stats">
                    <span>GPA 4.0: <strong>{profile.gpa4 !== null ? profile.gpa4.toFixed(2) : '--'}</strong></span>
                    <span>GPA 10: <strong>{profile.gpa10 !== null ? profile.gpa10.toFixed(2) : '--'}</strong></span>
                    <span><strong>{profile.credits} TC</strong></span>
                  </div>
                </div>

                <label className="achv-share-field">
                  <span>Lời nhắn kèm theo (tuỳ chọn)</span>
                  <textarea
                    name="caption"
                    autoComplete="off"
                    rows={3}
                    maxLength={800}
                    placeholder="Ghi dấu một cột mốc đáng nhớ tại BDU…"
                    value={shareCaption}
                    onChange={(e) => setShareCaption(e.target.value)}
                  />
                </label>

                <label className="achv-share-anon-row">
                  <input
                    type="checkbox"
                    name="isAnonymous"
                    checked={shareAnonymous}
                    onChange={(e) => setShareAnonymous(e.target.checked)}
                  />
                  <div>
                    <strong>Đăng ẩn danh</strong>
                    <p>Tự động che Họ tên, MSSV, lớp và Chữ ký tay khỏi thẻ thành tích để bảo vệ danh tính.</p>
                  </div>
                </label>

                <div className="achv-sig-footer">
                  <button
                    type="button"
                    className="achv-btn-secondary"
                    onClick={() => setView('stage')}
                    disabled={shareMutation.isPending}
                  >
                    ← Quay lại
                  </button>
                  <button
                    type="button"
                    className="achv-btn-primary"
                    onClick={() => shareMutation.mutate()}
                    disabled={shareMutation.isPending}
                  >
                    {shareMutation.isPending ? 'Đang đăng bài…' : 'Đăng lên BDU Confession'}
                  </button>
                </div>
              </>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
