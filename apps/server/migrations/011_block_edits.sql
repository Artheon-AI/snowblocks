-- Edit and remove blocks. Every write to a workspace's blocks goes through
-- change_block, in the order that 010_blocks.sql describes.

-- A change either left a block behind or removed one. A client that missed a
-- removal finds it in the history like any other change.
ALTER TABLE changes ALTER COLUMN block DROP NOT NULL;
ALTER TABLE changes ADD COLUMN removed uuid;
ALTER TABLE changes ADD CHECK (num_nonnulls(block, removed) = 1);

DROP FUNCTION record_change;
CREATE FUNCTION record_change(workspace uuid, author uuid, next_position bigint, operation text,
                              requested jsonb, block jsonb, removed uuid DEFAULT NULL)
RETURNS changes LANGUAGE plpgsql AS $$
DECLARE
    recorded changes;
BEGIN
    UPDATE workspaces w SET sync_position = next_position WHERE w.id = workspace;
    INSERT INTO changes
    VALUES (workspace, next_position, operation, author, requested, block, removed)
    RETURNING * INTO recorded;
    RETURN recorded;
END
$$;

-- Whether an edit prepared against an earlier version would overwrite something
-- the person has not seen. Against the saved version nothing can be unseen.
-- Otherwise the history holds the block as they saw it. A field that only one
-- side changed is no conflict, and neither is the same new value. A version this
-- block never had says nothing about what they saw, so it always conflicts.
CREATE FUNCTION edit_conflicts(saved blocks, seen_version bigint, fields jsonb) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT saved.version <> seen_version AND coalesce((
        SELECT bool_or(block_record(saved)->f.key IS DISTINCT FROM seen.block->f.key
            AND block_record(saved)->f.key IS DISTINCT FROM f.value)
        FROM changes seen, jsonb_each(fields) f
        WHERE seen.workspace_id = saved.workspace_id
          AND seen.position = seen_version AND seen.block->>'block_id' = saved.id::text
    ), true)
$$;

-- A request holds one of 'add', 'edit' and 'remove'. The last two name a block
-- and the version of it that the person saw.
DROP FUNCTION add_block;
CREATE FUNCTION change_block(token bytea, intended_instance text, intended_account text,
                             intended_workspace text, intended_membership text,
                             operation text, requested jsonb)
RETURNS TABLE (outcome text, change_position bigint, block text, removed text)
LANGUAGE plpgsql AS $$
DECLARE
    turn record;
    target jsonb := coalesce(requested->'edit', requested->'remove');
    fields jsonb := requested->'edit'->'set';
    saved blocks;
    change changes;
BEGIN
    SELECT * INTO turn FROM begin_change(token, intended_instance, intended_account,
        intended_workspace, intended_membership, operation, requested);
    outcome := turn.outcome;
    change := turn.earlier;
    IF outcome = 'new' AND target IS NOT NULL THEN
        SELECT * INTO saved FROM blocks b
        WHERE b.workspace_id = turn.workspace AND b.id::text = target->>'block_id';
        IF NOT FOUND THEN
            outcome := 'missing';
        ELSIF (fields IS NULL AND saved.version <> (target->>'version')::bigint)
            OR (fields IS NOT NULL
                AND edit_conflicts(saved, (target->>'version')::bigint, fields)) THEN
            outcome := 'changed';
        END IF;
    END IF;

    IF outcome = 'new' THEN
        IF target IS NULL THEN
            INSERT INTO blocks (workspace_id, added_at, version, name, destination, paint, glyph)
            SELECT turn.workspace, turn.next_position, turn.next_position,
                   r.name, r.destination, r.paint, r.glyph
            FROM jsonb_to_record(requested->'add')
                AS r(name text, destination text, paint text, glyph text)
            RETURNING * INTO saved;
        ELSIF fields IS NULL THEN
            DELETE FROM blocks b WHERE b.id = saved.id;
        ELSE
            UPDATE blocks b SET version = turn.next_position,
                name = r.name, destination = r.destination, paint = r.paint, glyph = r.glyph
            FROM jsonb_to_record(block_record(saved) || fields)
                AS r(name text, destination text, paint text, glyph text)
            WHERE b.id = saved.id
            RETURNING b.* INTO saved;
        END IF;
        change := CASE WHEN requested ? 'remove'
            THEN record_change(turn.workspace, turn.author, turn.next_position,
                operation, requested, NULL, saved.id)
            ELSE record_change(turn.workspace, turn.author, turn.next_position,
                operation, requested, block_record(saved))
        END;
        outcome := 'ok';
    END IF;
    IF outcome = 'ok' THEN
        change_position := change.position;
        block := change.block::text;
        removed := change.removed::text;
    END IF;
    RETURN NEXT;
END
$$;
