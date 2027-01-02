-- Both columns are optional, so the previous version keeps working during a deployment.
ALTER TABLE grupo2.sessions
  -- The identifier is stored before the first request. An event without a trace could never be found again.
  ADD COLUMN event_id text UNIQUE,
  ADD COLUMN event_state text,
  ADD CONSTRAINT sessions_event_check CHECK (
    (event_id IS NULL AND event_state IS NULL) OR
    (event_id IS NOT NULL AND event_state IS NOT NULL AND event_state IN ('requested','created','removed','remove_failed')));
