-- Migration 081: Lưu chữ ký tay dạng vector của sinh viên để đồng bộ đa thiết bị
-- cho tính năng Khoe Thành Tích 9:16 (Three.js + Animation).

CREATE TABLE IF NOT EXISTS student_signatures (
  mssv VARCHAR(32) PRIMARY KEY REFERENCES students(mssv) ON DELETE CASCADE,
  signature_data JSONB NOT NULL,
  pen_style VARCHAR(32) NOT NULL DEFAULT 'gold-foil',
  stroke_width NUMERIC(4, 2) NOT NULL DEFAULT 3.5,
  point_count INTEGER NOT NULL CHECK (point_count >= 2 AND point_count <= 2500),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS student_signatures_updated_idx
  ON student_signatures (updated_at DESC);
