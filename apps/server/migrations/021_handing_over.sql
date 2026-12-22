-- Hand over a workspace, leave it or delete it.
--
-- One Owner. `memberships.owned_workspace` is unique, so there is never a second one, and
-- `workspaces.requires_owner` needs one at every commit, see 006_workspaces.sql. Whatever
-- the function below or anyone at the database gets wrong, PostgreSQL refuses to save it.

-- What was done, for a person who asks again because the answer got lost. After leaving or
-- deleting they have no membership that could tell them, so this belongs to the account and
-- outlives the workspace. It is only a digest: it recognises the same request, and says
-- neither which workspace it was about nor who else was there.
CREATE TABLE settled_requests (
    account_id uuid NOT NULL REFERENCES accounts,
    operation_id text NOT NULL,
    request bytea NOT NULL,
    settled_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (account_id, operation_id)
);

-- `act` is 'transfer', 'leave' or 'delete'. A transfer makes `target` the Owner, whose role
-- is still `expected_role`, and the Owner an Admin. All three wait for their turn like every
-- other change to a team, so each decides about what the one before it left.
CREATE FUNCTION hand_over(token bytea, intended_instance text, intended_account text,
                          intended_workspace text, intended_membership text, operation text,
                          act text, target text, expected_role text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    actor record;
    authority text;
    held text;
    person uuid;
    earlier bytea;
    asked bytea := sha256(convert_to(concat_ws('/', act, intended_workspace,
        intended_membership, target, expected_role), 'UTF8'));
BEGIN
    SELECT * INTO actor FROM active_membership(
        token, intended_instance, intended_account, intended_workspace, intended_membership);
    IF NOT FOUND THEN
        RETURN 'unauthorized';
    ELSIF act = 'delete' THEN
        PERFORM FROM workspaces w WHERE w.id = actor.workspace_id FOR UPDATE;
    ELSE
        PERFORM FROM workspaces w WHERE w.id = actor.workspace_id FOR NO KEY UPDATE;
    END IF;
    SELECT s.account_id INTO person FROM sessions s
    WHERE s.id = actor.session_id AND s.expires_at > clock_timestamp() FOR SHARE;
    IF NOT FOUND THEN
        RETURN 'unauthorized';
    END IF;

    -- Before anything about their access, which the first request may have ended.
    SELECT r.request INTO earlier FROM settled_requests r
    WHERE r.account_id = person AND r.operation_id = operation;
    IF FOUND THEN
        RETURN CASE WHEN earlier = asked THEN 'ok' ELSE 'reused' END;
    END IF;
    SELECT m.role INTO authority FROM memberships m WHERE m.id = actor.membership_id FOR UPDATE;
    IF NOT FOUND OR (act <> 'leave' AND authority <> 'owner') THEN
        RETURN 'forbidden';
    ELSIF act = 'transfer' THEN
        SELECT m.role INTO held FROM memberships m
        WHERE m.id::text = target AND m.workspace_id = actor.workspace_id
            AND m.id <> actor.membership_id FOR UPDATE;
        IF NOT FOUND OR held IS DISTINCT FROM expected_role THEN
            RETURN 'changed';
        END IF;
        -- In this order, because there is no moment with two.
        UPDATE memberships m SET role = 'admin' WHERE m.id = actor.membership_id;
        UPDATE memberships m SET role = 'owner' WHERE m.id::text = target;
    ELSIF act = 'leave' THEN
        IF authority = 'owner' THEN
            RETURN 'owner';
        END IF;
        DELETE FROM memberships m WHERE m.id = actor.membership_id;
    ELSE
        DELETE FROM workspaces w WHERE w.id = actor.workspace_id;
    END IF;
    INSERT INTO settled_requests (account_id, operation_id, request)
    VALUES (person, operation, asked);
    RETURN 'ok';
END
$$;

-- Deleting a workspace deletes its invitations, and each looks for the ones that replace it.
CREATE INDEX invitations_replacing ON invitations (replaces) WHERE replaces IS NOT NULL;

-- Whoever leaves, is removed or loses a workspace that was deleted may have pages open in
-- others, which list this one too. Until now only pages in the same workspace were woken.
CREATE TRIGGER announce_leaving AFTER DELETE ON memberships
    FOR EACH ROW EXECUTE FUNCTION announce('account_id');

-- As in 009_membership_lifetimes.sql, but a page that does not know yet that the last
-- workspace was deleted can still make another one. Only the first setup insists on being first.
CREATE OR REPLACE FUNCTION create_workspace(token bytea, intended_instance text,
                                            intended_account text, operation text,
                                            business text, setup boolean)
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
        WHERE NOT setup OR NOT EXISTS (SELECT FROM workspaces)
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
