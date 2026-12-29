CREATE TABLE IF NOT EXISTS review_extension_questions (
  fingerprint text PRIMARY KEY,
  question text NOT NULL,
  choices jsonb NOT NULL,
  answer text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS review_extension_ai (
  id smallint PRIMARY KEY CHECK (id = 1),
  enabled boolean NOT NULL DEFAULT false,
  secret text,
  model text NOT NULL DEFAULT 'deepseek-flash'
);
INSERT INTO review_extension_ai (id) VALUES (1) ON CONFLICT DO NOTHING;
