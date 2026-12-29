-- G2 maintains topics by hand. They are retired and never deleted, because offers keep their ids.
CREATE TABLE grupo2.topics (
  id text COLLATE "C" PRIMARY KEY, subject_id text NOT NULL, name text NOT NULL,
  name_key text COLLATE "C" NOT NULL,
  state text NOT NULL CHECK (state IN ('active','retired')),
  version integer NOT NULL CHECK (version >= 1),
  reviewer text NOT NULL, reviewed_at timestamptz(3) NOT NULL
);
CREATE INDEX topics_subject_id_state_name_key_id_idx ON grupo2.topics(subject_id,state,name_key,id);
-- owner is the verified identity. Other students only ever see participant_id.
CREATE TABLE grupo2.profiles (
  owner text PRIMARY KEY, participant_id text NOT NULL UNIQUE,
  version integer NOT NULL CHECK (version >= 1),
  state text NOT NULL CHECK (state IN ('active','paused')),
  role text NOT NULL CHECK (role IN ('exchange','volunteer_tutor')),
  modalities text[] NOT NULL CHECK (cardinality(modalities) >= 1 AND modalities <@ ARRAY['in_person','online']),
  campus_ids text[] NOT NULL CHECK (cardinality(campus_ids) <= 10),
  session_minutes integer NOT NULL CHECK (session_minutes IN (45,60)),
  max_exchanges_per_week integer NOT NULL CHECK (max_exchanges_per_week BETWEEN 1 AND 5),
  queue_priority boolean NOT NULL DEFAULT false,
  created timestamptz(3) NOT NULL, updated timestamptz(3) NOT NULL,
  CHECK (('in_person' = ANY(modalities)) = (cardinality(campus_ids) > 0))
);
CREATE TABLE grupo2.profile_offers (
  participant_id text NOT NULL REFERENCES grupo2.profiles(participant_id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 20),
  subject_id text NOT NULL, topic_ids text[] NOT NULL CHECK (cardinality(topic_ids) <= 10),
  evidence_kind text NOT NULL CHECK (evidence_kind IN ('none','declared_grade','declared_tutor_experience')),
  declared_grade double precision CHECK (declared_grade BETWEEN 0 AND 20), note text,
  PRIMARY KEY (participant_id,position),
  CHECK ((evidence_kind='declared_grade') = (declared_grade IS NOT NULL))
);
CREATE INDEX profile_offers_subject_id_idx ON grupo2.profile_offers(subject_id);
CREATE TABLE grupo2.profile_needs (
  participant_id text NOT NULL REFERENCES grupo2.profiles(participant_id) ON DELETE CASCADE,
  position integer NOT NULL CHECK (position BETWEEN 1 AND 20),
  subject_id text NOT NULL, topic_ids text[] NOT NULL CHECK (cardinality(topic_ids) <= 10),
  needed_by date,
  PRIMARY KEY (participant_id,position)
);
CREATE INDEX profile_needs_subject_id_idx ON grupo2.profile_needs(subject_id);
