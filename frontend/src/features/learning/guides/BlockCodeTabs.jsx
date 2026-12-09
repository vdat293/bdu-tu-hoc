import { useId, useState } from 'react';
import BlockCode from './BlockCode.jsx';
import BlockNote from './BlockNote.jsx';

export default function BlockCodeTabs({ block, workdir, vars }) {
  const tabs = Array.isArray(block?.tabs) ? block.tabs : [];
  const [activeId, setActiveId] = useState(() => tabs[0]?.id || '');
  const baseId = useId();

  if (tabs.length === 0) return null;
  const activeTab = tabs.find((tab) => tab.id === activeId) || tabs[0];

  return (
    <div className="guide-code-tabs">
      {block?.title && <p className="guide-code-tabs-title">{block.title}</p>}
      <div className="guide-code-tab-list" role="tablist" aria-label={block?.title || 'Chọn môi trường chạy lệnh'}>
        {tabs.map((tab) => {
          const isSelected = tab.id === activeTab.id;
          return (
            <button
              key={tab.id}
              id={`${baseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              className="guide-code-tab"
              aria-selected={isSelected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              onClick={() => setActiveId(tab.id)}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
      <div
        id={`${baseId}-panel-${activeTab.id}`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${activeTab.id}`}
        className="guide-code-tab-panel"
      >
        {activeTab.note && (
          <BlockNote
            key={`${activeTab.id}-note`}
            block={{
              type: 'note',
              rich: true,
              tone: activeTab.noteTone || 'info',
              text: activeTab.note
            }}
          />
        )}
        {activeTab.code && (
          <BlockCode key={`${activeTab.id}-code`} block={activeTab.code} workdir={workdir} vars={vars} />
        )}
      </div>
    </div>
  );
}
