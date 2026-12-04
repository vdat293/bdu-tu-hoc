import { useEffect } from 'react';
import { createPortal } from 'react-dom';
import { ImpactButton } from '../../lib/bdu-vfx/index.js';

const DOCUMENT_TYPE_LABELS = {
  do_an_tot_nghiep: 'Đồ án tốt nghiệp',
  tieu_luan: 'Tiểu luận môn học'
};

function buildSummaryRows(fields = {}) {
  const rows = [];
  if (fields.documentType) {
    rows.push({
      label: 'Loại tài liệu',
      value: DOCUMENT_TYPE_LABELS[fields.documentType] || fields.documentType
    });
  }
  if (fields.documentTitle) {
    rows.push({ label: 'Tiêu đề bìa', value: fields.documentTitle });
  }
  if (fields.topic) {
    rows.push({ label: 'Tên đề tài', value: fields.topic });
  }
  if (fields.course) {
    rows.push({ label: 'Môn học', value: fields.course });
  }
  if (fields.instructor) {
    rows.push({ label: 'GVHD', value: fields.instructor });
  }
  if (fields.student) {
    rows.push({ label: 'Sinh viên', value: fields.student });
  }
  if (fields.studentId) {
    rows.push({ label: 'MSSV', value: fields.studentId });
  }
  if (fields.className) {
    rows.push({ label: 'Lớp', value: fields.className });
  }
  if (fields.institution) {
    rows.push({ label: 'Trường', value: fields.institution });
  }
  if (fields.institute) {
    rows.push({ label: 'Viện', value: fields.institute });
  }
  if (fields.faculty) {
    rows.push({ label: 'Khoa', value: fields.faculty });
  }
  const timeParts = [
    fields.location,
    fields.month && fields.year
      ? `tháng ${fields.month} năm ${fields.year}`
      : fields.year
        ? `năm ${fields.year}`
        : ''
  ].filter(Boolean);
  if (timeParts.length) {
    rows.push({ label: 'Địa điểm & Thời gian', value: timeParts.join(', ') });
  }
  return rows;
}

export default function CoverAutoFillDialog({
  open,
  fileName,
  cover,
  onConfirm,
  onCancel
}) {
  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') onCancel?.();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open || !cover?.hasCover) return null;

  const fields = cover.fields || {};
  const rows = buildSummaryRows(fields);
  const missingHints = [
    !fields.className && 'Lớp',
    !fields.studentId && 'MSSV',
    !fields.topic && 'Tên đề tài',
    !fields.instructor && 'GVHD'
  ].filter(Boolean);
  const pageCountText = cover.coverPageCount > 1
    ? `${cover.coverPageCount} trang bìa`
    : 'trang bìa';

  return createPortal(
    <div
      className="confirm-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onCancel?.();
      }}
    >
      <section
        className="confirm-panel glass-panel wf-cover-dialog-panel"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="wf-cover-autofill-title"
      >
        <div className="wf-cover-dialog-head">
          <span className="wf-cover-dialog-badge">✨ Quét bìa tự động</span>
          <strong id="wf-cover-autofill-title" className="confirm-title">
            Phát hiện trang bìa có sẵn trong file
          </strong>
        </div>

        <p className="confirm-message">
          File <strong>{fileName || '.docx'}</strong> đã có sẵn {pageCountText}. Bạn có muốn tự động điền các thông tin dưới đây vào biểu mẫu trang bìa luôn không?
        </p>

        {rows.length > 0 ? (
          <dl className="wf-cover-dialog-list" aria-label="Thông tin trang bìa đã quét">
            {rows.map((row) => (
              <div key={row.label} className="wf-cover-dialog-row">
                <dt>{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        ) : null}

        <p className="wf-cover-dialog-note">
          {missingHints.length > 0
            ? `Lưu ý: Bìa gốc chưa có thông tin ${missingHints.join(', ')} — các ô chưa có sẽ được giữ nguyên và bạn có thể bổ sung trước khi chuẩn hóa.`
            : 'Các trường quét được sẽ tự động điền vào biểu mẫu; bạn vẫn có thể kiểm tra và chỉnh sửa lại trước khi chuẩn hóa.'}
        </p>

        <div className="confirm-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Để tôi tự nhập
          </button>
          <ImpactButton
            type="button"
            tone="primary"
            className="btn btn-primary"
            onClick={onConfirm}
            autoFocus
          >
            Tự điền vào trang bìa
          </ImpactButton>
        </div>
      </section>
    </div>,
    document.body
  );
}
