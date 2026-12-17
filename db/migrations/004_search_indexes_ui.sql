-- 004 full-text search, secondary indexes, and the ui schema (dashboard-owned state).
-- Forward-only, one transaction, no BEGIN/COMMIT. Design: plan sections 8.9, 9.4, 12.
SET LOCAL search_path = tracker, pg_catalog;

-- ===== full-text search ==============================================================
-- 'simple' configuration: English and Hebrew both appear, so no language stemming. [A: not benchmarked]
ALTER TABLE work_item    ADD COLUMN fts tsvector GENERATED ALWAYS AS (to_tsvector('simple', key || ' ' || title)) STORED;
ALTER TABLE external_ref ADD COLUMN fts tsvector GENERATED ALWAYS AS (
  to_tsvector('simple', coalesce(snap_title, '') || ' ' || coalesce(snap_summary, '') || ' ' || main_id)) STORED;
ALTER TABLE note         ADD COLUMN fts tsvector GENERATED ALWAYS AS (to_tsvector('simple', body)) STORED;
CREATE INDEX work_item_fts    ON work_item    USING gin (fts);
CREATE INDEX external_ref_fts ON external_ref USING gin (fts);
CREATE INDEX note_fts         ON note         USING gin (fts);

-- Latest version of each note section.
CREATE VIEW v_note_current WITH (security_invoker = true) AS
  SELECT DISTINCT ON (work_item_id, section) *
    FROM note ORDER BY work_item_id, section, version DESC;

-- search('pubsub dlq') over items, references and the current notes. websearch syntax: quotes, OR, -word.
CREATE FUNCTION search(p_query text, p_limit int DEFAULT 20)
RETURNS TABLE (hit_type text, entity_id bigint, label text, snippet text, rank real)
LANGUAGE sql STABLE SET search_path = tracker, pg_catalog AS $$
  WITH q AS (SELECT websearch_to_tsquery('simple', p_query) AS tsq)
  SELECT * FROM (
    SELECT 'work_item'::text, w.entity_id, w.key, w.title, ts_rank(w.fts, q.tsq)
      FROM work_item w, q WHERE w.fts @@ q.tsq
    UNION ALL
    SELECT 'external_ref', r.entity_id, r.system_id || '/' || r.kind || '/' || r.main_id,
           coalesce(r.snap_title, r.snap_summary, ''), ts_rank(r.fts, q.tsq)
      FROM external_ref r, q WHERE r.fts @@ q.tsq
    UNION ALL
    SELECT 'note', n.work_item_id, w.key || ' ' || n.section || ' v' || n.version,
           ts_headline('simple', n.body, q.tsq, 'MaxFragments=1, MaxWords=20, MinWords=8'), ts_rank(n.fts, q.tsq)
      FROM v_note_current n JOIN work_item w ON w.entity_id = n.work_item_id, q WHERE n.fts @@ q.tsq
  ) hits ORDER BY 5 DESC LIMIT least(greatest(p_limit, 1), 200) $$;

-- ===== secondary indexes =============================================================
CREATE INDEX work_item_status      ON work_item (status) WHERE status <> 'done';
CREATE INDEX work_item_pr_ref      ON work_item (pr_ref_id) WHERE pr_ref_id IS NOT NULL;
CREATE INDEX alias_by_ref          ON external_ref_alias (ref_id);
CREATE INDEX alias_lookup_any      ON external_ref_alias (system_id, alias_value);   -- "I only have a string"
CREATE INDEX link_to               ON link (to_id, relation)   WHERE status <> 'rejected';
CREATE INDEX link_from             ON link (from_id, relation) WHERE status <> 'rejected';
CREATE INDEX link_proposed         ON link (created_at)        WHERE status = 'proposed';
CREATE INDEX agent_run_by_item     ON agent_run (work_item_id, started_at DESC);
CREATE INDEX event_subject         ON event (subject_id, seq);
CREATE INDEX event_type_at         ON event (type, at);
CREATE INDEX note_by_item_section  ON note (work_item_id, section, version DESC);

GRANT SELECT ON v_note_current TO tracker_reader, tracker_writer;
GRANT EXECUTE ON FUNCTION search(text, int) TO tracker_reader, tracker_writer;

-- ===== ui schema: dashboard preferences and layouts =====================================
-- The dashboard (tracker_reader) may create and change objects here, and only here.
-- It has SELECT on tracker data and no write access to it.
CREATE SCHEMA ui;
GRANT USAGE, CREATE ON SCHEMA ui TO tracker_reader;

CREATE TABLE ui.kv (
  key        text PRIMARY KEY CHECK (key <> ''),
  value      jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT, INSERT, UPDATE, DELETE ON ui.kv TO tracker_reader;
