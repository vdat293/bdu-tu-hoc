import { useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { FEATURE_GROUPS } from '@bdu/shared/feature-groups';
import { useOptionalAppearance } from '../../app/appearance.jsx';
import { featureForRoute } from '../../app/serviceGroups.js';
import {
  AUDIT_EVENT,
  deactivateAuditPreview,
  getAuditPreviewScenario,
  isAuditPreviewActive,
  isAuditPreviewAllowed,
  setAuditPreviewScenario
} from './index.js';
import {
  getSimulatedMaintenanceGroup,
  resetMockState,
  setSimulatedMaintenanceGroup
} from './mockData.js';
import './AuditPreviewDock.css';

const QUICK_ROUTES = [
  { path: '/confession', label: 'Confession' },
  { path: '/gpa', label: 'Điểm & GPA' },
  { path: '/schedule', label: 'Thời khóa biểu' },
  { path: '/info', label: 'Hồ sơ SV' },
  { path: '/leaderboard', label: 'Xếp hạng' },
  { path: '/clans', label: 'CLB / Nhóm' },
  { path: '/learning', label: 'Tài liệu môn' },
  { path: '/vocab', label: 'Từ vựng' },
  { path: '/grammar', label: 'Ngữ pháp' },
  { path: '/wordfmt', label: 'Chuẩn Word' },
  { path: '/survey', label: 'Khảo sát' },
  { path: '/training-score', label: 'ĐRL' },
  { path: '/english', label: 'Moodle Anh' },
  { path: '/enrollment', label: 'ĐKHP' },
  { path: '/setting', label: 'Cài đặt' }
];

const TTCDS_ROUTES = [
  { path: '/mystudent', label: 'TTCĐS Nhóm' },
  { path: '/ttcds/lookup', label: 'TTCĐS Tra cứu' }
];

const SCENARIOS = [
  { id: 'default', label: 'Mặc định (4 danh hiệu)' },
  { id: 'minimal', label: 'Tối giản (1 danh hiệu)' },
  { id: 'ttcds', label: 'TTCĐS / Mentor' }
];

function getViewportInfo() {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800, label: 'Desktop' };
  }
  const width = window.innerWidth || 1280;
  const height = window.innerHeight || 800;
  let label = 'Desktop';
  if (width <= 680) label = 'Mobile';
  else if (width <= 992) label = 'Tablet';
  else if (width < 1280) label = 'Laptop';
  return { width, height, label };
}

function triggerMaintenanceRefresh() {
  if (typeof document !== 'undefined' && typeof window !== 'undefined' && window.Event) {
    document.dispatchEvent(new window.Event('visibilitychange'));
  }
}

