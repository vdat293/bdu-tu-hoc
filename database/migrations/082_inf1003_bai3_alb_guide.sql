-- Migration 082: Đăng ký Bài 3 (Web 3 tầng có cân bằng tải ALB + ASG) cho học phần INF1003.
INSERT INTO course_guide_configs (course_code, lesson_id, title, enabled, progress_version)
VALUES ('INF1003', 'bai-3', 'Bài 3 — Web 3 tầng có cân bằng tải (ALB + ASG)', TRUE, 'three-tier-alb-v1')
ON CONFLICT (course_code, lesson_id) DO NOTHING;
