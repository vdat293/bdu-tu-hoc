import { resolveBlockText } from './BlockNote.jsx';

export default function BlockQuickVars({ block, vars, values, onChange, onPatch, onClear }) {
  const fields = Array.isArray(block?.fields) ? block.fields : [];
  const presets = Array.isArray(block?.presets) ? block.presets : [];
  if (fields.length === 0 && presets.length === 0) return null;
  const resolve = (value) => resolveBlockText(value, { vars });

  const selectedPresetId = String(values?.SRC_PRESET ?? '').trim();
  const activePreset = presets.find((item) => item.id === selectedPresetId) || null;
  const currentFe = String(values?.FE_PORT ?? '').trim();
  const currentBe = String(values?.BE_PORT ?? '').trim();
  const isDefaultActive = !activePreset && !currentFe && !currentBe;
  const isPortOverridden = Boolean(
    activePreset &&
    activePreset.id !== 'default' &&
    (currentFe !== String(activePreset.fePort) || currentBe !== String(activePreset.bePort))
  );

  const hasAnyValue =
    Boolean(selectedPresetId) ||
    fields.some((field) => String(values?.[field.key] ?? '').trim() !== '');

  const applyPreset = (preset) => {
    const patch = preset.id === 'default'
      ? { SRC_PRESET: '', FE_PORT: '', BE_PORT: '' }
      : { SRC_PRESET: preset.id, FE_PORT: String(preset.fePort), BE_PORT: String(preset.bePort) };
    if (onPatch) {
      onPatch(patch);
      return;
    }
    for (const [k, v] of Object.entries(patch)) {
      onChange?.(k, v);
    }
  };

  const handleClear = () => {
    const keys = fields.map((field) => field.key);
    if (presets.length > 0 && !keys.includes('SRC_PRESET')) keys.push('SRC_PRESET');
    onClear?.(keys);
  };

  return (
    <section className="guide-quick-vars" aria-label={block?.title || 'Điền nhanh thông số'}>
      <div className="guide-quick-vars-head">
        <div>
          <p className="guide-quick-vars-title">
            {block?.title || 'Điền nhanh thông số của bạn (tùy chọn)'}
          </p>
          <p className="guide-quick-vars-hint">
            {resolve(block?.hint || 'Nhập giá trị bạn vừa ghi từ AWS Console để các khối lệnh, .env, JSON và URL bên dưới tự điền sẵn trước khi sao chép.')}
          </p>
        </div>
        {hasAnyValue && onClear && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={handleClear}
          >
            Xóa các giá trị đã điền
          </button>
        )}
      </div>

      {presets.length > 0 && (
        <div className="guide-quick-vars-presets">
          <div className="guide-preset-head">
            <span className="guide-preset-label">
              {block?.presetsLabel || 'Chọn nhanh mã nguồn (tự điền cổng FE / BE, vẫn đổi tay được bên dưới)'}
            </span>
            {isPortOverridden && (
              <button
                type="button"
                className="guide-preset-restore"
                onClick={() => applyPreset(activePreset)}
              >
                Khôi phục cổng {activePreset.label} ({activePreset.fePort}/{activePreset.bePort})
              </button>
            )}
          </div>
          <div className="guide-preset-grid" role="group" aria-label="Chọn nhanh mã nguồn">
            {presets.map((preset) => {
              const pressed = preset.id === 'default'
                ? isDefaultActive
                : activePreset?.id === preset.id;
              return (
                <button
                  key={preset.id}
                  type="button"
                  className={`guide-preset-btn${pressed ? ' is-active' : ''}${pressed && isPortOverridden ? ' is-modified' : ''}`}
                  aria-pressed={pressed}
                  onClick={() => applyPreset(preset)}
                >
                  <span className="guide-preset-name">{preset.label}</span>
                  <span className="guide-preset-ports">{preset.fePort}/{preset.bePort}</span>
                </button>
              );
            })}
          </div>
          {activePreset && activePreset.id !== 'default' && (
            <div className="guide-preset-meta">
              <div className="guide-preset-meta-info">
                <strong>{activePreset.label}</strong>
                {activePreset.theme && <span> · {activePreset.theme}</span>}
                <span> · Cổng gốc FE {activePreset.fePort} / BE {activePreset.bePort}</span>
                {isPortOverridden && (
                  <span className="guide-preset-badge">
                    Đang dùng cổng tùy chỉnh ({currentFe || '80'}/{currentBe || '8000'})
                  </span>
                )}
                {!activePreset.hasKeepAlive && (
                  <span className="guide-preset-note">
                    {' '}· Lưu ý: Dockerfile gốc của {activePreset.label} chưa có <code>--timeout-keep-alive 65</code> (lệnh đồng bộ cổng sẽ tự bổ sung).
                  </span>
                )}
              </div>
              {activePreset.driveUrl && (
                <a
                  className="guide-preset-drive"
                  href={activePreset.driveUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Mở Drive {activePreset.label} ↗
                </a>
              )}
            </div>
          )}
        </div>
      )}

      {fields.length > 0 && (
        <div className="guide-quick-vars-grid">
          {fields.map((field) => {
            const inputId = `guide-qvar-${field.key}`;
            return (
              <div key={field.key} className="guide-quick-vars-field">
                <label className="guide-quick-vars-label" htmlFor={inputId}>
                  {field.label}
                </label>
                <input
                  id={inputId}
                  type="text"
                  className="guide-quick-vars-input"
                  value={values?.[field.key] ?? ''}
                  placeholder={resolve(field.placeholder || '')}
                  spellCheck={false}
                  autoComplete="off"
                  onChange={(event) => onChange?.(field.key, event.target.value)}
                />
                {field.hint && <p className="guide-quick-vars-field-hint">{resolve(field.hint)}</p>}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
