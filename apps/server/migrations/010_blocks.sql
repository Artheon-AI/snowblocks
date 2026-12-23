-- Ordered shared changes. A workspace's position counts its committed changes,
-- and this is what lets a client continue from a list it already has:
--
--   A list read at position P contains exactly the changes numbered 1 to P.
--
-- A sequence cannot promise that. A write that takes 1 may commit after a write
-- that takes 2. A client that reads the list in between sees only 2, continues
-- from there and never learns about 1. An aborted write leaves the same hole
-- for good.
--
-- So a write locks its workspace row before it takes the next position and
-- holds the lock until it commits. Positions then follow commit order, an
-- aborted write gives its position back, and a gap always means a missed change.
-- Read the position and the records in one statement, which sees one moment.
-- Writes to one workspace wait for each other. Reads and other workspaces don't.
ALTER TABLE workspaces ADD COLUMN sync_position bigint NOT NULL DEFAULT 0;

CREATE TABLE blocks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    -- Positions of the change that added this block and of the one that last
    -- wrote it. Installation order follows the first. The second is its version.
    added_at bigint NOT NULL,
    version bigint NOT NULL,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    destination text NOT NULL CHECK (destination ~ '^https?://'),
    paint text NOT NULL,
    glyph text,
    UNIQUE (workspace_id, added_at)
);

-- One row per committed operation, written with its effect. It is the ordered
-- change for other clients and the answer to a retry whose reply was lost.
CREATE TABLE changes (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    position bigint NOT NULL,
    operation_id text NOT NULL,
    account_id uuid NOT NULL REFERENCES accounts,
    request jsonb NOT NULL,
    -- The block as this change left it.
    block jsonb NOT NULL,
    PRIMARY KEY (workspace_id, position),
    UNIQUE (workspace_id, operation_id)
);

-- Lists and changes describe a block in the same way.
CREATE FUNCTION block_record(b blocks) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object('block_id', b.id, 'version', b.version, 'name', b.name,
        'destination', b.destination, 'paint', b.paint, 'glyph', b.glyph)
$$;

-- Every shared write starts here. It takes the workspace's turn, then checks
-- the session and role again, since an earlier write may have ended them.
-- 'new' leaves the caller to make its change and record it at next_position.
-- 'ok' means this operation already committed, with its outcome in earlier.
CREATE FUNCTION begin_change(token bytea, intended_instance text, intended_account text,
                             intended_workspace text, intended_membership text,
                             operation text, requested jsonb,
                             OUT outcome text, OUT workspace uuid, OUT author uuid,
                             OUT next_position bigint, OUT earlier changes)
LANGUAGE plpgsql AS $$
DECLARE
    actor record;
    authority text;
BEGIN
    SELECT * INTO actor FROM active_membership(
        token, intended_instance, intended_account, intended_workspace, intended_membership);
    IF NOT FOUND THEN
        outcome := 'unauthorized';
        RETURN;
    ELSIF actor.membership_id IS NULL THEN
        outcome := 'forbidden';
        RETURN;
    END IF;

    SELECT w.id, w.sync_position + 1 INTO workspace, next_position
    FROM workspaces w WHERE w.id = actor.workspace_id FOR NO KEY UPDATE;
    PERFORM FROM sessions s
    WHERE s.id = actor.session_id AND s.expires_at > clock_timestamp() FOR SHARE;
    IF NOT FOUND THEN
        outcome := 'unauthorized';
        RETURN;
    END IF;
    SELECT m.role, m.account_id INTO authority, author
    FROM memberships m WHERE m.id = actor.membership_id FOR SHARE;
    IF NOT FOUND OR authority NOT IN ('owner', 'admin') THEN
        outcome := 'forbidden';
        RETURN;
    END IF;

    SELECT * INTO earlier FROM changes c
    WHERE c.workspace_id = workspace AND c.operation_id = operation;
    outcome := CASE
        WHEN NOT FOUND THEN 'new'
        WHEN earlier.account_id = author AND earlier.request = requested THEN 'ok'
        ELSE 'reused'
    END;
END
$$;

-- Number a change and record it. Only call this after begin_change said 'new',
-- in the same transaction as the change itself.
CREATE FUNCTION record_change(workspace uuid, author uuid, next_position bigint,
                              operation text, requested jsonb, block jsonb)
RETURNS changes LANGUAGE plpgsql AS $$
DECLARE
    recorded changes;
BEGIN
    UPDATE workspaces w SET sync_position = next_position WHERE w.id = workspace;
    INSERT INTO changes VALUES (workspace, next_position, operation, author, requested, block)
    RETURNING * INTO recorded;
    RETURN recorded;
END
$$;

CREATE FUNCTION add_block(token bytea, intended_instance text, intended_account text,
                          intended_workspace text, intended_membership text,
                          operation text, requested jsonb)
RETURNS TABLE (outcome text, change_position bigint, block text)
LANGUAGE plpgsql AS $$
DECLARE
    turn record;
    added blocks;
    change changes;
BEGIN
    SELECT * INTO turn FROM begin_change(token, intended_instance, intended_account,
        intended_workspace, intended_membership, operation, requested);
    outcome := turn.outcome;
    change := turn.earlier;
    IF outcome = 'new' THEN
        INSERT INTO blocks (workspace_id, added_at, version, name, destination, paint, glyph)
        SELECT turn.workspace, turn.next_position, turn.next_position,
               r.name, r.destination, r.paint, r.glyph
        FROM jsonb_to_record(requested->'add')
            AS r(name text, destination text, paint text, glyph text)
        RETURNING * INTO added;
        change := record_change(turn.workspace, turn.author, turn.next_position,
            operation, requested, block_record(added));
        outcome := 'ok';
    END IF;
    IF outcome = 'ok' THEN
        change_position := change.position;
        block := change.block::text;
    END IF;
    RETURN NEXT;
END
$$;
