-- Add auto-assign toggle to learning paths
ALTER TABLE "learning_path" ADD COLUMN "auto_assign_enabled" BOOLEAN NOT NULL DEFAULT false;

-- Create learning_path_auto_rule table
CREATE TABLE "learning_path_auto_rule" (
    "id" TEXT NOT NULL,
    "learning_path_id" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "value" TEXT NOT NULL,

    CONSTRAINT "learning_path_auto_rule_pkey" PRIMARY KEY ("id")
);

-- Add foreign key and indexes
ALTER TABLE "learning_path_auto_rule" ADD CONSTRAINT "learning_path_auto_rule_learning_path_id_fkey" FOREIGN KEY ("learning_path_id") REFERENCES "learning_path"("id") ON DELETE CASCADE ON UPDATE CASCADE;
CREATE UNIQUE INDEX "unique_learning_path_auto_rule" ON "learning_path_auto_rule"("learning_path_id", "kind", "value");
CREATE INDEX "idx_learning_path_auto_rule_path" ON "learning_path_auto_rule"("learning_path_id");
