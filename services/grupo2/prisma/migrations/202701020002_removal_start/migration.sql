-- First attempt to remove the events of a cancelled exchange. The limit counts from here, not from the cancellation,
-- because the worker may have been stopped in between.
ALTER TABLE grupo2.exchanges ADD COLUMN removal_started_at timestamptz(3);
