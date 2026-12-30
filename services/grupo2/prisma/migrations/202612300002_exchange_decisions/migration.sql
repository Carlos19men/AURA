-- Every column is optional, so the previous version keeps working during a deployment.
ALTER TABLE grupo2.exchange_members ADD COLUMN responded_at timestamptz(3);

-- The note belongs to whoever cancelled. No read returns it to the other members.
ALTER TABLE grupo2.exchanges
  ADD COLUMN confirmed_at timestamptz(3),
  ADD COLUMN cancelled_by text,
  ADD COLUMN cancel_note text CHECK (char_length(cancel_note)<=280),
  -- When to create the calendar events of a confirmed exchange, or remove those of a cancelled one.
  ADD COLUMN next_attempt_at timestamptz(3),
  ADD CONSTRAINT exchanges_cancelled_by_check CHECK (
    (cancelled_by IS NULL OR cancel_reason IS NOT DISTINCT FROM 'cancelled_by_participant') AND
    (cancel_note IS NULL OR cancelled_by IS NOT NULL));

CREATE INDEX exchanges_unanswered ON grupo2.exchanges(response_deadline,id) WHERE state='proposed';
CREATE INDEX exchanges_calendar_work ON grupo2.exchanges(next_attempt_at,id) WHERE next_attempt_at IS NOT NULL;
