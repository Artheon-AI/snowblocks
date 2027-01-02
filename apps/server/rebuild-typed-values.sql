-- Run with psql. A concurrent save must never be replaced with an older copy.
BEGIN;
LOCK TABLE record_fields,companies,contacts,deals IN SHARE ROW EXCLUSIVE MODE;
CREATE TEMP TABLE repaired(workspace_id uuid, kind text, record_id uuid) ON COMMIT DROP;
DO $$
DECLARE projection record;
BEGIN
    FOR projection IN SELECT * FROM typed_projections() LOOP
        EXECUTE 'WITH changed AS (' || projection.statement ||
            ' RETURNING t.workspace_id,t.id)
             INSERT INTO repaired SELECT workspace_id,$2,id FROM changed'
            USING projection.workspace_id, projection.kind;
    END LOOP;
END $$;
SELECT workspace_id,kind,record_id FROM repaired ORDER BY workspace_id,kind,record_id;
COMMIT;
