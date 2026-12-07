import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import {
  normalizeSignatureForSave,
  prepareSignatureForPlayback,
  sampleSignatureProgress,
  simplifyStrokeRDP
} from '../../frontend/src/features/achievement-showcase/signatureMath.js';
import {
  evaluateTimeline,
  OVERVIEW_SETTLED_SEC,
  TIMELINE_ACTS
} from '../../frontend/src/features/achievement-showcase/timeline.js';
import {
  buildAchievementCardPayload,
  buildAchievementProfile,
  deriveSameOriginAvatarProxyUrl,
  profileFromAchievementAttachment,
  resolveAchievementTier,
  resolveStudentClassCode,
  resolveStudentHonorTitle
} from '../../frontend/src/features/achievement-showcase/achievementData.js';
import AchievementShareCard from '../../frontend/src/features/achievement-showcase/AchievementShareCard.jsx';
import AchievementShowcaseModal from '../../frontend/src/features/achievement-showcase/AchievementShowcaseModal.jsx';
import { createAchievementStage } from '../../frontend/src/features/achievement-showcase/AchievementScene3D.js';
import { getMySignature, saveMySignature } from '../../frontend/src/api/identity.js';
import { createCommunityPost } from '../../frontend/src/api/community.js';

const notifyMock = vi.fn();

vi.mock('../../frontend/src/app/providers.jsx', () => ({
  useAuth: () => ({ token: 'test-token', user: { mssv: '23050128', name: 'Nguyễn Minh Khôi' } }),
  useToasts: () => ({ notify: notifyMock })
}));

vi.mock('../../frontend/src/api/academics.js', () => ({
  getGrades: vi.fn(async () => ({
    data: {
      ds_diem_hocky: [
        {
          hoc_ky: '20261',
          ten_hoc_ky: 'HK1 2026 - 2027',
          dtb_tich_luy_he_10: '9.18',
          dtb_tich_luy_he_4: '3.84',
          so_tin_chi_dat_tich_luy: '112',
          ds_diem_mon_hoc: [
            { ma_mon: 'INF3014', ten_mon: 'AI', so_tin_chi: 3, diem_tk: 9.5, diem_tk_so: 4.0, diem_tk_chu: 'A' }
          ]
        }
      ]
    }
  })),
  getProfile: vi.fn(async () => ({
    data: {
      ho_ten: 'Nguyễn Minh Khôi',
      ma_sinh_vien: '23050128',
      ten_khoa: 'CNTT, Robot & TTNT',
      ten_nganh: 'Công nghệ Thông tin',
      ten_lop: '26TH01',
      nien_khoa: '2023 - 2027'
    }
  })),
  getMyAcademicRanking: vi.fn(async () => ({
    xep_hang_noi_bat: {
      tong_hop: { hang: 7, tong_sinh_vien: 640, pham_vi: 'Toàn trường' }
    }
  }))
}));

vi.mock('../../frontend/src/api/identity.js', () => ({
  getMyIdentityPresentation: vi.fn(async () => ({ selected_titles: [{ name: 'Học bổng Xuất sắc' }] })),
  getMySignature: vi.fn(),
  saveMySignature: vi.fn(),
  deleteMySignature: vi.fn(async () => ({ deleted: true }))
}));

vi.mock('../../frontend/src/api/community.js', () => ({
  createCommunityPost: vi.fn(async () => ({ id: 501 }))
}));

vi.mock('../../frontend/src/features/achievement-showcase/AchievementScene3D.js', () => ({
  createAchievementStage: vi.fn(async ({ onModeResolved, onStateChange }) => {
    onModeResolved?.('canvas2d');
    onStateChange?.(evaluateTimeline(0, { hasSignature: true }));
    return {
      mode: 'canvas2d',
      getCanvas: () => document.createElement('canvas'),
      getElapsed: () => 0,
      playFromStart: vi.fn(),
      seek: vi.fn(),
      setPaused: vi.fn(),
      setExportResolution: vi.fn(),
      restoreResponsiveSize: vi.fn(),
      updateDisplayOptions: vi.fn(),
      dispose: vi.fn()
    };
  })
}));

