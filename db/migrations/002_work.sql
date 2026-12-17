-- 002 work: work items, agent runs, versioned notes, links with provenance and status,
-- and the append-only event log.
-- Forward-only, one transaction, no BEGIN/COMMIT. Design: plan sections 8.3 to 8.5, 9.2; ADR 0004.
SET LOCAL search_path = tracker, pg_catalog;

CREATE TABLE agent_role (
  name        text PRIMARY KEY,
  description text,
  enabled     boolean NOT NULL DEFAULT true);
INSERT INTO agent_role (name) VALUES
  ('frontend-dev'), ('backend-dev'), ('qa'), ('product'), ('designer'),
  ('reviewer'), ('architect'), ('ops-mail'), ('maintainer');

CREATE TABLE work_item (
  entity_id        bigint PRIMARY KEY,
  entity_type      text NOT NULL DEFAULT 'work_item' CHECK (entity_type = 'work_item'),
  key              text NOT NULL UNIQUE CHECK (key ~ '^[A-Za-z][A-Za-z0-9]*-[0-9]+$'),   -- PORTM-120, META-7, INV-3, DEC-2
  kind             text NOT NULL CHECK (kind IN ('ticket','meta','investigation','decision')),
  title            text NOT NULL DEFAULT '' CHECK (length(title) <= 300),
  status           text NOT NULL CHECK (status IN ('queued','in_progress','waiting_qa','waiting_simon','blocked','done')),
  assigned_agent   text REFERENCES agent_role(name),
  branch           text,
  worktree         text,
  pr_ref_id        bigint REFERENCES external_ref(entity_id),
  pr_outcome       text CHECK (pr_outcome IN ('open','merged','closed')),
  pr_checks        text CHECK (pr_checks IN ('pass','fail','pending')),
  pr_comments_seen int NOT NULL DEFAULT 0 CHECK (pr_comments_seen >= 0),
  last_pr_check    timestamptz,
  hop_count        int NOT NULL DEFAULT 0 CHECK (hop_count BETWEEN 0 AND 6),
  fail_loops       int NOT NULL DEFAULT 0 CHECK (fail_loops BETWEEN 0 AND 3),
  queued_reason    text CHECK (queued_reason IN ('daily_limit','active_cap')),
  started_at       timestamptz,
  ready_at         timestamptz,
  last_activity_at timestamptz,
  attrs            jsonb NOT NULL DEFAULT '{}',
  version          int NOT NULL DEFAULT 1,         -- optimistic lock: UPDATE ... WHERE version = $n
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (entity_id, entity_type) REFERENCES entity(id, type),
  CHECK ((status = 'queued') = (queued_reason IS NOT NULL)),
  CHECK (kind NOT IN ('ticket','meta') OR assigned_agent IS NOT NULL),
  CHECK (status NOT IN ('waiting_qa','waiting_simon') OR assigned_agent IN ('maintainer','architect') OR pr_ref_id IS NOT NULL));

-- Every update bumps version and updated_at, so a stale writer (WHERE version = $n) matches no row.
CREATE FUNCTION work_item_touch() RETURNS trigger LANGUAGE plpgsql SET search_path = tracker, pg_catalog AS $$
BEGIN
  NEW.version    := OLD.version + 1;
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER work_item_touch BEFORE UPDATE ON work_item FOR EACH ROW EXECUTE FUNCTION work_item_touch();

CREATE TABLE agent_run (
  id               bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  work_item_id     bigint NOT NULL REFERENCES work_item(entity_id),
  role             text NOT NULL REFERENCES agent_role(name),
  status           text NOT NULL DEFAULT 'running' CHECK (status IN ('running','reported','abandoned','failed')),
  harness_agent_id text,
  brief_sha256     text CHECK (brief_sha256 ~ '^[0-9a-f]{64}$'),
  brief_summary    text CHECK (length(brief_summary) <= 500),     -- never the brief itself
  started_at       timestamptz NOT NULL DEFAULT now(),
  ended_at         timestamptz,
  report_type      text CHECK (report_type IN ('READY','QUESTION','BLOCKED','PASS','FAIL')),
  report           jsonb CHECK (pg_column_size(report) < 262144),
  CHECK ((status = 'reported') = (report IS NOT NULL)));
CREATE UNIQUE INDEX agent_run_one_live ON agent_run (work_item_id, role) WHERE status = 'running';

-- Notes are versions: a write is an INSERT of the next version, never an UPDATE.
CREATE TABLE note (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  work_item_id bigint NOT NULL REFERENCES work_item(entity_id),
  section      text NOT NULL CHECK (section ~ '^[a-z0-9][a-z0-9_-]*$'),   -- architecture, maintainer, qa, spec, legacy
  version      int NOT NULL CHECK (version >= 1),
  body         text NOT NULL CHECK (octet_length(body) <= 200000),
  author_kind  text NOT NULL CHECK (author_kind IN ('agent','lead','simon','import')),
  author       text,
  run_id       bigint REFERENCES agent_run(id),
  created_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (work_item_id, section, version));

CREATE TABLE relation (
  name         text PRIMARY KEY CHECK (name ~ '^[a-z][a-z0-9_]*$'),
  inverse      text,
  is_symmetric boolean NOT NULL DEFAULT false,
  is_single    boolean NOT NULL DEFAULT false,         -- at most one live link of this relation per from_id
  from_types   text[] NOT NULL DEFAULT '{work_item,external_ref}',
  to_types     text[] NOT NULL DEFAULT '{work_item,external_ref}',
  description  text);

