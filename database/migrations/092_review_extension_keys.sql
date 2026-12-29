CREATE TABLE review_extension_keys (
  account_mssv varchar(32) PRIMARY KEY REFERENCES students(mssv) ON DELETE CASCADE,
  digest text UNIQUE NOT NULL
);
-- Keep model predictions separate from answers verified by the exam service.
CREATE TABLE review_extension_predictions (
  fingerprint text PRIMARY KEY,
  question text NOT NULL,
  choices jsonb NOT NULL,
  answer text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
