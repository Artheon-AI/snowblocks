-- The blocks of a workspace, how each member arranged them, and the history of both and of
-- the name of the workspace.
--
-- A workspace counts its changes in `workspaces.sync_position`, and that lets a client go on
-- from a list it already has:
--
--   A list read at position P contains exactly the changes numbered 1 to P.
--
-- A sequence cannot promise that. A write that takes 1 may commit after one that takes 2, and
-- whoever reads in between never learns about 1. So a write locks its workspace before it
-- takes the next position, and holds it until it commits. Positions then follow the order of
-- commits, a write that fails gives its position back, and a gap always means a missed change.
-- Only the turn in src/platform/turn.rs does this, see
-- docs/adr/0005-database-access-and-writes.md.
--
-- A later migration that changes blocks, layouts or names has to do the same: lock the
-- workspace, take positions and write to `changes`. Otherwise no open page ever learns of it.

CREATE TABLE blocks (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    -- The position of the change that added it, which gives the list its order, and of the one
    -- that last wrote it.
    added_at bigint NOT NULL,
    version bigint NOT NULL,
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    destination text NOT NULL CHECK (destination ~ '^https?://'),
    paint text NOT NULL,
    glyph text,
    UNIQUE (workspace_id, added_at)
);

-- One member's own arrangement. It is what they last asked for, not what the rail shows. It
-- can name blocks that were removed since and lack ones that were added, so that adding or
-- removing a block rewrites nobody's layout. The client fits it to the blocks that are there.
CREATE TABLE layouts (
    -- Leaving deletes it, and whoever comes back starts without one.
    membership_id uuid PRIMARY KEY REFERENCES memberships (id) ON DELETE CASCADE,
    -- The position of the change that last wrote it. Without a row it is 0.
    version bigint NOT NULL,
    entries jsonb NOT NULL,
    -- The operation that last changed each block's place or each folder.
    changed jsonb NOT NULL
);

-- One row for each committed operation, written together with its effect. It is what other
-- clients are told, the answer to a retry, and what a person saw when they edited an older
-- version. So nothing is ever deleted from it. People make these changes by hand, and a row
-- is about as large as the block it describes.
CREATE TABLE changes (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    position bigint NOT NULL,
    -- Names this one change. When an operator puts back an older copy of the database, other
    -- changes take the positions that the lost ones had. A client says which marks it relies
    -- on, and so finds out that its history is gone. A mark is drawn and not derived, so it
    -- says nothing about a change that is not the reader's to see. Nobody has to renew
    -- anything after a restore, see docs/restore.md.
    mark uuid NOT NULL DEFAULT gen_random_uuid(),
    operation_id text NOT NULL,
    account_id uuid NOT NULL REFERENCES accounts,
    request jsonb NOT NULL,
    -- One of these: the block as the change left it, the ID of a block that was removed, the
    -- membership whose layout it was, or the new name of the workspace. What that layout
    -- holds is only in `layouts`.
    block jsonb,
    removed uuid,
    arranged uuid,
    named text,
    PRIMARY KEY (workspace_id, position),
    UNIQUE (workspace_id, operation_id),
    CHECK (num_nonnulls(block, removed, arranged, named) = 1)
);
-- Everyone's layouts take positions, but a reader is told only about their own. These find
-- the changes for one reader without passing over all the others.
CREATE INDEX changes_for_everyone ON changes (workspace_id, position) WHERE arranged IS NULL;
CREATE INDEX changes_to_layouts ON changes (arranged, position) WHERE arranged IS NOT NULL;

-- Lists and changes describe a block in the same way.
CREATE FUNCTION block_record(b blocks) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object('block_id', b.id, 'version', b.version, 'name', b.name,
        'destination', b.destination, 'paint', b.paint, 'glyph', b.glyph)
$$;

-- The mark at a position. Position 0 is the workspace with nothing in it, which is the same
-- in every history.
CREATE FUNCTION mark_at(workspace uuid, at bigint) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN at = 0 THEN workspace::text ELSE (
        SELECT c.mark::text FROM changes c WHERE c.workspace_id = workspace AND c.position = at
    ) END
$$;

-- Whether all the points that a client has seen are in this history. `version` may not be
-- after the last of them, so that it means here what it meant there.
CREATE FUNCTION holds(workspace uuid, seen jsonb, version bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT coalesce(bool_and(coalesce(mark_at(workspace, s.position) = s.mark, false)), true)
        AND coalesce(max(s.position), 0) >= version
    FROM jsonb_to_recordset(seen) AS s(position bigint, mark text)
$$;
