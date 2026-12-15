-- Compute points for past and future submissions from the saved exam snapshot.
CREATE OR REPLACE FUNCTION inf0983_correct_count(questions jsonb, answers jsonb)
RETURNS smallint LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT count(*)::smallint
  FROM jsonb_array_elements_text(answers) WITH ORDINALITY AS a(choice, position)
  WHERE choice = questions -> (position::int - 1) ->> 'correctAnswer'
$$;

ALTER TABLE inf0983_exam_attempts
  ADD COLUMN IF NOT EXISTS ranking_points smallint GENERATED ALWAYS AS (
    CASE WHEN status = 'submitted' THEN inf0983_correct_count(questions, answers) END
  ) STORED;
