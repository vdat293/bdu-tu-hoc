-- Từ bước 6, số bước cũ và mới chỉ các thao tác khác nhau.
-- Giữ tiến độ đến hết RDS, không đánh dấu nhầm các bước EC2 và AMI.
WITH upgraded AS (
  UPDATE course_guide_configs
  SET progress_version = 'three-tier-alb-v2', updated_at = NOW()
  WHERE course_code = 'INF1003' AND lesson_id = 'bai-3'
    AND progress_version = 'three-tier-alb-v1'
  RETURNING course_code, lesson_id, progress_version
)
UPDATE guide_step_progress AS p
SET progress_version = upgraded.progress_version
FROM upgraded
WHERE p.course_code = upgraded.course_code AND p.lesson_id = upgraded.lesson_id
  AND p.progress_version = 'three-tier-alb-v1'
  AND p.step_id IN ('buoc-1', 'buoc-2', 'buoc-3', 'buoc-4', 'buoc-5');
