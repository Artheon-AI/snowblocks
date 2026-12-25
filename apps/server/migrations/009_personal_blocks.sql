-- A block belongs to the workspace, or to one member who added it only for themselves. To everyone
-- else that one does not exist, also not to the Owner. docs/adr/0009-personal-blocks.md says why it
-- works like this.
--
-- Leaving deletes a member's own blocks, and no position is taken for it: whoever could have heard
-- of them has no access any more.
ALTER TABLE blocks ADD COLUMN membership_id uuid REFERENCES memberships (id) ON DELETE CASCADE;
CREATE INDEX blocks_of_members ON blocks (membership_id) WHERE membership_id IS NOT NULL;

CREATE OR REPLACE FUNCTION block_record(b blocks) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object('block_id', b.id, 'version', b.version, 'name', b.name,
        'destination', b.destination, 'app', b.app, 'paint', b.paint, 'glyph', b.glyph,
        'personal', b.membership_id IS NOT NULL)
$$;

-- The history is never deleted, so it says only that something about one of a member's own blocks
-- changed, and which of them. What it is now is only in `blocks`, and only that member is told. Its
-- name, its address and its app may be in no column here, and nothing they could be guessed from,
-- such as a digest of them.
ALTER TABLE changes ADD COLUMN personal uuid;
ALTER TABLE changes ADD COLUMN personal_block uuid;
ALTER TABLE changes DROP CONSTRAINT changes_check;
ALTER TABLE changes ADD CONSTRAINT changes_check
    CHECK (num_nonnulls(block, removed, arranged, named, personal) = 1);
ALTER TABLE changes ADD CONSTRAINT changes_personal_check
    CHECK ((personal IS NULL) = (personal_block IS NULL));
-- Whatever a later change to the server does, it cannot tell everyone such a block.
ALTER TABLE changes ADD CONSTRAINT changes_block_check
    CHECK (block->>'personal' IS DISTINCT FROM 'true');

DROP INDEX changes_for_everyone;
CREATE INDEX changes_for_everyone ON changes (workspace_id, position)
    WHERE arranged IS NULL AND personal IS NULL;
CREATE INDEX changes_to_personal_blocks ON changes (personal, position) WHERE personal IS NOT NULL;

-- Only its member is woken.
DROP TRIGGER announce ON changes;
DROP TRIGGER announce_own ON changes;
CREATE TRIGGER announce AFTER INSERT ON changes
    FOR EACH ROW WHEN (NEW.arranged IS NULL AND NEW.personal IS NULL)
    EXECUTE FUNCTION announce('workspace_id');
CREATE TRIGGER announce_own AFTER INSERT ON changes
    FOR EACH ROW WHEN (NEW.arranged IS NOT NULL OR NEW.personal IS NOT NULL)
    EXECUTE FUNCTION announce('account_id');
