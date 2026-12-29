-- Làm sạch kho câu hỏi cũ (migration 090/092) để build lại từ đầu theo cấu trúc JSON của extension.
-- Giữ nguyên bảng review_extension_ai (cấu hình DeepSeek trên Admin Tool) và review_extension_keys.
TRUNCATE TABLE review_extension_questions, review_extension_predictions;

ALTER TABLE review_extension_questions
  ADD COLUMN IF NOT EXISTS image text NOT NULL DEFAULT '',
  ADD COLUMN IF NOT EXISTS source text NOT NULL DEFAULT 'extension',
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE review_extension_questions
  ALTER COLUMN answer DROP NOT NULL;

-- Chuẩn hóa model mặc định sang model hợp lệ của DeepSeek API.
ALTER TABLE review_extension_ai
  ALTER COLUMN model SET DEFAULT 'deepseek-chat';

UPDATE review_extension_ai
SET model = 'deepseek-chat'
WHERE id = 1 AND model = 'deepseek-flash';
