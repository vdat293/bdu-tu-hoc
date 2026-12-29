ALTER TABLE review_extension_ai
  ADD COLUMN IF NOT EXISTS review_enabled boolean NOT NULL DEFAULT true;
