-- What a client is told belongs together, and counts only for whom it is about.

-- As in 016_histories.sql, except for a repeated operation. Its layout is the newest one,
-- so its position and mark are those of the change that saved that one. A client compares
-- the version it was told with the points it relies on. With the older point, a layout
-- made from the newer version looked as if it came from another history.
CREATE OR REPLACE FUNCTION arrange(token bytea, intended_instance text, intended_account text,
                        intended_workspace text, intended_membership text,
                        operation text, requested jsonb, seen jsonb)
RETURNS TABLE (outcome text, change_position bigint, mark text, layout_version bigint,
               entries text, changed text)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
    turn record;
    saved layouts;
    -- Enough to recognise a retry, without keeping what it said.
    digest jsonb := to_jsonb(encode(
        sha256(convert_to(intended_membership || requested::text, 'UTF8')), 'hex'));
BEGIN
    SELECT * INTO turn FROM begin_change(token, intended_instance, intended_account,
        intended_workspace, intended_membership, operation, digest,
        seen, (requested->>'version')::bigint, own => true);
    outcome := turn.outcome;
    SELECT * INTO saved FROM layouts l WHERE l.membership_id = turn.member;
    IF outcome = 'new' AND coalesce(saved.version, 0) <> (requested->>'version')::bigint THEN
        outcome := 'changed';
    ELSIF outcome = 'new' THEN
        INSERT INTO layouts VALUES (turn.member, turn.next_position,
            requested->'entries', requested->'changed')
        ON CONFLICT (membership_id) DO UPDATE SET version = excluded.version,
            entries = excluded.entries, changed = excluded.changed
        RETURNING * INTO saved;
        PERFORM record_change(turn.workspace, turn.author, turn.next_position,
            operation, digest, NULL, arranged => turn.member);
        outcome := 'ok';
    END IF;
    IF outcome = 'ok' THEN
        change_position := saved.version;
        mark := mark_at(turn.workspace, saved.version);
        layout_version := saved.version;
        entries := saved.entries::text;
        changed := saved.changed::text;
    END IF;
    RETURN NEXT;
END
$$;

-- Other members' layouts take positions, but a reader is never told about them. These
-- find the changes that a reader is told about without passing over all the others, see
-- `changes` in `blocks.rs`.
CREATE INDEX changes_to_blocks ON changes (workspace_id, position) WHERE arranged IS NULL;
CREATE INDEX changes_to_layouts ON changes (arranged, position) WHERE arranged IS NOT NULL;
