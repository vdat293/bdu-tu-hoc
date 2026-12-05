import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import {
  AUDIT_EVENT,
  AUDIT_PREVIEW_TOKEN,
  AUDIT_SCENARIO_KEY,
  AUDIT_STORAGE_KEY,
  activateAuditPreview,
  deactivateAuditPreview,
  getAuditPreviewScenario,
  getAuditPreviewSession,
  isAuditPreviewActive,
  isAuditPreviewAllowed,
  setAuditPreviewScenario
} from '../../frontend/src/dev/audit-preview/index.js';
import {
  resetMockState,
  setSimulatedMaintenanceGroup
} from '../../frontend/src/dev/audit-preview/mockData.js';
import AuditPreviewDock from '../../frontend/src/dev/audit-preview/AuditPreviewDock.jsx';
import { MaintenanceError, request } from '../../frontend/src/api/http.js';
import { AppearanceProvider } from '../../frontend/src/app/appearance.jsx';
import { AppProviders, useAuth } from '../../frontend/src/app/providers.jsx';
import LoginPage from '../../frontend/src/features/auth/LoginPage.jsx';
import { CommunityRealtime } from '../../frontend/src/services/community-realtime.js';
import { trackAction } from '../../frontend/src/services/telemetry.js';

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location-probe">{location.pathname}</div>;
}

function AuthProbe() {
  const auth = useAuth();
  return <div data-testid="auth-probe">{`${auth.status}:${auth.user?.mssv || 'none'}:${(auth.user?.roles || []).join(',')}`}</div>;
}

function makeQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false } }
  });
}

