-- Start of the first attempt that sent the invitation. An event that was sent can appear later,
-- so a search that does not find it proves nothing. Without a value it was never sent, or Google refused it.
ALTER TABLE grupo2.sessions ADD COLUMN event_sent_at timestamptz(3);