const MOCK_SIG = {
  version: 1,
  aspect: 2.4,
  penStyle: 'gold-foil',
  strokeWidth: 3.5,
  strokes: [
    [
      { x: 0.12, y: 0.72, t: 0 },
      { x: 0.38, y: 0.25, t: 90 },
      { x: 0.76, y: 0.68, t: 210 }
    ]
  ]
};

function renderWithProviders(ui) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } }
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  HTMLCanvasElement.prototype.getContext = vi.fn(() => ({
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    setLineDash: vi.fn(),
    createLinearGradient: () => ({ addColorStop: vi.fn() })
  }));
});

afterEach(() => {
  cleanup();
});

describe('signatureMath & 4-Act timeline', () => {
  it('rút gọn RDP, nội suy Catmull-Rom và trả về tọa độ đầu ngòi khi đang vẽ', () => {
    const colinear = [
      { x: 0, y: 0.5, t: 0 },
      { x: 0.25, y: 0.5, t: 20 },
      { x: 0.5, y: 0.5, t: 40 },
      { x: 1, y: 0.5, t: 80 }
    ];
    expect(simplifyStrokeRDP(colinear, 0.002)).toHaveLength(2);

    const saved = normalizeSignatureForSave(MOCK_SIG.strokes, { penStyle: 'royal-ink', strokeWidth: 4 });
    expect(saved.penStyle).toBe('royal-ink');
    expect(saved.strokes).toHaveLength(1);

    const prepared = prepareSignatureForPlayback(saved);
    const half = sampleSignatureProgress(prepared, 0.5);
    expect(half.activeStrokes).toHaveLength(1);
    expect(half.drawing).toBe(true);
    expect(half.tip).toBeTruthy();

    const full = sampleSignatureProgress(prepared, 1);
    expect(full.drawing).toBe(false);
    expect(full.activeStrokes[0].length).toBeGreaterThan(5);
  });

  it('diễn tiến đúng 4 chặng: Logo solo -> trượt mở Banner -> Chữ ký -> Shockwave -> Tổng quan', () => {
    // 0.65s: Logo đơn ở giữa, chưa tách mở banner
    const tLogoSolo = evaluateTimeline(0.65);
    expect(tLogoSolo.activeAct).toBe('intro');
    expect(tLogoSolo.logoEnter).toBeGreaterThan(0.5);
    expect(tLogoSolo.logoMorphToBanner).toBe(0);
    expect(tLogoSolo.bannerUnmask).toBe(0);

    // 1.4s: Banner nguyên khối đang lướt liền mạch 1:1 từ Logo sang hết chữ
    const tMorph = evaluateTimeline(1.4);
    expect(tMorph.logoMorphToBanner).toBeGreaterThan(0.5);
    expect(tMorph.bannerUnmask).toBe(tMorph.logoMorphToBanner);

    // 2.55s: Đang tan sáng mờ dần cuối Act 1
    const tDissolve = evaluateTimeline(2.55);
    expect(tDissolve.introDissolve).toBeGreaterThan(0.5);

    // 3.8s: Act 2 đang viết chữ ký
    const tSig = evaluateTimeline(3.8);
    expect(tSig.activeAct).toBe('signature');
    expect(tSig.signatureDraw).toBeGreaterThan(0.3);
    expect(tSig.signatureDraw).toBeLessThan(0.95);

    // 5.2s: Act 3 chữ ký đang lướt về chân thẻ, thẻ đang vén màn phía trên (chưa lộ chữ ký chân thẻ)
    const tTrans = evaluateTimeline(5.2);
    expect(tTrans.activeAct).toBe('transition');
    expect(tTrans.shockwave).toBeGreaterThan(0.3);
    expect(tTrans.flashPeak).toBe(0);
    expect(tTrans.signatureDock).toBeGreaterThan(0.5);
    expect(tTrans.signatureDock).toBeLessThan(1);
    expect(tTrans.cardUnveil).toBeGreaterThan(0.1);
    expect(tTrans.cardUnveil).toBeLessThan(0.7);
    expect(tTrans.sigStageOpacity).toBe(1);

    // 5.54s: Chữ ký đã hạ cánh khít 100%, thẻ đã cố định vị trí và màn vén đã chạm chân thẻ chuẩn bị bàn giao
    const tHandoff = evaluateTimeline(5.54);
    expect(tHandoff.signatureDock).toBe(1);
    expect(tHandoff.cardEnter).toBe(1);
    expect(tHandoff.cardUnveil).toBeGreaterThan(0.9);

    // Settled: Act 4 tổng quan hoàn tất, lớp chữ ký lướt đã ẩn sạch để không chồng đôi
    const tDone = evaluateTimeline(OVERVIEW_SETTLED_SEC);
    expect(tDone.activeAct).toBe('overview');
    expect(tDone.cardEnter).toBe(1);
    expect(tDone.cardUnveil).toBe(1);
    expect(tDone.sigStageOpacity).toBe(0);
    expect(tDone.statsCount).toBe(1);
    expect(TIMELINE_ACTS).toHaveLength(4);
  });
});

