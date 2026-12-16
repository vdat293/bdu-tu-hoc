INSERT INTO course_guide_configs (course_code, lesson_id, title, enabled, progress_version)
VALUES ('INF1003', 'bai-4', 'Bài 4 — Dựng website Todo ba tầng với ECS Fargate và ALB', TRUE, 'ecs-fargate-v1')
ON CONFLICT (course_code, lesson_id) DO NOTHING;
