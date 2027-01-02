-- The exchange lock serializes closure, reports, cancellation and settlement.
CREATE TABLE grupo2.ratings (
  session_id text NOT NULL REFERENCES grupo2.sessions(id) ON DELETE CASCADE,
  participant_id text NOT NULL,
  held boolean NOT NULL,
  rating integer,
  recorded_at timestamptz(3) NOT NULL,
  PRIMARY KEY(session_id,participant_id),
  CHECK ((held AND rating IS NOT NULL AND rating BETWEEN 1 AND 5) OR (NOT held AND rating IS NULL))
);

-- One concept for now: a taught session. No separate mutable balance.
CREATE TABLE grupo2.points_entries (
  entry_id text COLLATE "C" PRIMARY KEY,
  session_id text NOT NULL REFERENCES grupo2.sessions(id) ON DELETE CASCADE,
  participant_id text NOT NULL,
  points integer NOT NULL CHECK (points>=0),
  rules_version text NOT NULL CHECK (length(trim(rules_version))>0),
  occurred_at timestamptz(3) NOT NULL,
  UNIQUE(session_id,participant_id)
);
CREATE INDEX points_history ON grupo2.points_entries(participant_id,occurred_at DESC,entry_id DESC);

-- D08 simulation only. A later negative report keeps the original row for
-- reconciliation but excludes the lesson from both public projections.
CREATE VIEW grupo2.earned_points AS
SELECT e.* FROM grupo2.points_entries e JOIN grupo2.sessions s ON s.id=e.session_id
WHERE s.state='completed';

ALTER TABLE grupo2.sessions ADD COLUMN points_due_at timestamptz(3);
CREATE INDEX sessions_awaiting_closure ON grupo2.sessions(end_at,id) WHERE state='scheduled';
CREATE INDEX sessions_awaiting_credit ON grupo2.sessions(points_due_at,id) WHERE points_due_at IS NOT NULL;
CREATE INDEX sessions_completed_teaching ON grupo2.sessions(teacher_id) WHERE state='completed';
CREATE INDEX sessions_completed_learning ON grupo2.sessions(learner_id) WHERE state='completed';

-- A participant receives only the other person's rating. A negative report
-- changes the session state, excluding both sides in the very same commit.
CREATE VIEW grupo2.session_balances AS
SELECT side.participant_id,
  coalesce(sum(minutes) FILTER (WHERE teacher),0)::int AS taught,
  coalesce(sum(minutes) FILTER (WHERE NOT teacher),0)::int AS received,
  count(*)::int AS completed,
  count(r.rating)::int AS ratings,
  CASE WHEN count(r.rating)>=3 THEN avg(r.rating)::float8 END AS reputation
FROM (
  SELECT id,teacher_id AS participant_id,learner_id AS reviewer,true AS teacher,
    (extract(epoch FROM end_at-start_at)/60)::int AS minutes
  FROM grupo2.sessions WHERE state='completed'
  UNION ALL
  SELECT id,learner_id,teacher_id,false,(extract(epoch FROM end_at-start_at)/60)::int
  FROM grupo2.sessions WHERE state='completed'
) side
LEFT JOIN grupo2.ratings r ON r.session_id=side.id AND r.participant_id=side.reviewer
GROUP BY side.participant_id;