describe('audit preview mode', () => {
  beforeEach(() => {
    delete globalThis.__BDU_ALLOW_AUDIT_PREVIEW_IN_TEST__;
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.history.replaceState({}, '', '/');
    resetMockState();
  });

  afterEach(() => {
    cleanup();
    delete globalThis.__BDU_ALLOW_AUDIT_PREVIEW_IN_TEST__;
    window.sessionStorage.clear();
    window.localStorage.clear();
    window.history.replaceState({}, '', '/');
    resetMockState();
    delete document.documentElement.dataset.theme;
    delete document.documentElement.dataset.uiStyle;
  });

  it('stays disabled by default in test mode and renders nothing in AuditPreviewDock', () => {
    expect(isAuditPreviewAllowed()).toBe(false);
    expect(isAuditPreviewActive()).toBe(false);
    expect(activateAuditPreview()).toBe(false);
    expect(window.sessionStorage.getItem(AUDIT_STORAGE_KEY)).toBeNull();

    const qc = makeQueryClient();
    const { container } = render(
      <MemoryRouter initialEntries={['/confession']}>
        <QueryClientProvider client={qc}>
          <AppearanceProvider>
            <AuditPreviewDock />
          </AppearanceProvider>
        </QueryClientProvider>
      </MemoryRouter>
    );
    expect(container.firstChild).toBeNull();
  });

  it('activates cleanly via helper and query params, emitting AUDIT_EVENT and returning student session', () => {
    globalThis.__BDU_ALLOW_AUDIT_PREVIEW_IN_TEST__ = true;
    const events = [];
    const listener = (event) => events.push(event.detail);
    window.addEventListener(AUDIT_EVENT, listener);

    expect(isAuditPreviewAllowed()).toBe(true);
    expect(activateAuditPreview({ scenario: 'ttcds' })).toBe(true);
    expect(isAuditPreviewActive()).toBe(true);
    expect(getAuditPreviewScenario()).toBe('ttcds');
    expect(window.sessionStorage.getItem(AUDIT_STORAGE_KEY)).toBe('on');
    expect(window.sessionStorage.getItem(AUDIT_SCENARIO_KEY)).toBe('ttcds');

    const session = getAuditPreviewSession();
    expect(session.token).toBe(AUDIT_PREVIEW_TOKEN);
    expect(session.user.name).toBe('Nguyễn Vũ Đạt');
    expect(session.user.mssv).toBe('24050126');
    expect(session.user.email).toBe('24050126@student.bdu.edu.vn');
    expect(session.user.idsv).toBe('SV24050126');
    expect(session.user.roles).toContain('ttcds');
    expect(session.expiresAt).toBeGreaterThan(Date.now());

    deactivateAuditPreview();
    expect(isAuditPreviewActive()).toBe(false);

    window.history.replaceState({}, '', '/confession?preview=mock&scenario=minimal');
    expect(isAuditPreviewActive()).toBe(true);
    expect(getAuditPreviewScenario()).toBe('minimal');
    expect(window.location.search).toBe('');

    window.history.replaceState({}, '', '/confession?preview=off');
    expect(isAuditPreviewActive()).toBe(false);
    expect(events.length).toBeGreaterThanOrEqual(2);

    window.removeEventListener(AUDIT_EVENT, listener);
  });

  it('intercepts HTTP requests offline with valid fixture shapes for all core endpoints', async () => {
    globalThis.__BDU_ALLOW_AUDIT_PREVIEW_IN_TEST__ = true;
    activateAuditPreview({ scenario: 'default' });
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    const grades = await request('/api/grades', { token: AUDIT_PREVIEW_TOKEN });
    expect(grades.data.ds_diem_hocky.length).toBeGreaterThanOrEqual(3);
    expect(grades.data.ds_diem_hocky[0].ds_diem_mon_hoc[0].ma_mon).toBe('INF1003');

    const profile = await request('/api/profile', { token: AUDIT_PREVIEW_TOKEN });
    expect(profile.ma_sinh_vien).toBe('24050126');
    expect(profile.ten_nganh).toBeTruthy();
    expect(profile.ten_co_van_hoc_tap).toBeTruthy();
    expect(profile.student_image).toMatch(/^data:image\/svg\+xml/);

    const schedule = await request('/api/schedule?hoc_ky=20251', { token: AUDIT_PREVIEW_TOKEN });
    expect(schedule.data.selectedHocKy).toBe('20251');
    expect(schedule.data.semesters.length).toBeGreaterThanOrEqual(2);
    expect(schedule.data.items.length).toBeGreaterThanOrEqual(2);
    expect(schedule.data.upcomingOccurrence?.occurrenceKey).toBeTruthy();

    const rankMe = await request('/api/rankings/me', { token: AUDIT_PREVIEW_TOKEN });
    expect(rankMe.data.institute_rank).toBe(1);
    expect(rankMe.data.xep_hang_noi_bat.gpa_tich_luy.hang).toBe(1);
    expect(rankMe.data.xep_hang_noi_bat.tin_chi_tich_luy.tong_sinh_vien).toBeGreaterThan(0);
    expect(rankMe.data.xep_hang_noi_bat.tong_hop.pham_vi).toBeTruthy();

    const leaderboard = await request('/api/rankings/leaderboard?scope=school&metric=gpa', { token: AUDIT_PREVIEW_TOKEN });
    expect(leaderboard.data.students.length).toBeGreaterThanOrEqual(5);
    expect(leaderboard.data.myRank.mssv).toBe('24050126');

    const feedAll = await request('/api/community/posts?scope=forum&source=all', { token: AUDIT_PREVIEW_TOKEN });
    expect(feedAll.data.posts).toHaveLength(8);
    expect(feedAll.data.posts.some((p) => p.source === 'facebook')).toBe(true);
    expect(feedAll.data.posts.some((p) => p.is_anonymous)).toBe(true);

    const feedWeb = await request('/api/community/posts?scope=forum&source=web', { token: AUDIT_PREVIEW_TOKEN });
    expect(feedWeb.data.posts).toHaveLength(5);
    expect(feedWeb.data.posts.every((p) => p.source !== 'facebook')).toBe(true);

    const clansRes = await request('/api/community/clans', { token: AUDIT_PREVIEW_TOKEN });
    expect(Array.isArray(clansRes.data)).toBe(true);
    expect(clansRes.data.length).toBeGreaterThanOrEqual(3);
    expect(clansRes.can_create_clan).toBe(false);

    const presDefault = await request('/api/students/me/presentation', { token: AUDIT_PREVIEW_TOKEN });
    expect(presDefault.data.selected_titles).toHaveLength(4);
    expect(presDefault.data.selected_titles.map((t) => t.label)).toEqual([
      '#Học bá',
      '#Phá vỡ giới hạn',
      '#Học thần',
      '#1 Viện · GPA'
    ]);

    setAuditPreviewScenario('minimal');
    const presMinimal = await request('/api/students/me/presentation', { token: AUDIT_PREVIEW_TOKEN });
    expect(presMinimal.data.selected_titles.map((t) => t.label)).toEqual(['Sinh viên BDU']);
    const capsDefault = await request('/api/ttcds/capabilities', { token: AUDIT_PREVIEW_TOKEN });
    expect(capsDefault.can_access).toBe(false);

    setAuditPreviewScenario('ttcds');
    const presTtcds = await request('/api/students/me/presentation', { token: AUDIT_PREVIEW_TOKEN });
    expect(presTtcds.data.selected_titles.some((t) => t.label === '#TTCDS')).toBe(true);
    const capsTtcds = await request('/api/ttcds/capabilities', { token: AUDIT_PREVIEW_TOKEN });
    expect(capsTtcds.can_access).toBe(true);

    const frames = await request('/api/identity/frames', { token: AUDIT_PREVIEW_TOKEN });
    expect(frames.data.frames.some((f) => f.asset_url.startsWith('/assets/frames/'))).toBe(true);

    const learning = await request('/api/learning/resources', { token: AUDIT_PREVIEW_TOKEN });
    expect(learning.data.courses.some((c) => c.code === 'INF1003')).toBe(true);

    const vocabThemes = await request('/api/vocab/themes', { token: AUDIT_PREVIEW_TOKEN });
    expect(vocabThemes.data.length).toBeGreaterThanOrEqual(4);

    const grammarGroups = await request('/api/grammar/groups', { token: AUDIT_PREVIEW_TOKEN });
    expect(grammarGroups.data.length).toBeGreaterThanOrEqual(2);

    const notifications = await request('/api/notifications', { token: AUDIT_PREVIEW_TOKEN });
    expect(notifications.data.items.length).toBeGreaterThanOrEqual(2);

    const reminders = await request('/api/reminders/prefs', { token: AUDIT_PREVIEW_TOKEN });
    expect(reminders.data.consented).toBe(true);

    const status = await request('/api/status', { token: AUDIT_PREVIEW_TOKEN });
    expect(status.data.groups.community.locked).toBe(false);

    const version = await request('/api/version', { token: AUDIT_PREVIEW_TOKEN });
    expect(version.buildId).toBe('audit-preview-local');

    const surveys = await request('/api/survey/forms', { token: AUDIT_PREVIEW_TOKEN });
    expect(surveys.data.items.length).toBeGreaterThanOrEqual(2);

    const criteria = await request('/api/training-score/criteria?hocKy=20252', { token: AUDIT_PREVIEW_TOKEN });
    expect(criteria.data.summary.groups).toHaveLength(6);

    const priority = await request('/api/enrollment/priority', { token: AUDIT_PREVIEW_TOKEN });
    expect(priority.data.items.length).toBeGreaterThanOrEqual(1);

    const enrollCatalog = await request('/api/enrollment/catalog?loai_loc=2', { token: AUDIT_PREVIEW_TOKEN });
    expect(enrollCatalog.data.trongThoiGianDangKy).toBe(true);
    expect(enrollCatalog.data.dsNhomTo.length).toBeGreaterThanOrEqual(2);
    expect(enrollCatalog.data.dsNhomTo[0].maMon).toBeTruthy();

    const enrollFilters = await request('/api/enrollment/filters', { token: AUDIT_PREVIEW_TOKEN });
    expect(typeof enrollFilters.data.filters[0].value).toBe('number');

    const enrollSchedule = await request('/api/enrollment/schedule', { token: AUDIT_PREVIEW_TOKEN });
    expect(enrollSchedule.data.hours.open).toBeTruthy();
    expect(enrollSchedule.data.primary.opensAt).toBeTruthy();

    const enrollRegistered = await request('/api/enrollment/registered', { token: AUDIT_PREVIEW_TOKEN });
    expect(enrollRegistered.data.dsKqdkmh.length).toBeGreaterThanOrEqual(1);
    expect(enrollRegistered.data.soTinChiMin).toBeGreaterThan(0);

    const cover = await request('/api/wordfmt/scan-cover', { method: 'POST', token: AUDIT_PREVIEW_TOKEN });
    expect(cover.cover.mssv).toBe('24050126');

    const ttcdsStudent = await request('/api/ttcds/students/24050126', { token: AUDIT_PREVIEW_TOKEN });
    expect(ttcdsStudent.data.mssv).toBe('24050126');

    const fallback = await request('/api/some-unmapped-endpoint', { token: AUDIT_PREVIEW_TOKEN });
    expect(fallback).toEqual({ result: true, data: null });

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('supports interactive mutations, maintenance simulation, and resetMockState', async () => {
    globalThis.__BDU_ALLOW_AUDIT_PREVIEW_IN_TEST__ = true;
    activateAuditPreview({ scenario: 'default' });

    const created = await request('/api/community/posts', {
      method: 'POST',
      token: AUDIT_PREVIEW_TOKEN,
      body: { title: 'Bài viết thử nghiệm', content: 'Nội dung test', scope: 'school' }
    });
    expect(created.data.title).toBe('Bài viết thử nghiệm');

    const toggled = await request(`/api/community/posts/${created.data.id}/like`, {
      method: 'POST',
      token: AUDIT_PREVIEW_TOKEN
    });
    expect(toggled.data.is_liked).toBe(true);
    expect(toggled.data.like_count).toBe(1);

    const addedComment = await request(`/api/community/posts/${created.data.id}/comments`, {
      method: 'POST',
      token: AUDIT_PREVIEW_TOKEN,
      body: { content: 'Bình luận test' }
    });
    expect(addedComment.data.content).toBe('Bình luận test');

    const pollVote = await request('/api/community/polls/901/vote', {
      method: 'POST',
      token: AUDIT_PREVIEW_TOKEN,
      body: { optionId: 9012 }
    });
    expect(pollVote.data.options.find((o) => o.id === 9012)?.is_voted).toBe(true);

    setSimulatedMaintenanceGroup('community');
    const statusLocked = await request('/api/status', { token: AUDIT_PREVIEW_TOKEN });
    expect(statusLocked.data.groups.community.locked).toBe(true);
    await expect(request('/api/community/posts', { token: AUDIT_PREVIEW_TOKEN })).rejects.toBeInstanceOf(MaintenanceError);

    setSimulatedMaintenanceGroup(null);
    const statusUnlocked = await request('/api/status', { token: AUDIT_PREVIEW_TOKEN });
    expect(statusUnlocked.data.groups.community.locked).toBe(false);

    resetMockState();
    const feedAfterReset = await request('/api/community/posts', { token: AUDIT_PREVIEW_TOKEN });
    expect(feedAfterReset.data.posts).toHaveLength(8);
  });

  it('short-circuits CommunityRealtime WebSocket and disables telemetry when active', () => {
    globalThis.__BDU_ALLOW_AUDIT_PREVIEW_IN_TEST__ = true;
    activateAuditPreview();

    const wsSpy = vi.fn();
    vi.stubGlobal('WebSocket', wsSpy);
    const statuses = [];
    const realtime = new CommunityRealtime({
      token: AUDIT_PREVIEW_TOKEN,
      onStatusChange: (next) => statuses.push(next)
    });
    realtime.connect();
    expect(statuses).toContain('ready');
    expect(wsSpy).not.toHaveBeenCalled();

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    trackAction('test_audit_ignore');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('renders collapsible AuditPreviewDock with live appearance, scenario, maintenance and exit controls', async () => {
    globalThis.__BDU_ALLOW_AUDIT_PREVIEW_IN_TEST__ = true;
    activateAuditPreview({ scenario: 'default' });
    const qc = makeQueryClient();

    render(
      <MemoryRouter initialEntries={['/confession']}>
        <QueryClientProvider client={qc}>
          <AppearanceProvider>
            <LocationProbe />
            <AuditPreviewDock />
          </AppearanceProvider>
        </QueryClientProvider>
      </MemoryRouter>
    );

    const pill = screen.getByRole('button', { name: /AUDIT PREVIEW/i });
    expect(pill).toBeTruthy();
    fireEvent.click(pill);

    fireEvent.click(screen.getByRole('button', { name: 'Claymorphism' }));
    expect(document.documentElement.dataset.uiStyle).toBe('claymorphism');

    fireEvent.click(screen.getByRole('button', { name: /Chế độ: Sáng/i }));
    expect(document.documentElement.dataset.theme).toBe('dark');

    fireEvent.click(screen.getByRole('button', { name: 'TTCĐS / Mentor' }));
    expect(getAuditPreviewScenario()).toBe('ttcds');
    expect(screen.getByRole('button', { name: 'TTCĐS Nhóm' })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Điểm & GPA' }));
    await waitFor(() => {
      expect(screen.getByTestId('location-probe').textContent).toBe('/gpa');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Thoát Preview' }));
    expect(isAuditPreviewActive()).toBe(false);
    await waitFor(() => {
      expect(screen.getByTestId('location-probe').textContent).toBe('/login');
    });
  });

  it('shows dev-only audit preview launch button on LoginPage only when allowed and activates AuthProvider', async () => {
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppProviders>
          <AuthProbe />
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/confession" element={<LocationProbe />} />
          </Routes>
        </AppProviders>
      </MemoryRouter>
    );
    expect(screen.queryByRole('button', { name: /Mở giao diện giả lập/i })).toBeNull();
    cleanup();

    globalThis.__BDU_ALLOW_AUDIT_PREVIEW_IN_TEST__ = true;
    render(
      <MemoryRouter initialEntries={['/login']}>
        <AppProviders>
          <AuthProbe />
          <Routes>
            <Route path="/login" element={<LoginPage />} />
            <Route path="/confession" element={<LocationProbe />} />
          </Routes>
        </AppProviders>
      </MemoryRouter>
    );

    const launchBtn = screen.getByRole('button', { name: /Mở giao diện giả lập/i });
    fireEvent.click(launchBtn);

    await waitFor(() => {
      expect(screen.getByTestId('location-probe').textContent).toBe('/confession');
      expect(screen.getByTestId('auth-probe').textContent).toContain('authenticated:24050126:');
    });
  });
});