describe('achievementData & AchievementShareCard', () => {
  it('gom đủ thông tin họ tên, khóa, khoa, GPA, tín chỉ và phân hạng chuẩn', () => {
    expect(resolveAchievementTier({ gpa4: 3.7 })).toBe('excellent');
    expect(resolveAchievementTier({ gpa4: 3.3 })).toBe('good');
    expect(resolveAchievementTier({ gpa4: 2.7 })).toBe('fair');
    expect(resolveAchievementTier({ gpa4: 2.1 })).toBe('average');
    expect(resolveStudentHonorTitle({ tier: 'excellent', classification: 'Xuất sắc' })).toBe('SINH VIÊN XUẤT SẮC');
    expect(resolveStudentHonorTitle({ tier: 'good', classification: 'Giỏi' })).toBe('SINH VIÊN GIỎI');
    expect(resolveStudentHonorTitle({ tier: 'fair', classification: 'Khá' })).toBe('SINH VIÊN TỐT');
    expect(resolveStudentHonorTitle({ tier: 'average', classification: 'Trung bình' })).toBe('SINH VIÊN TỐT');

    const profile = buildAchievementProfile({
      user: { mssv: '24050126', name: 'Nguyễn Vũ Đạt' },
      profileResponse: {
        data: {
          ho_ten: 'Nguyễn Vũ Đạt',
          ten_khoa: 'Công nghệ thông tin',
          ten_lop: 'Đại học chính quy - Công nghệ thông tin',
          lop: '27TH03',
          nien_khoa: '2024-2028'
        },
        student_image: 'data:image/png;base64,AAA'
      },
      presentation: { avatar_url: '/media/r2/avatars/custom-override.webp' },
      gradesResponse: { data: { ds_diem_hocky: [{ dtb_tich_luy_he_4: '3.64', dtb_tich_luy_he_10: '8.52', so_tin_chi_dat_tich_luy: '101', ds_diem_mon_hoc: [] }] } }
    });
    expect(resolveStudentClassCode({ ten_lop: 'Đại học chính quy - CNTT', lop: '27TH03' })).toBe('27TH03');
    expect(resolveStudentClassCode({ ten_lop: 'Đại học chính quy - CNTT' }, { ma_lop: '27TH03' })).toBe('27TH03');
    expect(profile.className).toBe('27TH03');
    expect(profile.cohort).toBe('27');
    expect(profile.tier).toBe('excellent');
    expect(profile.gpa4).toBe(3.64);
    expect(profile.credits).toBe(101);
    expect(profile.avatarUrl).toBe('/media/r2/avatars/custom-override.webp');

    // Môi trường prod dùng R2_PUBLIC_BASE_URL (CDN cross-origin): chứng nhận vẫn phải ưu tiên
    // đường dẫn proxy same-origin (`/media/r2/avatars/...`) trước CDN và trước ảnh thẻ BDU.
    const prodProfile = buildAchievementProfile({
      user: { mssv: '24050126', name: 'Nguyễn Vũ Đạt' },
      profileResponse: {
        data: { ho_ten: 'Nguyễn Vũ Đạt', lop: '27TH03' },
        student_image: 'data:image/jpeg;base64,BDU_ID_PHOTO'
      },
      presentation: {
        avatar_source: 'override',
        avatar_url: 'https://cdn.bdutuhoc.com/avatars/24050126/abc123.webp',
        avatar_proxy_url: '/media/r2/avatars/24050126/abc123.webp'
      }
    });
    expect(prodProfile.avatarUrl).toBe('/media/r2/avatars/24050126/abc123.webp');
    expect(prodProfile.avatarCandidates[0]).toBe('/media/r2/avatars/24050126/abc123.webp');
    expect(prodProfile.avatarCandidates[1]).toBe('https://cdn.bdutuhoc.com/avatars/24050126/abc123.webp');
    expect(prodProfile.avatarCandidates[2]).toBe('data:image/jpeg;base64,BDU_ID_PHOTO');

    // Trường hợp cache cũ chưa có avatar_proxy_url: tự suy ra `/media/r2/avatars/...` từ URL CDN R2
    expect(deriveSameOriginAvatarProxyUrl('https://pub-12345.r2.dev/avatars/24050126/abc123.webp'))
      .toBe('/media/r2/avatars/24050126/abc123.webp');
    expect(deriveSameOriginAvatarProxyUrl('https://sv.bdu.edu.vn/avatars/24050126/abc123.jpg')).toBe('');

    const replayWithAuthor = profileFromAchievementAttachment(
      { type: 'achievement_card', student_name: 'Nguyễn Vũ Đạt', gpa_4: 3.7, tier: 'excellent' },
      { photo_url: 'https://cdn.bdutuhoc.com/avatars/24050126/abc123.webp', avatar_proxy_url: '/media/r2/avatars/24050126/abc123.webp' }
    );
    expect(replayWithAuthor.avatarUrl).toBe('/media/r2/avatars/24050126/abc123.webp');
    expect(replayWithAuthor.avatarCandidates).toEqual([
      '/media/r2/avatars/24050126/abc123.webp',
      'https://cdn.bdutuhoc.com/avatars/24050126/abc123.webp'
    ]);

    const anonPayload = buildAchievementCardPayload(profile, MOCK_SIG, { isAnonymous: true });
    expect(anonPayload.student_name).toBe('Sinh viên BDU ẩn danh');
    expect(anonPayload.mssv).toBe('');
    expect(anonPayload.signature).toBeNull();

    // Đảm bảo rankTopCaption đồng bộ 1:1 giữa bản cá nhân và bản chia sẻ lên Confession
    const rankedProfile = buildAchievementProfile({
      user: { mssv: '24050126', name: 'Nguyễn Vũ Đạt' },
      rankingData: {
        xep_hang_noi_bat: {
          tong_hop: { hang: 1, tong_sinh_vien: 640, pham_vi: 'toàn trường' }
        }
      },
      gradesResponse: { data: { ds_diem_hocky: [{ dtb_tich_luy_he_4: '3.95', dtb_tich_luy_he_10: '9.50', so_tin_chi_dat_tich_luy: '101', ds_diem_mon_hoc: [] }] } }
    });
    expect(rankedProfile.rankLabel).toBe('#1 toàn trường');
    expect(rankedProfile.rankTopCaption).toBe('Top 1% toàn trường');

    const sharedPayload = buildAchievementCardPayload(rankedProfile, MOCK_SIG);
    expect(sharedPayload.rank_label).toBe('#1 toàn trường');
    expect(sharedPayload.rank_top_caption).toBe('Top 1% toàn trường');

    const replayFromShared = profileFromAchievementAttachment(sharedPayload);
    expect(replayFromShared.rankLabel).toBe('#1 toàn trường');
    expect(replayFromShared.rankTopCaption).toBe('Top 1% toàn trường');

    const replayFromLegacyWithAuthor = profileFromAchievementAttachment(
      { type: 'achievement_card', student_name: 'Nguyễn Vũ Đạt', gpa_4: 3.95, rank_label: '#1 toàn trường' },
      { highlight_rank_label: '#1 toàn trường', highlight_rank_top_caption: 'Top 1% toàn trường' }
    );
    expect(replayFromLegacyWithAuthor.rankTopCaption).toBe('Top 1% toàn trường');

    const replayFromLegacyNoAuthor = profileFromAchievementAttachment({
      type: 'achievement_card',
      student_name: 'Nguyễn Vũ Đạt',
      gpa_4: 3.95,
      rank_label: '#1 toàn trường'
    });
    expect(replayFromLegacyNoAuthor.rankTopCaption).toBe('Bảng xếp hạng BDU');
  });

  it('hiển thị AchievementShareCard trên Confession và cho phép bấm phát lại 3D 9:16', () => {
    const onReplay = vi.fn();
    render(
      <AchievementShareCard
        card={{
          type: 'achievement_card',
          student_name: 'Nguyễn Minh Khôi',
          cohort: 'K26',
          faculty: 'CNTT, Robot & TTNT',
          gpa_4: 3.84,
          gpa_10: 9.18,
          credits: 112,
          classification: 'Xuất sắc',
          tier: 'excellent',
          signature: MOCK_SIG
        }}
        onReplay={onReplay}
      />
    );
    expect(screen.getByText('GIẤY CHỨNG NHẬN')).toBeInTheDocument();
    expect(screen.getByText('SINH VIÊN XUẤT SẮC')).toBeInTheDocument();
    expect(screen.getByText(/BDU ACADEMIC VERIFIED/i)).toBeInTheDocument();
    expect(screen.getByTestId('achievement-cert-bg-signature')).toBeInTheDocument();
    expect(screen.getByText('Nguyễn Minh Khôi')).toBeInTheDocument();
    expect(screen.getByText('26')).toBeInTheDocument();
    expect(screen.queryByText('K26')).not.toBeInTheDocument();
    expect(screen.getByText('3.84')).toBeInTheDocument();
    expect(screen.getByText('112 TC')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /Xem chứng nhận/i }));
    expect(onReplay).toHaveBeenCalledTimes(1);
  });
});

