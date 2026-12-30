-- ============================================================================
-- 00814: Customer simulation: its runs at work
-- ============================================================================
-- What the run itself needs beside 00813's tables:
--   * simulation_runs.answers_total: how many answers it goes through, for a
--     progress bar beside answers_read and answers_reused;
--   * simulation_runs.beat_at: the last sign of life of a run under way. A
--     server stopped in the middle leaves its run 'running'; one silent for
--     minutes is over, and a new one may start;
--   * 'simulation' among prompt_improve_usage's features (as 00732 did): its
--     model calls are held on the workspace's AI budget.
--
-- Schema only. simulation_runs is empty until the feature is on. The check
-- allows every value 00732's did and one more: added NOT VALID, with no scan
-- of the table under its lock, and no wait for the lock past 3 seconds.

set lock_timeout = '3s';
alter table public.simulation_runs
  add column if not exists answers_total integer not null default 0,
  add column if not exists beat_at timestamptz not null default now();

alter table public.prompt_improve_usage
  drop constraint if exists prompt_improve_usage_feature_check,
  add constraint prompt_improve_usage_feature_check
    check (
      feature is null
      or feature in (
        'improve', 'content', 'action_center', 'quality', 'chat', 'agent', 'schedule', 'image',
        'ads', 'keyword_import', 'simulation'
      )
    ) not valid;
reset lock_timeout;
