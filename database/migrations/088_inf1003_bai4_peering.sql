-- Giữ 11 bước đầu. Bước 12 cũ là dọn tài nguyên, nay là tạo VPC chi nhánh.
WITH upgraded AS (
  UPDATE course_guide_configs
  SET progress_version = 'ecs-fargate-v2', updated_at = NOW()
  WHERE course_code = 'INF1003' AND lesson_id = 'bai-4'
    AND progress_version = 'ecs-fargate-v1'
  RETURNING course_code, lesson_id, progress_version
)
UPDATE guide_step_progress AS p
SET progress_version = upgraded.progress_version
FROM upgraded
WHERE p.course_code = upgraded.course_code AND p.lesson_id = upgraded.lesson_id
  AND p.progress_version = 'ecs-fargate-v1'
  AND p.step_id ~ '^buoc-([1-9]|1[01])$';
