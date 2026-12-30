-- A job holds a short-lived roster of opaque participant IDs and profile versions.
-- No calendar contents or credentials enter the queue. Published rounds outlive it.
CREATE TABLE grupo2.round_inputs (
  job_id text PRIMARY KEY REFERENCES grupo2.jobs(id) ON DELETE CASCADE,
  note text CHECK (char_length(note) <= 280),
  roster jsonb NOT NULL CHECK (jsonb_typeof(roster)='array' AND jsonb_array_length(roster)<=500),
  requested_at timestamptz(3) NOT NULL,
  horizon_to timestamptz(3) NOT NULL,
  response_deadline timestamptz(3) NOT NULL,
  CHECK (requested_at < response_deadline AND response_deadline < horizon_to)
);

CREATE TABLE grupo2.rounds (
  id text COLLATE "C" PRIMARY KEY,
  state text NOT NULL CHECK (state IN ('scheduled','running','completed','failed')),
  version integer NOT NULL CHECK (version>0),
  scheduled_at timestamptz(3) NOT NULL, started_at timestamptz(3), completed_at timestamptz(3),
  horizon_from timestamptz(3) NOT NULL, horizon_to timestamptz(3) NOT NULL,
  response_deadline timestamptz(3), stats jsonb,
  CHECK (horizon_from<horizon_to AND horizon_to-horizon_from<=interval '14 days')
);
CREATE INDEX rounds_scheduled_at_id_idx ON grupo2.rounds(scheduled_at,id);

CREATE TABLE grupo2.exchanges (
  id text COLLATE "C" PRIMARY KEY, round_id text NOT NULL REFERENCES grupo2.rounds(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('cycle','chain')),
  state text NOT NULL CHECK (state IN ('proposed','confirmed','scheduled','completed','cancelled')),
  cancel_reason text CHECK (cancel_reason IN ('rejected','response_expired','cancelled_by_participant','scheduling_failed','participant_data_deleted')),
  response_deadline timestamptz(3) NOT NULL, version integer NOT NULL CHECK (version>0),
  created timestamptz(3) NOT NULL, updated timestamptz(3) NOT NULL,
  CHECK ((state='cancelled')=(cancel_reason IS NOT NULL))
);
CREATE INDEX exchanges_round_id_idx ON grupo2.exchanges(round_id);
CREATE INDEX exchanges_updated_id_idx ON grupo2.exchanges(updated,id);

-- Keep the original opaque identifiers when a profile is deleted. Its owner can
-- only access a membership through the matching current profile.
CREATE TABLE grupo2.exchange_members (
  exchange_id text NOT NULL REFERENCES grupo2.exchanges(id) ON DELETE CASCADE,
  participant_id text NOT NULL,
  response text NOT NULL DEFAULT 'pending' CHECK (response IN ('pending','accepted','rejected')),
  requeued boolean NOT NULL DEFAULT false,
  PRIMARY KEY (exchange_id,participant_id)
);
CREATE INDEX exchange_members_participant_id_exchange_id_idx ON grupo2.exchange_members(participant_id,exchange_id);

CREATE TABLE grupo2.sessions (
  id text PRIMARY KEY, exchange_id text NOT NULL,
  teacher_id text NOT NULL, learner_id text NOT NULL,
  subject_id text NOT NULL, topic_ids text[] NOT NULL CHECK (cardinality(topic_ids)<=10),
  start_at timestamptz(3) NOT NULL, end_at timestamptz(3) NOT NULL,
  modality text NOT NULL CHECK (modality IN ('online','in_person')),
  campus_id text, room_text text CHECK (char_length(room_text)<=200), meeting_url text,
  state text NOT NULL CHECK (state IN ('proposed','scheduled','completed','not_held','cancelled')),
  FOREIGN KEY (exchange_id,teacher_id) REFERENCES grupo2.exchange_members(exchange_id,participant_id) ON DELETE CASCADE,
  FOREIGN KEY (exchange_id,learner_id) REFERENCES grupo2.exchange_members(exchange_id,participant_id) ON DELETE CASCADE,
  UNIQUE (exchange_id,teacher_id), UNIQUE (exchange_id,learner_id),
  CHECK (teacher_id<>learner_id AND end_at-start_at IN (interval '45 minutes',interval '60 minutes')),
  CHECK ((modality='online' AND campus_id IS NULL AND room_text IS NULL) OR
    (modality='in_person' AND campus_id IS NOT NULL AND meeting_url IS NULL))
);
CREATE INDEX sessions_start_at_idx ON grupo2.sessions(start_at);
