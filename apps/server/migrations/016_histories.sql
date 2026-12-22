-- Which history a position belongs to.
--
-- An operator can put back an older copy of the database. Other changes then take the
-- positions that the lost ones had. A client from before has a position that looks
-- valid, and would keep what no longer exists or change a block it never saw.
--
-- So each change gets a random mark. A position with its mark names one change that
-- was committed, and with it everything before it: a copy that holds the change holds
-- those too, and no other history has that mark. A client says which such points it
-- relies on, and the server looks whether they are still there.
--
-- An ID for the whole history, renewed by a restore, would do the same until the first
-- operator who forgets to renew it. Here a restore has nothing to renew. A mark is
-- drawn and not derived, so one that belongs to another member's change says nothing
-- about it.
--
-- Nothing is deleted from `changes`. A client reads a limited number of them, see
-- `MOST_CHANGES` in `blocks.rs`, and beyond that a new list. The rows stay because they
-- also recognise a repeated operation, show what a person saw when they edited an
-- older version, and prove these marks. All of that would end with the row. People
-- make them by hand, and each is about as large as the block it describes.
ALTER TABLE changes ADD COLUMN mark uuid NOT NULL DEFAULT gen_random_uuid();

-- Position 0 is the same in every history: the workspace, with nothing in it.
CREATE FUNCTION mark_at(workspace uuid, at bigint) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN at = 0 THEN workspace::text ELSE (
        SELECT c.mark::text FROM changes c WHERE c.workspace_id = workspace AND c.position = at
    ) END
$$;

-- Whether all the points a client has seen are in this history, and `version` is not
-- after the last of them, so that it means here what it meant there.
CREATE FUNCTION holds(workspace uuid, seen jsonb, version bigint) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT coalesce(bool_and(coalesce(mark_at(workspace, s.position) = s.mark, false)), true)
        AND coalesce(max(s.position), 0) >= version
    FROM jsonb_to_recordset(seen) AS s(position bigint, mark text)
$$;

-- As in 015_layouts.sql. An operation that is new here has to be made from this
-- history, or it is 'restored'. One that is found did its work here before any copy
-- was made, whatever its client has seen since.
DROP FUNCTION begin_change;
CREATE FUNCTION begin_change(token bytea, intended_instance text, intended_account text,
                             intended_workspace text, intended_membership text,
                             operation text, requested jsonb, seen jsonb, version bigint,
                             own boolean DEFAULT false,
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
        WHEN NOT FOUND AND holds(workspace, seen, version) THEN 'new'
        WHEN NOT FOUND THEN 'restored'
        WHEN earlier.account_id = author AND earlier.request = requested THEN 'ok'
        ELSE 'reused'
    END;
END
$$;

DROP FUNCTION change_block;
CREATE FUNCTION change_block(token bytea, intended_instance text, intended_account text,
                             intended_workspace text, intended_membership text,
                             operation text, requested jsonb, seen jsonb)
RETURNS TABLE (outcome text, change_position bigint, mark text, block text, removed text)
LANGUAGE plpgsql AS $$
DECLARE
    turn record;
    target jsonb := coalesce(requested->'edit', requested->'remove');
    fields jsonb := requested->'edit'->'set';
    saved blocks;
    change changes;
BEGIN
    SELECT * INTO turn FROM begin_change(token, intended_instance, intended_account,
        intended_workspace, intended_membership, operation, requested,
        seen, coalesce((target->>'version')::bigint, 0));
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
        mark := change.mark::text;
        block := change.block::text;
        removed := change.removed::text;
    END IF;
    RETURN NEXT;
END
$$;

DROP FUNCTION arrange;
CREATE FUNCTION arrange(token bytea, intended_instance text, intended_account text,
                        intended_workspace text, intended_membership text,
                        operation text, requested jsonb, seen jsonb)
RETURNS TABLE (outcome text, change_position bigint, mark text, layout_version bigint,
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
        intended_workspace, intended_membership, operation, digest,
        seen, (requested->>'version')::bigint, own => true);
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
        mark := change.mark::text;
        layout_version := saved.version;
        entries := saved.entries::text;
        changed := saved.changed::text;
    END IF;
    RETURN NEXT;
END
$$;
