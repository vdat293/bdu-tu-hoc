-- Migration 078: Hỗ trợ nhiều ngân hàng ôn tập cho cùng một môn học (trọng tâm vs ôn tập phụ).
-- Idempotent: có thể chạy lại an toàn mà không làm mất dữ liệu hoặc tiến độ cũ.

ALTER TABLE course_practice_banks
  ADD COLUMN IF NOT EXISTS bank_key VARCHAR(64) NOT NULL DEFAULT 'primary';

ALTER TABLE course_practice_banks
  ADD COLUMN IF NOT EXISTS is_primary BOOLEAN NOT NULL DEFAULT TRUE;

ALTER TABLE course_practice_banks
  DROP CONSTRAINT IF EXISTS course_practice_banks_course_code_key;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conrelid = 'course_practice_banks'::regclass
      AND conname = 'course_practice_banks_course_bank_key_unique'
  ) THEN
    ALTER TABLE course_practice_banks
      ADD CONSTRAINT course_practice_banks_course_bank_key_unique
      UNIQUE (course_code, bank_key);
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS course_practice_banks_course_primary_idx
  ON course_practice_banks (course_code, is_primary DESC, id ASC);
