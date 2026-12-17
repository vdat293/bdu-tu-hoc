INSERT INTO course_guide_configs (course_code, lesson_id, title, enabled, progress_version)
VALUES ('INF1003','bai-5','Bài 5 — Tự động triển khai web 3 tầng trên AWS',TRUE,'lab5-v1')
ON CONFLICT (course_code, lesson_id) DO NOTHING;

CREATE TABLE IF NOT EXISTS inf1003_ai_config (
  id smallint PRIMARY KEY CHECK (id=1),
  enabled boolean NOT NULL DEFAULT FALSE,
  secret text,
  model text NOT NULL DEFAULT 'deepseek-flash',
  student_limit integer NOT NULL DEFAULT 10 CHECK (student_limit > 0),
  daily_limit integer NOT NULL DEFAULT 200 CHECK (daily_limit > 0)
);
INSERT INTO inf1003_ai_config(id) VALUES (1) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS inf1003_devices (
  device_hash text PRIMARY KEY,
  user_hash text UNIQUE NOT NULL,
  mssv text,
  access_hash text UNIQUE,
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS inf1003_devices_expiry ON inf1003_devices(expires_at);

CREATE TABLE IF NOT EXISTS inf1003_ai_usage (
  id bigserial PRIMARY KEY,
  mssv text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  tokens integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending'
);
CREATE INDEX IF NOT EXISTS inf1003_usage_day ON inf1003_ai_usage(created_at, mssv);
