-- Uniqueness rules the learning modules rely on:
--   * Course titles and learning path names are stable lookup keys (also makes seeding idempotent).
--   * A student can be assigned a given learning path only once.
--   * A path-derived assignment is unique per (student path, path course). Postgres treats NULL keys as
--     distinct, so direct course assignments (where both columns are NULL) are unaffected by this index.

-- CreateIndex
CREATE UNIQUE INDEX "Course_title_key" ON "Course"("title");

-- CreateIndex
CREATE UNIQUE INDEX "learning_path_name_key" ON "learning_path"("name");

-- CreateIndex
CREATE UNIQUE INDEX "unique_user_learning_path_user_path" ON "user_learning_path"("user_id", "learning_path_id");

-- CreateIndex
CREATE UNIQUE INDEX "unique_assignment_path_course" ON "user_course_assignment"("user_learning_path_id", "learning_path_course_id");
