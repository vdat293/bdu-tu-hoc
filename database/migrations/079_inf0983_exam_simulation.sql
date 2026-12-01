CREATE TABLE IF NOT EXISTS inf0983_exam_attempts (
  id UUID PRIMARY KEY,
  account_mssv VARCHAR(32) NOT NULL REFERENCES students(mssv) ON DELETE CASCADE,
  student_name VARCHAR(100) NOT NULL,
  student_number VARCHAR(20) NOT NULL,
  class_name VARCHAR(30) NOT NULL DEFAULT '',
  questions JSONB NOT NULL,
  answers JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'submitted', 'invalidated')),
  finish_reason TEXT CHECK (finish_reason IN ('completed', 'submitted', 'time_limit', 'violation')),
  violation TEXT,
  reload_count INTEGER NOT NULL DEFAULT 0,
  started_at TIMESTAMPTZ NOT NULL DEFAULT clock_timestamp(),
  expires_at TIMESTAMPTZ NOT NULL,
  finished_at TIMESTAMPTZ
);

CREATE UNIQUE INDEX IF NOT EXISTS inf0983_exam_active_idx
  ON inf0983_exam_attempts (account_mssv) WHERE status = 'active';

CREATE INDEX IF NOT EXISTS inf0983_exam_latest_idx
  ON inf0983_exam_attempts (account_mssv, started_at DESC);
