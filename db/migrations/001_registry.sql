-- 001 registry: which apps exist, which identifiers they hand out, which objects they have,
-- and the table of references to those objects (with every alias that resolves to one).
-- Forward-only. Applied by db/migrate.sh inside ONE transaction: no BEGIN/COMMIT in this file.
-- Design: state/designs/META-7 plan sections 8.1, 8.2, 9.2; ADR 0003.
SET LOCAL search_path = tracker, pg_catalog;

-- ===== registry: rows, not code ==============================================
CREATE TABLE system (
  id            text PRIMARY KEY CHECK (id ~ '^[a-z][a-z0-9_]*$'),
  name          text NOT NULL,
  base_url      text,
  canonicalizer text NOT NULL CHECK (canonicalizer ~ '^[a-z][a-z0-9_]*$'),  -- module scripts/tracker/canon/<name>.py
  enabled       boolean NOT NULL DEFAULT true);

CREATE TABLE alias_type (               -- one kind of identifier a system hands out
  system_id     text NOT NULL REFERENCES system(id),
  name          text NOT NULL CHECK (name ~ '^[a-z][a-z0-9_]*$'),
  scope_fields  text[] NOT NULL DEFAULT '{}',   -- ordered parts that make the value unique, e.g. {workspace,channel}
  value_pattern text,                           -- regex the value must match (checked by lead.py, re-checked by trigger)
  description   text,
  PRIMARY KEY (system_id, name));

CREATE TABLE ref_kind (
  system_id       text NOT NULL REFERENCES system(id),
  kind            text NOT NULL CHECK (kind ~ '^[a-z][a-z0-9_]*$'),
  main_alias_type text NOT NULL,
  url_template    text,
  snapshot_fields text[] NOT NULL DEFAULT '{title,status,occurred_at,summary}',  -- privacy allow-list
  refresh_after   interval,
  PRIMARY KEY (system_id, kind),
  FOREIGN KEY (system_id, main_alias_type) REFERENCES alias_type(system_id, name));

-- ===== one id space for everything a link can point at ===========================
CREATE TABLE entity (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  type       text NOT NULL CHECK (type IN ('work_item','external_ref')),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, type));

CREATE TABLE external_ref (
  entity_id        bigint PRIMARY KEY,
  entity_type      text NOT NULL DEFAULT 'external_ref' CHECK (entity_type = 'external_ref'),
  system_id        text NOT NULL,
  kind             text NOT NULL,
  scope            jsonb NOT NULL DEFAULT '{}',
  scope_key        text NOT NULL DEFAULT '',    -- scope values joined in alias_type.scope_fields order
  main_id          text NOT NULL CHECK (main_id <> ''),
  resolved         boolean NOT NULL DEFAULT true,   -- false: stub made from a partial id (a Linear key in a branch name)
  url              text,
  snap_title       text CHECK (length(snap_title) <= 200),
  snap_status      text CHECK (length(snap_status) <= 60),
  snap_occurred_at timestamptz,
  snap_summary     text CHECK (length(snap_summary) <= 280),
  snap_fetched_at  timestamptz,
  upstream_state   text NOT NULL DEFAULT 'live' CHECK (upstream_state IN ('live','deleted','unreachable','merged')),
  merged_into      bigint REFERENCES external_ref(entity_id),
  created_at       timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (entity_id, entity_type) REFERENCES entity(id, type),
  FOREIGN KEY (system_id, kind) REFERENCES ref_kind(system_id, kind),
  UNIQUE (entity_id, system_id),
  UNIQUE (system_id, kind, scope_key, main_id));

CREATE TABLE external_ref_alias (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  ref_id        bigint NOT NULL,
  system_id     text NOT NULL,
  alias_type    text NOT NULL,
  scope_key     text NOT NULL DEFAULT '',
  alias_value   text NOT NULL CHECK (alias_value <> ''),
  is_main       boolean NOT NULL DEFAULT false,
  retired_at    timestamptz,                    -- old Linear key after a team move: still resolves, no longer unique
  source        text NOT NULL,                  -- canonicalizer@version, or 'import'
  first_seen_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (ref_id, system_id) REFERENCES external_ref(entity_id, system_id),   -- an alias belongs to its ref's system
  FOREIGN KEY (system_id, alias_type) REFERENCES alias_type(system_id, name));

-- An active alias is unique per (system, type, scope, value). Kind is deliberately not part of it
-- (GitHub shares the number space of issues and PRs). Retired aliases free the slot and still resolve.
CREATE UNIQUE INDEX alias_active_uq ON external_ref_alias (system_id, alias_type, scope_key, alias_value) WHERE retired_at IS NULL;
CREATE UNIQUE INDEX alias_one_main  ON external_ref_alias (ref_id) WHERE is_main AND retired_at IS NULL;

