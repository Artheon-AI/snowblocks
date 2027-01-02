-- A field keeps its key through a rename, deletion and undo. Even after an
-- erase, a script that knows its key must never write to another field.
ALTER TABLE record_fields
    ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid(),
    ADD COLUMN ask boolean NOT NULL DEFAULT false,
    ADD COLUMN removed_at timestamptz,
    ADD COLUMN removed_by uuid,
    ADD UNIQUE (workspace_id, id),
    ADD UNIQUE (workspace_id, key),
    DROP CONSTRAINT record_fields_type_check,
    ADD CONSTRAINT record_fields_type_check CHECK (type IN
        ('text','number','money','date','choice','several','yes_no','link','person','rating'));

CREATE TABLE record_field_keys (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    key text COLLATE "C" NOT NULL,
    PRIMARY KEY (workspace_id, key)
);
INSERT INTO record_field_keys SELECT workspace_id, key FROM record_fields;

-- What changed about the shape beside options and the records themselves.
ALTER TABLE record_changes ADD COLUMN shape jsonb;
CREATE INDEX record_changes_of_shape ON record_changes (workspace_id, revision)
    WHERE shape IS NOT NULL;

-- The same signal tells an open page to read its fields and options again.
ALTER FUNCTION record_news(uuid, bigint, jsonb, text[]) RENAME TO news_before_fields;
CREATE FUNCTION record_news(workspace uuid, since bigint, seen jsonb, kinds text[])
RETURNS TABLE (revision bigint, mark text, known boolean, changed jsonb, many text[],
    arranged text[], options boolean, steps uuid[])
LANGUAGE sql STABLE AS $$
    SELECT n.revision, n.mark, n.known, n.changed, n.many, n.arranged,
        n.options OR (coalesce(n.known, false) AND EXISTS (
            SELECT FROM record_changes c WHERE c.workspace_id = workspace
                AND c.revision > since AND c.shape IS NOT NULL)), n.steps
    FROM news_before_fields(workspace, since, seen, kinds) n
$$;
-- What stayed when an undo changed a field or an option.
CREATE OR REPLACE FUNCTION stayed_of(workspace uuid, wanted bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN u.shape IS NOT NULL OR u.options IS NOT NULL OR EXISTS (SELECT FROM changed_records r
            WHERE r.workspace_id = workspace AND r.revision = u.revision) THEN 'some' ELSE 'all' END
    FROM record_changes u
    WHERE u.workspace_id = workspace AND u.undoes = wanted AND in_force(workspace, u.revision)
        AND (EXISTS (SELECT FROM changed_records r JOIN record_undo_kept k
                ON k.workspace_id = workspace AND k.run = u.run AND k.record_id = r.record_id
                    AND wanted = ANY(k.changes)
                WHERE r.workspace_id = workspace AND r.revision = wanted)
            OR EXISTS (SELECT FROM record_undo_kept k WHERE k.workspace_id = workspace
                AND k.run = u.run AND k.kind IN ('field', 'option') AND wanted = ANY(k.changes)))
$$;

-- In a run each choice stands on its own. Include fields in the trash,
-- since someone can restore them while the run still stands.
ALTER FUNCTION run_values(uuid, uuid[], uuid[], bigint, jsonb) RENAME TO run_with_rules;
CREATE FUNCTION run_values(workspace uuid, runs uuid[], these uuid[], since bigint, rules jsonb)
RETURNS TABLE (run uuid, kind text, record_id uuid, what text, field text, parts jsonb,
    came bigint[], at timestamptz, stands boolean, hidden boolean) LANGUAGE sql STABLE AS $$
    SELECT * FROM run_with_rules(workspace, runs, these, since, rules || coalesce((
        SELECT jsonb_agg(jsonb_build_object('kind', f.kind, 'field', f.key, 'many', true,
            'always', false))
        FROM record_fields f WHERE f.workspace_id = workspace AND f.type = 'several'
    ), '[]'::jsonb))
$$;