INSERT INTO relation (name, inverse, is_symmetric, is_single, from_types, to_types) VALUES
  ('home_thread',     'home_of',          false, true,  '{work_item}',                '{external_ref}'),
  ('primary_issue',   'primary_issue_of', false, true,  '{work_item}',                '{external_ref}'),
  ('notes_mirror',    'mirror_of',        false, true,  '{work_item}',                '{external_ref}'),
  ('implements',      'implemented_by',   false, false, '{external_ref}',             '{work_item,external_ref}'),
  ('discusses',       'discussed_in',     false, false, '{external_ref}',             '{work_item,external_ref}'),
  ('derived_from',    'source_of',        false, false, '{work_item}',                '{work_item,external_ref}'),
  ('blocks',          'blocked_by',       false, false, '{work_item,external_ref}',   '{work_item,external_ref}'),
  ('mentions',        'mentioned_by',     false, false, '{work_item,external_ref}',   '{work_item,external_ref}'),
  ('duplicates',      'duplicates',       true,  false, '{work_item,external_ref}',   '{work_item,external_ref}'),
  ('related',         'related',          true,  false, '{work_item,external_ref}',   '{work_item,external_ref}'),
  ('part_of',         'has_part',         false, false, '{work_item,external_ref}',   '{work_item,external_ref}'),
  ('produced',        'produced_by',      false, false, '{work_item}',                '{external_ref}'),
  ('decided_in',      'decision_of',      false, false, '{work_item}',                '{work_item,external_ref}');

CREATE TABLE link (
  id              bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  from_id         bigint NOT NULL REFERENCES entity(id),
  to_id           bigint NOT NULL REFERENCES entity(id),
  relation        text   NOT NULL REFERENCES relation(name),
  status          text   NOT NULL DEFAULT 'confirmed' CHECK (status IN ('proposed','confirmed','rejected')),
  created_by_kind text   NOT NULL CHECK (created_by_kind IN ('agent','lead','simon','auto','import')),
  created_by      text,
  source_rule     text,                                   -- 'branch_linear_key@1'
  confidence      real CHECK (confidence BETWEEN 0 AND 1),
  evidence        jsonb NOT NULL DEFAULT '{}' CHECK (pg_column_size(evidence) < 1024),   -- {where, matched}; never surrounding text
  run_id          bigint REFERENCES agent_run(id),
  created_at      timestamptz NOT NULL DEFAULT now(),
  decided_at      timestamptz,
  CHECK (from_id <> to_id),
  CHECK (created_by_kind <> 'auto' OR source_rule IS NOT NULL),
  CHECK (status = 'proposed' OR decided_at IS NOT NULL OR created_by_kind <> 'agent'),   -- an agent's link is decided by someone else before it is confirmed (ADR 0004)
  UNIQUE (from_id, to_id, relation));

-- Endpoint types per relation, symmetric ordering (lower id first), single-valued relations.
CREATE FUNCTION link_check() RETURNS trigger LANGUAGE plpgsql SET search_path = tracker, pg_catalog AS $$
DECLARE r relation%ROWTYPE; ft text; tt text; tmp bigint;
BEGIN
  SELECT * INTO r FROM relation WHERE name = NEW.relation;
  IF r.is_symmetric AND NEW.from_id > NEW.to_id THEN
    tmp := NEW.from_id; NEW.from_id := NEW.to_id; NEW.to_id := tmp;
  END IF;
  SELECT type INTO ft FROM entity WHERE id = NEW.from_id;
  SELECT type INTO tt FROM entity WHERE id = NEW.to_id;
  IF NOT (ft = ANY (r.from_types) AND tt = ANY (r.to_types)) THEN
    RAISE EXCEPTION 'relation % does not allow % -> %', NEW.relation, ft, tt USING ERRCODE = 'check_violation';
  END IF;
  IF r.is_single AND NEW.status <> 'rejected' AND EXISTS (
       SELECT 1 FROM link l WHERE l.from_id = NEW.from_id AND l.relation = NEW.relation
          AND l.status <> 'rejected' AND l.id IS DISTINCT FROM NEW.id) THEN
    RAISE EXCEPTION 'relation % allows one link per source', NEW.relation USING ERRCODE = 'unique_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER link_check BEFORE INSERT OR UPDATE ON link FOR EACH ROW EXECUTE FUNCTION link_check();

-- ===== event log: append only, by trigger and by grant =================================
CREATE TABLE event (
  seq        bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at         timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor_kind text NOT NULL CHECK (actor_kind IN ('simon','lead','agent','system','auto','import')),
  actor      text,
  run_id     bigint REFERENCES agent_run(id),
  subject_id bigint REFERENCES entity(id),
  type       text NOT NULL CHECK (type ~ '^[a-z_]+(\.[a-z_]+)+$'),      -- work_item.status_changed
  payload    jsonb NOT NULL DEFAULT '{}' CHECK (pg_column_size(payload) < 16384),
  idem_key   text UNIQUE,                                              -- makes retries and the import replay-safe
  schema_v   smallint NOT NULL DEFAULT 1);

CREATE FUNCTION event_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path = tracker, pg_catalog AS $$
BEGIN
  RAISE EXCEPTION 'tracker.event is append-only' USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER event_no_update   BEFORE UPDATE OR DELETE ON event FOR EACH ROW       EXECUTE FUNCTION event_immutable();
CREATE TRIGGER event_no_truncate BEFORE TRUNCATE         ON event FOR EACH STATEMENT EXECUTE FUNCTION event_immutable();