CREATE FUNCTION resolve_ref(p_system text, p_type text, p_scope text, p_value text) RETURNS bigint
LANGUAGE sql STABLE SET search_path = tracker, pg_catalog AS $$
  SELECT ref_id FROM external_ref_alias
   WHERE system_id = p_system AND alias_type = p_type AND scope_key = p_scope AND alias_value = p_value
   ORDER BY (retired_at IS NULL) DESC, retired_at DESC LIMIT 1 $$;

-- value_pattern is enforced by the database as well as by lead.py.
CREATE FUNCTION alias_value_check() RETURNS trigger LANGUAGE plpgsql SET search_path = tracker, pg_catalog AS $$
DECLARE pat text;
BEGIN
  SELECT value_pattern INTO pat FROM alias_type WHERE system_id = NEW.system_id AND name = NEW.alias_type;
  IF pat IS NOT NULL AND NEW.alias_value !~ pat THEN
    RAISE EXCEPTION 'alias value for %.% does not match its pattern', NEW.system_id, NEW.alias_type
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER alias_value_check BEFORE INSERT OR UPDATE OF alias_value, alias_type ON external_ref_alias
  FOR EACH ROW EXECUTE FUNCTION alias_value_check();

-- Snapshot allow-list: a snapshot column that ref_kind.snapshot_fields does not list must stay NULL.
-- (Mail subject lines carry customer names, Slack text is never stored: privacy by data, enforced here.)
CREATE FUNCTION snapshot_allowlist_check() RETURNS trigger LANGUAGE plpgsql SET search_path = tracker, pg_catalog AS $$
DECLARE allowed text[];
BEGIN
  SELECT snapshot_fields INTO allowed FROM ref_kind WHERE system_id = NEW.system_id AND kind = NEW.kind;
  IF (NEW.snap_title       IS NOT NULL AND NOT 'title'       = ANY (allowed))
  OR (NEW.snap_status      IS NOT NULL AND NOT 'status'      = ANY (allowed))
  OR (NEW.snap_occurred_at IS NOT NULL AND NOT 'occurred_at' = ANY (allowed))
  OR (NEW.snap_summary     IS NOT NULL AND NOT 'summary'     = ANY (allowed)) THEN
    RAISE EXCEPTION 'snapshot field not allowed for %.%', NEW.system_id, NEW.kind
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER snapshot_allowlist BEFORE INSERT OR UPDATE ON external_ref
  FOR EACH ROW EXECUTE FUNCTION snapshot_allowlist_check();

-- ===== seed: launch set. No mail rows (work email is out of scope for now). ============
INSERT INTO system (id, name, base_url, canonicalizer) VALUES
  ('linear', 'Linear',      'https://linear.app',                      'linear'),
  ('slack',  'Slack',       'https://trustedpartnerstalk.slack.com',   'slack'),
  ('github', 'GitHub',      'https://github.com',                      'github'),
  ('local',  'Local files', NULL,                                      'local');

INSERT INTO alias_type (system_id, name, scope_fields, value_pattern, description) VALUES
  ('linear', 'uuid',      '{}',                  '^[0-9a-f-]{36}$',          'immutable issue id'),
  ('linear', 'key',       '{workspace}',         '^[A-Z][A-Z0-9]*-[0-9]+$',  'ENG-12; changes when an issue moves team'),
  ('slack',  'ts',        '{workspace,channel}', '^[0-9]+\.[0-9]+$',         'message ts; unique only within a channel'),
  ('slack',  'permalink', '{}',                  NULL,                       NULL),
  ('github', 'number',    '{repo}',              '^[0-9]+$',                 'shared by issues and PRs inside one repo'),
  ('github', 'node_id',   '{}',                  NULL,                       'global GraphQL node id'),
  ('local',  'path',      '{host}',              NULL,                       'file path on a host');

INSERT INTO ref_kind (system_id, kind, main_alias_type, url_template, snapshot_fields) VALUES
  ('linear', 'issue',  'uuid',    'https://linear.app/{workspace}/issue/{key}', '{title,status,occurred_at,summary}'),
  ('slack',  'thread', 'ts',      NULL,                                         '{occurred_at,summary}'),
  ('github', 'pr',     'node_id', 'https://github.com/{repo}/pull/{number}',    '{title,status,occurred_at}'),
  ('local',  'design', 'path',    NULL,                                         '{title}');
