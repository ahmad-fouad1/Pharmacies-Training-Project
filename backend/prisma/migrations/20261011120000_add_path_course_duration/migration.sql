-- Per-course duration override inside a learning path. NULL means "use
-- Course.default_duration_days"; the override only affects assignments created
-- after it is set (existing assignments keep their schedule).
ALTER TABLE "learning_path_course" ADD COLUMN "duration_days" INTEGER;
