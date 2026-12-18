-- Project Timeline: planned start date + progress on tasks.
--
-- Safe / additive only:
--   * Two new columns. No existing row is UPDATEd, so no task trigger fires
--     (status history, automation, sprint status, completed_at, etc.).
--   * start_date is nullable → every existing task stays exactly as it is.
--   * progress defaults to 0 (metadata-only on PG11+, no table rewrite).
--     Done tasks are shown as 100% by the app from their status, not by a backfill.
--   * The "start <= due" rule is enforced in the timeline UI, not as a DB
--     constraint, so the existing Tasks / Kanban edit flows can never start failing.
--
-- Run manually in the Supabase SQL Editor (no db push).

ALTER TABLE public.tasks
  ADD COLUMN IF NOT EXISTS start_date DATE,
  ADD COLUMN IF NOT EXISTS progress SMALLINT NOT NULL DEFAULT 0;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'tasks_progress_range' AND conrelid = 'public.tasks'::regclass
  ) THEN
    ALTER TABLE public.tasks
      ADD CONSTRAINT tasks_progress_range CHECK (progress BETWEEN 0 AND 100);
  END IF;
END $$;

COMMENT ON COLUMN public.tasks.start_date IS 'Planned start date (Project Timeline). Not the same as started_at (actual start).';
COMMENT ON COLUMN public.tasks.progress IS 'Task progress 0-100 (Project Timeline). Done statuses display as 100 in the app.';
