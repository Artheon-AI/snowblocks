-- One member's own arrangement of the blocks in a workspace.
--
-- What is stored is what the member last asked for, not what the rail shows. It
-- can name blocks that were removed since and lack ones that were added, so that
-- adding or removing a block rewrites nobody's layout. The client fits it to the
-- installed blocks, in one place, see `fitted` in its `layout.ts`.
--
-- It belongs to the membership. Leaving deletes it, and rejoining starts without.
CREATE TABLE layouts (
    membership_id uuid PRIMARY KEY REFERENCES memberships (id) ON DELETE CASCADE,
    -- The position of the change that last wrote it. Without a row it is 0.
    version bigint NOT NULL,
    entries jsonb NOT NULL,
    -- The operation that last changed each block's place or each folder.
    changed jsonb NOT NULL
);

-- A layout takes positions in the workspace's one order, so that a list, the
-- layout beside it and their position describe one moment. Its change says only
-- whose layout it was. What it holds is kept in `layouts` alone, and goes with it.
ALTER TABLE changes ADD COLUMN arranged uuid;
ALTER TABLE changes DROP CONSTRAINT changes_check;
ALTER TABLE changes ADD CHECK (num_nonnulls(block, removed, arranged) = 1);

-- Nobody else is woken for it. They learn that a position passed with the next
-- change that is theirs to see, or when their quiet wait is over.
DROP TRIGGER announce ON changes;
CREATE TRIGGER announce AFTER INSERT ON changes
    FOR EACH ROW WHEN (NEW.arranged IS NULL) EXECUTE FUNCTION announce('workspace_id');
CREATE TRIGGER announce_own AFTER INSERT ON changes
    FOR EACH ROW WHEN (NEW.arranged IS NOT NULL) EXECUTE FUNCTION announce('account_id');

DROP FUNCTION record_change;
CREATE FUNCTION record_change(workspace uuid, author uuid, next_position bigint, operation text,
                              requested jsonb, block jsonb, removed uuid DEFAULT NULL,
                              arranged uuid DEFAULT NULL)
RETURNS changes LANGUAGE plpgsql AS $$
DECLARE
    recorded changes;
BEGIN
    UPDATE workspaces w SET sync_position = next_position WHERE w.id = workspace;
    INSERT INTO changes
    VALUES (workspace, next_position, operation, author, requested, block, removed, arranged)
    RETURNING * INTO recorded;
    RETURN recorded;
END
$$;

-- As in 010_blocks.sql. A member's own changes need no other role than the one
-- they have, and are recorded for the membership they were made with.
DROP FUNCTION begin_change;
CREATE FUNCTION begin_change(token bytea, intended_instance text, intended_account text,
                             intended_workspace text, intended_membership text,
                             operation text, requested jsonb, own boolean DEFAULT false,
                             OUT outcome text, OUT workspace uuid, OUT author uuid,
                             OUT member uuid, OUT next_position bigint, OUT earlier changes)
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
    SELECT m.role, m.account_id, m.id INTO authority, author, member
    FROM memberships m WHERE m.id = actor.membership_id FOR SHARE;
    IF NOT FOUND OR NOT (own OR authority IN ('owner', 'admin')) THEN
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

-- Save the whole layout, if it was made from the one that is saved now. A request
-- that was on its way while another device saved something is refused, whatever it
-- says. The client then makes the same change to the newer layout.
CREATE FUNCTION arrange(token bytea, intended_instance text, intended_account text,
                        intended_workspace text, intended_membership text,
                        operation text, requested jsonb)
RETURNS TABLE (outcome text, change_position bigint, layout_version bigint,
               entries text, changed text)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
    turn record;
    saved layouts;
    change changes;
    -- Enough to recognise a retry, without keeping what it said.
    digest jsonb := to_jsonb(encode(
        sha256(convert_to(intended_membership || requested::text, 'UTF8')), 'hex'));
BEGIN
    SELECT * INTO turn FROM begin_change(token, intended_instance, intended_account,
        intended_workspace, intended_membership, operation, digest, own => true);
    outcome := turn.outcome;
    change := turn.earlier;
    SELECT * INTO saved FROM layouts l WHERE l.membership_id = turn.member;
    IF outcome = 'new' AND coalesce(saved.version, 0) <> (requested->>'version')::bigint THEN
        outcome := 'changed';
    ELSIF outcome = 'new' THEN
        INSERT INTO layouts VALUES (turn.member, turn.next_position,
            requested->'entries', requested->'changed')
        ON CONFLICT (membership_id) DO UPDATE SET version = excluded.version,
            entries = excluded.entries, changed = excluded.changed
        RETURNING * INTO saved;
        change := record_change(turn.workspace, turn.author, turn.next_position,
            operation, digest, NULL, arranged => turn.member);
        outcome := 'ok';
    END IF;
    IF outcome = 'ok' THEN
        change_position := change.position;
        layout_version := saved.version;
        entries := saved.entries::text;
        changed := saved.changed::text;
    END IF;
    RETURN NEXT;
END
$$;
