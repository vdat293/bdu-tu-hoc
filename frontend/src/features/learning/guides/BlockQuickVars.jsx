export default function BlockQuickVars({ block, values, onChange, onClear }) {
  const fields = Array.isArray(block?.fields) ? block.fields : [];
  if (fields.length === 0) return null;

  const hasAnyValue = fields.some((field) => String(values?.[field.key] ?? '').trim() !== '');

  return (
    <section className="guide-quick-vars" aria-label={block?.title || 'Điền nhanh thông số'}>
      <div className="guide-quick-vars-head">
        <div>
          <p className="guide-quick-vars-title">
            {block?.title || 'Điền nhanh thông số của bạn (tùy chọn)'}
          </p>
          <p className="guide-quick-vars-hint">
            {block?.hint || 'Nhập giá trị bạn vừa ghi từ AWS Console để các khối lệnh, .env, JSON và URL bên dưới tự điền sẵn trước khi sao chép.'}
          </p>
        </div>
        {hasAnyValue && onClear && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onClear(fields.map((field) => field.key))}
          >
            Xóa các giá trị đã điền
          </button>
        )}
      </div>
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
                placeholder={field.placeholder || ''}
                spellCheck={false}
                autoComplete="off"
                onChange={(event) => onChange?.(field.key, event.target.value)}
              />
              {field.hint && <p className="guide-quick-vars-field-hint">{field.hint}</p>}
            </div>
          );
        })}
      </div>
    </section>
  );
}
