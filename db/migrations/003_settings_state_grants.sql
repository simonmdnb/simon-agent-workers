-- 003 settings, lead state, metrics, lessons, import bookkeeping, and grants per role.
-- Forward-only, one transaction, no BEGIN/COMMIT. Design: plan sections 8.6, 9.2, 12.
-- Roles tracker_owner, tracker_writer, tracker_reader are created by db/init-roles.sh BEFORE the
-- first migration. This file only grants.
SET LOCAL search_path = tracker, pg_catalog;

DO $$ BEGIN
  IF (SELECT count(*) FROM pg_roles WHERE rolname IN ('tracker_owner','tracker_writer','tracker_reader')) <> 3 THEN
    RAISE EXCEPTION 'roles missing: run db/init-roles.sh first';
  END IF;
END $$;

-- ===== lead state: one row; the cursor never moves backward ============================
CREATE TABLE lead_state (
  id               smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  slack_channel_id text NOT NULL CHECK (slack_channel_id <> ''),
  simon_user_id    text CHECK (simon_user_id ~ '^[UW][A-Z0-9]+$'),
  slack_workspace  text,
  last_ts          text CHECK (last_ts ~ '^[0-9]+\.[0-9]+$'),
  halted           boolean NOT NULL DEFAULT false,
  halt_reason      text CHECK (halt_reason IN ('stop_all','members')),
  started_at       timestamptz,
  last_heartbeat   timestamptz,
  last_tick_at     timestamptz,
  last_digest_on   date,
  last_restart_nudge date,
  CHECK (halted OR halt_reason IS NULL));

CREATE FUNCTION cursor_monotonic() RETURNS trigger LANGUAGE plpgsql SET search_path = tracker, pg_catalog AS $$
BEGIN
  IF OLD.last_ts IS NOT NULL AND NEW.last_ts IS NOT NULL AND NEW.last_ts::numeric < OLD.last_ts::numeric THEN
    RAISE EXCEPTION 'last_ts may not move backward' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER lead_cursor BEFORE UPDATE ON lead_state FOR EACH ROW EXECUTE FUNCTION cursor_monotonic();

-- ===== settings: definitions (ranges, defaults) and values ==============================
-- Seeded from shared/schemas/lead.schema.json. If the two disagree, the database wins and the test fails.
CREATE TABLE setting_def (
  name          text PRIMARY KEY CHECK (name ~ '^[a-z][a-z0-9_]*$'),
  type          text NOT NULL CHECK (type IN ('int','bool','time','text')),
  min_value     numeric,
  max_value     numeric,
  default_value jsonb NOT NULL,
  description   text);

CREATE TABLE setting (
  name       text PRIMARY KEY REFERENCES setting_def(name),
  value      jsonb NOT NULL,
  updated_by text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now());

INSERT INTO setting_def (name, type, min_value, max_value, default_value, description) VALUES
  ('max_tickets_per_day', 'int',  0, 50,   '10',      'new tickets the Lead may start per calendar day; 0 pauses intake'),
  ('max_active',          'int',  1, 5,    '3',       'tickets in progress at once'),
  ('review_min_lines',    'int',  0, 5000, '150',     'spawn reviewer for a PR with at least this many changed lines'),
  ('digest_enabled',      'bool', NULL, NULL, 'true', 'weekday morning digest'),
  ('digest_time',         'time', NULL, NULL, '"08:30"', 'digest time, HH:MM local');

CREATE FUNCTION setting_check() RETURNS trigger LANGUAGE plpgsql SET search_path = tracker, pg_catalog AS $$
DECLARE d setting_def%ROWTYPE;
BEGIN
  SELECT * INTO d FROM setting_def WHERE name = NEW.name;
  IF d.type = 'int' THEN
    IF jsonb_typeof(NEW.value) <> 'number' OR (NEW.value #>> '{}')::numeric <> trunc((NEW.value #>> '{}')::numeric) THEN
      RAISE EXCEPTION 'setting % must be an integer', NEW.name USING ERRCODE = 'check_violation';
    END IF;
    IF d.min_value IS NOT NULL AND (NEW.value #>> '{}')::numeric < d.min_value
    OR d.max_value IS NOT NULL AND (NEW.value #>> '{}')::numeric > d.max_value THEN
      RAISE EXCEPTION 'setting % out of range % to %', NEW.name, d.min_value, d.max_value USING ERRCODE = 'check_violation';
    END IF;
  ELSIF d.type = 'bool' THEN
    IF jsonb_typeof(NEW.value) <> 'boolean' THEN
      RAISE EXCEPTION 'setting % must be true or false', NEW.name USING ERRCODE = 'check_violation';
    END IF;
  ELSIF d.type = 'time' THEN
    IF jsonb_typeof(NEW.value) <> 'string' OR (NEW.value #>> '{}') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' THEN
      RAISE EXCEPTION 'setting % must be HH:MM', NEW.name USING ERRCODE = 'check_violation';
    END IF;
  ELSIF jsonb_typeof(NEW.value) <> 'string' THEN
    RAISE EXCEPTION 'setting % must be text', NEW.name USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER setting_check BEFORE INSERT OR UPDATE OF value ON setting
  FOR EACH ROW EXECUTE FUNCTION setting_check();

-- ===== metrics, lessons, import bookkeeping ==========================================
CREATE TABLE metric (          -- one finished ticket (state/metrics.jsonl today)
  work_item_id bigint PRIMARY KEY REFERENCES work_item(entity_id),
  outcome      text NOT NULL CHECK (outcome IN ('merged','closed','blocked','abandoned')),
  started_at   timestamptz,
  ready_at     timestamptz,
  closed_at    timestamptz,
  fail_loops   int CHECK (fail_loops >= 0),
  hop_count    int CHECK (hop_count >= 0),
  pr           int CHECK (pr > 0));

CREATE TABLE lesson (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at           timestamptz NOT NULL DEFAULT now(),
  work_item_id bigint REFERENCES work_item(entity_id),
  body         text NOT NULL CHECK (length(body) <= 400));

CREATE TABLE import_batch (    -- bookkeeping of the one-time import of the legacy state files
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  started_at    timestamptz NOT NULL DEFAULT now(),
  manifest      jsonb NOT NULL,                   -- path, sha256, bytes for every legacy file
  counts        jsonb,
  verified_at   timestamptz,
  backup_path   text,
  backup_sha256 text,
  dropped_at    timestamptz);

-- ===== grants =======================================================================
-- Objects are owned by tracker_owner (it runs the migrations). Nobody else gets DDL.
REVOKE ALL ON SCHEMA tracker FROM PUBLIC;
GRANT USAGE ON SCHEMA tracker TO tracker_writer, tracker_reader;

-- reader: SELECT on everything in tracker, nothing else.
GRANT SELECT ON ALL TABLES IN SCHEMA tracker TO tracker_reader, tracker_writer;

-- writer (scripts/lead.py): DML on the data tables only.
--   registry tables (system, alias_type, ref_kind, agent_role, relation, setting_def) change by migration, not by the writer.
--   schema_migrations: read only.
--   event and note are append-only for the writer: INSERT, no UPDATE, no DELETE.
GRANT INSERT, UPDATE ON entity, external_ref, external_ref_alias, work_item, agent_run, link,
                        lead_state, setting, metric, import_batch TO tracker_writer;
GRANT INSERT ON event, note, lesson TO tracker_writer;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA tracker TO tracker_writer;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA tracker TO tracker_writer, tracker_reader;