export default function AuditPreviewDock() {
  const allowed = isAuditPreviewAllowed();
  const [active, setActive] = useState(() => (allowed ? isAuditPreviewActive() : false));
  const [expanded, setExpanded] = useState(false);
  const [scenario, setScenario] = useState(() => getAuditPreviewScenario());
  const [maintenanceGroup, setMaintenanceGroup] = useState(() => (allowed ? getSimulatedMaintenanceGroup() || '' : ''));
  const [viewport, setViewport] = useState(() => getViewportInfo());

  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const appearance = useOptionalAppearance();

  useEffect(() => {
    if (!allowed) return undefined;
    const syncState = () => {
      const nextActive = isAuditPreviewActive();
      setActive(nextActive);
      setScenario(getAuditPreviewScenario());
      setMaintenanceGroup(getSimulatedMaintenanceGroup() || '');
    };
    syncState();
    window.addEventListener(AUDIT_EVENT, syncState);
    return () => window.removeEventListener(AUDIT_EVENT, syncState);
  }, [allowed, location.search]);

  useEffect(() => {
    if (!allowed || !active || typeof window === 'undefined') return undefined;
    const handleResize = () => setViewport(getViewportInfo());
    handleResize();
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, [allowed, active]);

  if (!allowed || !active) return null;

  const uiStyle = appearance?.uiStyle || 'brutalism';
  const theme = appearance?.theme || 'light';
  const currentFeatureGroup = featureForRoute(location.pathname);
  const routes = scenario === 'ttcds' ? [...QUICK_ROUTES, ...TTCDS_ROUTES] : QUICK_ROUTES;

  const handleScenarioChange = (nextScenario) => {
    setAuditPreviewScenario(nextScenario);
    setScenario(nextScenario);
    queryClient.invalidateQueries();
  };

  const handleMaintenanceChange = (nextGroup) => {
    const clean = nextGroup || null;
    setSimulatedMaintenanceGroup(clean);
    setMaintenanceGroup(clean || '');
    triggerMaintenanceRefresh();
    queryClient.invalidateQueries();
  };

  const handleResetState = () => {
    resetMockState();
    setMaintenanceGroup('');
    triggerMaintenanceRefresh();
    queryClient.invalidateQueries();
  };

  const handleExitPreview = () => {
    setSimulatedMaintenanceGroup(null);
    deactivateAuditPreview();
    setActive(false);
    navigate('/login', { replace: true });
  };

  return (
    <aside
      className="audit-preview-dock"
      data-track-ignore="true"
      aria-label="Bảng điều khiển Audit Preview"
    >
      {!expanded ? (
        <button
          type="button"
          className="audit-preview-pill"
          onClick={() => setExpanded(true)}
          aria-expanded="false"
          title="Mở bảng điều khiển Audit Preview"
        >
          <span className="audit-preview-pill-dot" aria-hidden="true" />
          <span>{`AUDIT PREVIEW · ${viewport.width}×${viewport.height}`}</span>
        </button>
      ) : (
        <div className="audit-preview-panel" role="region" aria-label="Tùy chọn Audit Preview">
          <div className="audit-preview-header">
            <div className="audit-preview-title-wrap">
              <span className="audit-preview-badge">
                <span className="audit-preview-pill-dot" aria-hidden="true" />
                AUDIT PREVIEW
              </span>
              <span className="audit-preview-viewport">
                {`${viewport.width}×${viewport.height} · ${viewport.label}`}
              </span>
            </div>
            <button
              type="button"
              className="audit-preview-collapse-btn"
              onClick={() => setExpanded(false)}
              aria-expanded="true"
            >
              Thu gọn
            </button>
          </div>

          <div className="audit-preview-section">
            <span className="audit-preview-label">Giao diện & Chế độ màu</span>
            <div className="audit-preview-row">
              <button
                type="button"
                className={`audit-preview-chip${uiStyle === 'brutalism' ? ' is-active' : ''}`}
                onClick={() => appearance?.setUiStyle?.('brutalism')}
              >
                Neo-Brutalism
              </button>
              <button
                type="button"
                className={`audit-preview-chip${uiStyle === 'claymorphism' ? ' is-active' : ''}`}
                onClick={() => appearance?.setUiStyle?.('claymorphism')}
              >
                Claymorphism
              </button>
              <button
                type="button"
                className="audit-preview-chip"
                onClick={() => appearance?.setTheme?.(theme === 'dark' ? 'light' : 'dark')}
              >
                {theme === 'dark' ? 'Chế độ: Tối' : 'Chế độ: Sáng'}
              </button>
            </div>
          </div>

          <div className="audit-preview-section">
            <span className="audit-preview-label">Kịch bản tài khoản</span>
            <div className="audit-preview-row">
              {SCENARIOS.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className={`audit-preview-chip${scenario === item.id ? ' is-active' : ''}`}
                  onClick={() => handleScenarioChange(item.id)}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          <div className="audit-preview-section">
            <label htmlFor="audit-maintenance-select" className="audit-preview-label">
              Giả lập bảo trì nhóm chức năng
            </label>
            <div className="audit-preview-row">
              <select
                id="audit-maintenance-select"
                className="audit-preview-select"
                value={maintenanceGroup}
                onChange={(event) => handleMaintenanceChange(event.target.value)}
              >
                <option value="">Bình thường (Không khóa)</option>
                {FEATURE_GROUPS.filter((g) => g.lockable).map((group) => (
                  <option key={group.id} value={group.id}>
                    {`Khóa: ${group.label} (${group.id})`}
                  </option>
                ))}
              </select>
              {currentFeatureGroup && (
                <button
                  type="button"
                  className={`audit-preview-chip${maintenanceGroup === currentFeatureGroup ? ' is-active' : ''}`}
                  onClick={() => handleMaintenanceChange(
                    maintenanceGroup === currentFeatureGroup ? '' : currentFeatureGroup
                  )}
                >
                  {maintenanceGroup === currentFeatureGroup ? 'Mở khóa trang này' : 'Khóa trang này'}
                </button>
              )}
            </div>
          </div>

          <div className="audit-preview-section">
            <span className="audit-preview-label">Điều hướng nhanh</span>
            <div className="audit-preview-routes">
              {routes.map((route) => {
                const isCurrent = location.pathname === route.path || location.pathname.startsWith(`${route.path}/`);
                return (
                  <button
                    key={route.path}
                    type="button"
                    className={`audit-preview-route-btn${isCurrent ? ' is-active' : ''}`}
                    onClick={() => navigate(route.path)}
                    title={route.path}
                  >
                    {route.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="audit-preview-actions">
            <button
              type="button"
              className="audit-preview-action-btn is-reset"
              onClick={handleResetState}
            >
              Reset dữ liệu mẫu
            </button>
            <button
              type="button"
              className="audit-preview-action-btn is-exit"
              onClick={handleExitPreview}
            >
              Thoát Preview
            </button>
          </div>
        </div>
      )}
    </aside>
  );
}