describe('AchievementShowcaseModal flow', () => {
  it('mở Signature Studio khi sinh viên chưa có chữ ký mẫu', async () => {
    getMySignature.mockResolvedValue({ exists: false, signature: null, persisted: true });
    renderWithProviders(<AchievementShowcaseModal open onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByText(/Ký tên của bạn để tạo hiệu ứng xác thực 3D/i)).toBeInTheDocument();
    });
  });

  it('vào thẳng sân khấu 9:16 khi đã có chữ ký mẫu và hỗ trợ đăng Confession ẩn danh', async () => {
    getMySignature.mockResolvedValue({ exists: true, signature: MOCK_SIG, persisted: true });
    saveMySignature.mockResolvedValue({ exists: true, signature: MOCK_SIG, persisted: true });

    renderWithProviders(<AchievementShowcaseModal open onClose={vi.fn()} />);

    await waitFor(() => {
      expect(screen.getByTestId('achievement-sr-summary')).toBeInTheDocument();
    });
    expect(screen.getByTestId('achievement-sr-summary').textContent).toContain('Nguyễn Minh Khôi');
    expect(screen.getByTestId('achievement-sr-summary').textContent).toContain('3.84');

    // Bấm 1 nút tròn Share duy nhất ngoài khung 9:16 -> chọn Chia sẻ lên BDU Confession -> bật ẩn danh
    fireEvent.click(screen.getByRole('button', { name: /Chia sẻ thành tích 9:16/i }));
    fireEvent.click(screen.getByRole('menuitem', { name: /Chia sẻ lên BDU Confession/i }));
    fireEvent.click(screen.getByLabelText(/Đăng ẩn danh/i));
    fireEvent.click(screen.getByRole('button', { name: /Đăng lên BDU Confession/i }));

    await waitFor(() => {
      expect(createCommunityPost).toHaveBeenCalledWith('test-token', expect.objectContaining({
        category: 'confession',
        isAnonymous: true,
        attachments: [
          expect.objectContaining({
            type: 'achievement_card',
            is_anonymous: true,
            student_name: 'Sinh viên BDU ẩn danh',
            signature: null
          })
        ]
      }));
    });
  });

  it('ẩn nút Chia sẻ khi xem chứng nhận của người khác trên Confession và hiển thị nút Phát lại + Tạo của bạn', async () => {
    const externalProfile = profileFromAchievementAttachment({
      type: 'achievement_card',
      student_name: 'Trần Gia Huy',
      cohort: '26',
      faculty: 'CNTT',
      gpa_4: 3.91,
      gpa_10: 9.3,
      credits: 108,
      classification: 'Xuất sắc',
      rank_label: '#2 toàn trường',
      rank_top_caption: 'Top 1% toàn trường',
      tier: 'excellent'
    });
    const onCreateOwn = vi.fn();

    renderWithProviders(
      <AchievementShowcaseModal
        open
        onClose={vi.fn()}
        externalProfile={externalProfile}
        externalSignature={MOCK_SIG}
        onCreateOwn={onCreateOwn}
      />
    );

    await waitFor(() => {
      expect(createAchievementStage).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole('button', { name: /Chia sẻ thành tích 9:16/i })).not.toBeInTheDocument();
    expect(screen.queryByText('Chia sẻ')).not.toBeInTheDocument();

    const stageInstance = await createAchievementStage.mock.results[0].value;
    fireEvent.click(screen.getByRole('button', { name: /Phát lại chứng nhận từ đầu/i }));
    expect(stageInstance.playFromStart).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: /Tạo chứng nhận của bạn/i }));
    expect(onCreateOwn).toHaveBeenCalledTimes(1);
  });

  it('tự chuyển sang luồng tạo chứng nhận cá nhân khi bấm Tạo của bạn mà không truyền onCreateOwn', async () => {
    getMySignature.mockResolvedValue({ exists: false, signature: null, persisted: true });
    const externalProfile = profileFromAchievementAttachment({
      type: 'achievement_card',
      student_name: 'Trần Gia Huy',
      gpa_4: 3.91,
      credits: 108,
      classification: 'Xuất sắc',
      tier: 'excellent'
    });

    renderWithProviders(
      <AchievementShowcaseModal
        open
        onClose={vi.fn()}
        externalProfile={externalProfile}
        externalSignature={MOCK_SIG}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Tạo chứng nhận của bạn/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Tạo chứng nhận của bạn/i }));

    await waitFor(() => {
      expect(screen.getByText(/Ký tên của bạn để tạo hiệu ứng xác thực 3D/i)).toBeInTheDocument();
    });
  });

  it('vào thẳng sân khấu cá nhân có nút Chia sẻ khi bấm Tạo của bạn và đã có chữ ký mẫu', async () => {
    getMySignature.mockResolvedValue({ exists: true, signature: MOCK_SIG, persisted: true });
    const externalProfile = profileFromAchievementAttachment({
      type: 'achievement_card',
      student_name: 'Trần Gia Huy',
      gpa_4: 3.91,
      credits: 108,
      classification: 'Xuất sắc',
      tier: 'excellent'
    });

    renderWithProviders(
      <AchievementShowcaseModal
        open
        onClose={vi.fn()}
        externalProfile={externalProfile}
        externalSignature={MOCK_SIG}
      />
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Tạo chứng nhận của bạn/i })).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Tạo chứng nhận của bạn/i }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Chia sẻ thành tích 9:16/i })).toBeInTheDocument();
    });
    expect(screen.getByTestId('achievement-sr-summary').textContent).toContain('Nguyễn Minh Khôi');
  });
});
