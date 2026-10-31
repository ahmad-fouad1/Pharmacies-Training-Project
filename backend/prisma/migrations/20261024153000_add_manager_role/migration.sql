-- Add MANAGER to the UserRole enum: a learner who also reads their own branch's statistics.
-- Standalone statement: PostgreSQL forbids using a newly added enum value in the same transaction.
ALTER TYPE "UserRole" ADD VALUE IF NOT EXISTS 'MANAGER';
