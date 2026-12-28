-- Từ bước 6 đến bước 10 đổi sang luồng thuần SSM: IAM Role -> Target Group & ALB -> 2 EC2 mẫu -> Cài đặt qua SSM -> 2 AMI.
-- Giữ tiến độ đến hết bước 5 (RDS), không đánh dấu nhầm các bước từ bước 6 trở đi.
WITH upgraded AS (
  UPDATE course_guide_configs
  SET progress_version = 'three-tier-alb-v3', updated_at = NOW()
  WHERE course_code = 'INF1003' AND lesson_id = 'bai-3'
    AND progress_version IN ('three-tier-alb-v1', 'three-tier-alb-v2')
  RETURNING course_code, lesson_id, progress_version
)
UPDATE guide_step_progress AS p
SET progress_version = upgraded.progress_version
FROM upgraded
WHERE p.course_code = upgraded.course_code AND p.lesson_id = upgraded.lesson_id
  AND p.progress_version IN ('three-tier-alb-v1', 'three-tier-alb-v2')
  AND p.step_id IN ('buoc-1', 'buoc-2', 'buoc-3', 'buoc-4', 'buoc-5');
