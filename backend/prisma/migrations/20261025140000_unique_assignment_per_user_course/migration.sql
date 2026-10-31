-- One assignment row per (user, course), whichever flow creates it.
--
-- The old guard keyed on (user_learning_path_id, learning_path_course_id) only
-- ever deduplicated path-derived rows: Postgres treats NULL as distinct, so a
-- direct assignment (both columns NULL) was unconstrained and a learner could
-- accumulate several rows for the same course.

DROP INDEX IF EXISTS "unique_assignment_path_course";

CREATE UNIQUE INDEX IF NOT EXISTS "unique_assignment_user_course"
    ON "user_course_assignment"("user_id", "course_id");
