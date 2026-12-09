import { useState } from 'react';
import { Link } from 'react-router-dom';
import { INF1003_GUIDES, INF1003_MACOS_GUIDES } from './inf1003/manifest.js';
import GuideSidebar from './GuideSidebar.jsx';
import sidebarStyles from './GuideSidebar.module.css';
import './guide.css';

export function getLocalGuides(courseCode, platform = 'windows') {
  const code = String(courseCode || '').trim().toUpperCase().replace(/\s+/g, '');
  if (code === 'INF1003') return platform === 'macos' ? INF1003_MACOS_GUIDES : INF1003_GUIDES;
  return [];
}

export default function GuideLayout({ courseCode, sidebar, children }) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const handleSelect = (stepId) => {
    setDrawerOpen(false);
    sidebar?.onSelect?.(stepId);
  };
  return (
    <div className="guide-layout">
      <nav className="guide-breadcrumb" aria-label="Đường dẫn hướng dẫn">
        <Link className="guide-breadcrumb-link" to="/learning">Kho Tài Liệu</Link>
        <span aria-hidden="true"> / </span>
        <Link className="guide-breadcrumb-link" to={`/learning/${encodeURIComponent(courseCode || '')}`}>{courseCode}</Link>
        <span aria-hidden="true"> / </span>
        {sidebar ? (
          <Link className="guide-breadcrumb-link" to={`/learning/${encodeURIComponent(courseCode || '')}/guides`}>Hướng dẫn thực hành</Link>
        ) : (
          <span>Hướng dẫn thực hành</span>
        )}
      </nav>
      {sidebar && (
        <button
          type="button"
          className={sidebarStyles.toggle}
          onClick={() => setDrawerOpen((open) => !open)}
          aria-expanded={drawerOpen}
        >
          {drawerOpen ? 'Đóng mục lục' : 'Mục lục'}
        </button>
      )}
      <div className={sidebar ? 'guide-body guide-body--with-sidebar' : 'guide-body'}>
        {sidebar && (
          <div className={`${sidebarStyles.rail}${drawerOpen ? ` ${sidebarStyles.open}` : ''}`}>
            <GuideSidebar
              lesson={sidebar.lesson}
              steps={sidebar.steps}
              doneMap={sidebar.doneMap}
              activeStep={sidebar.activeStep}
              onSelect={handleSelect}
            />
          </div>
        )}
        <main className="guide-main">{children}</main>
      </div>
    </div>
  );
}
