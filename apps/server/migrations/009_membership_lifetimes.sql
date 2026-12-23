-- One ID per stay in a workspace. Leaving deletes the row, so rejoining gets
-- a new ID and nothing addressed to the earlier membership applies again.
ALTER TABLE memberships ADD COLUMN id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid();

-- Match the intended workspace and membership on each operation. No row means
-- no session. A row without a role means no access to that workspace.
CREATE FUNCTION active_membership(token bytea, intended_instance text, intended_account text,
                                  intended_workspace text, intended_membership text)
RETURNS TABLE (session_id uuid, workspace_id uuid, membership_id uuid, role text)
LANGUAGE sql STABLE AS $$
    SELECT actor.id, m.workspace_id, m.id, m.role
    FROM active_session(token, intended_instance, intended_account) actor
    LEFT JOIN memberships m ON m.account_id = actor.account_id
        AND m.workspace_id::text = intended_workspace AND m.id::text = intended_membership
$$;

-- The roles one member may give another. Whoever can give a member no role
-- cannot remove them either, which protects the Owner from everyone.
CREATE FUNCTION assignable_roles(actor text, target text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE
        WHEN actor = 'owner' AND target <> 'owner' THEN ARRAY['admin', 'editor', 'viewer']
        WHEN actor = 'admin' AND target IN ('editor', 'viewer') THEN ARRAY['editor', 'viewer']
        ELSE ARRAY[]::text[]
    END
$$;

-- Give a member another role, or remove them when next_role is null.
CREATE FUNCTION manage_member(token bytea, intended_instance text, intended_account text,
                              intended_workspace text, intended_membership text,
                              target text, expected_role text, next_role text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    actor record;
    authority text;
    held text;
    allowed text[];
BEGIN
    SELECT * INTO actor FROM active_membership(
        token, intended_instance, intended_account, intended_workspace, intended_membership);
    IF NOT FOUND THEN
        RETURN 'unauthorized';
    ELSIF actor.membership_id IS NULL THEN
        RETURN 'forbidden';
    END IF;

    -- Decide one change to a team at a time. Read the session and both roles
    -- again after waiting, since an earlier change may have ended them.
    PERFORM FROM workspaces w WHERE w.id = actor.workspace_id FOR NO KEY UPDATE;
    PERFORM FROM sessions s
    WHERE s.id = actor.session_id AND s.expires_at > clock_timestamp() FOR SHARE;
    IF NOT FOUND THEN
        RETURN 'unauthorized';
    END IF;
    SELECT m.role INTO authority FROM memberships m WHERE m.id = actor.membership_id FOR SHARE;
    IF NOT FOUND OR authority NOT IN ('owner', 'admin') THEN
        RETURN 'forbidden';
    END IF;
    SELECT m.role INTO held FROM memberships m
    WHERE m.id::text = target AND m.workspace_id = actor.workspace_id FOR UPDATE;
    IF NOT FOUND THEN
        RETURN 'changed';
    END IF;

    allowed := assignable_roles(authority, held);
    IF cardinality(allowed) = 0 OR next_role <> ALL (allowed) THEN
        RETURN 'forbidden';
    ELSIF next_role IS NULL THEN
        DELETE FROM memberships m WHERE m.id::text = target;
    ELSIF held = next_role THEN
        -- A retry after a lost reply.
        RETURN 'ok';
    ELSIF held <> expected_role THEN
        RETURN 'changed';
    ELSE
        UPDATE memberships m SET role = next_role WHERE m.id::text = target;
    END IF;
    RETURN 'ok';
END
$$;

-- Return the creator's membership with the new workspace.
DROP FUNCTION create_workspace;
CREATE FUNCTION create_workspace(token bytea, intended_instance text, intended_account text,
                                 operation text, business text, setup boolean)
RETURNS TABLE (outcome text, workspace_id text, membership_id text, name text, role text)
LANGUAGE plpgsql AS $$
DECLARE
    creator uuid;
    administrator boolean;
    created uuid;
BEGIN
    SELECT a.id, a.instance_admin INTO creator, administrator
    FROM active_session(token, intended_instance, intended_account) actor
    JOIN accounts a ON a.id = actor.account_id
    JOIN sessions s ON s.id = actor.id
    FOR SHARE OF a, s;
    IF NOT FOUND THEN
        outcome := 'unauthorized';
    ELSIF NOT administrator THEN
        outcome := 'forbidden';
    ELSE
        INSERT INTO workspaces (created_by, creation_id, name, first_setup)
        SELECT creator, operation, business, setup
        WHERE setup = (NOT EXISTS (SELECT FROM workspaces))
        ON CONFLICT DO NOTHING
        RETURNING id INTO created;
        IF FOUND THEN
            INSERT INTO memberships (workspace_id, account_id, role)
            VALUES (created, creator, 'owner');
        END IF;

        -- A concurrent request may have won. Read its committed result only
        -- for the same intent and only while the creator is still a member.
        SELECT w.id::text, m.id::text, w.name, m.role INTO workspace_id, membership_id, name, role
        FROM workspaces w JOIN memberships m ON m.workspace_id = w.id
        WHERE w.creation_id = operation AND w.created_by = creator
          AND w.name = business AND w.first_setup = setup AND m.account_id = creator;
        outcome := CASE WHEN FOUND THEN 'ok' ELSE 'conflict' END;
    END IF;
    RETURN NEXT;
END
$$;
