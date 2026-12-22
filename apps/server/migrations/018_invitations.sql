-- One-use invitations to one workspace, in one role.
--
-- Whoever holds the link can use it, so its secret is 128 random bits and only a digest
-- is kept, as for a session. The manager's client draws the secret, like the verifier of
-- a desktop app that signs in: a lost reply is then repeated with the same secret and
-- the same operation, and the link that is on screen is the one that works.
--
-- An invitation ends once, in one way. Its row stays afterwards, so that someone who
-- comes late with a real link hears what happened to it. Replacing it makes a new row,
-- because the old link has to stop working and still be recognised.
CREATE TABLE invitations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
    secret_hash bytea UNIQUE NOT NULL,
    invited_by uuid NOT NULL REFERENCES accounts,
    -- The stay during which it was made. It can be over, so this is no reference.
    inviter uuid NOT NULL,
    operation_id text NOT NULL,
    replaces uuid REFERENCES invitations ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '7 days',
    ended text CHECK (ended IN ('accepted', 'revoked', 'replaced')),
    ended_at timestamptz,
    accepted_by uuid REFERENCES accounts,
    -- The stay it began. That can be over too.
    membership_id uuid,
    UNIQUE (workspace_id, operation_id),
    CHECK ((ended IS NULL) = (ended_at IS NULL)),
    CHECK ((ended IS NOT DISTINCT FROM 'accepted') = (accepted_by IS NOT NULL)),
    CHECK ((accepted_by IS NULL) = (membership_id IS NULL))
);

-- What an invitation is worth now. It is as good as what its maker may still do, by the
-- same rule that decides which members they manage. So an Admin who is demoted or
-- removed leaves no way in behind, and a later change of that rule applies to every
-- invitation at once. This is not stored, because nothing could then forget to update it.
CREATE FUNCTION invitation_state(i invitations) RETURNS text LANGUAGE sql VOLATILE AS $$
    SELECT CASE
        WHEN i.ended IS NOT NULL THEN i.ended
        WHEN i.expires_at <= clock_timestamp() THEN 'expired'
        WHEN EXISTS (SELECT FROM memberships m WHERE m.id = i.inviter
            AND m.workspace_id = i.workspace_id
            AND i.role = ANY (assignable_roles(m.role, i.role))) THEN 'pending'
        ELSE 'suspended'
    END
$$;

-- Make an invitation, or one that takes the place of `target`, or end `target` when
-- there is no secret. The roles that someone may invite are those they may manage.
CREATE FUNCTION manage_invitation(token bytea, intended_instance text, intended_account text,
                                  intended_workspace text, intended_membership text,
                                  target text, operation text, secret bytea, invited_role text,
                                  most integer, OUT outcome text, OUT invitation uuid)
LANGUAGE plpgsql AS $$
DECLARE
    actor record;
    authority text;
    old invitations;
    made invitations;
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

    -- One change to a team at a time, as in `manage_member`. Nobody loses their
    -- authority, joins or invites between what is checked here and what is written.
    PERFORM FROM workspaces w WHERE w.id = actor.workspace_id FOR NO KEY UPDATE;
    PERFORM FROM sessions s
    WHERE s.id = actor.session_id AND s.expires_at > clock_timestamp() FOR SHARE;
    IF NOT FOUND THEN
        outcome := 'unauthorized';
        RETURN;
    END IF;
    SELECT m.role INTO authority FROM memberships m WHERE m.id = actor.membership_id FOR SHARE;
    IF NOT FOUND OR authority NOT IN ('owner', 'admin') THEN
        outcome := 'forbidden';
        RETURN;
    END IF;

    IF target IS NOT NULL THEN
        SELECT * INTO old FROM invitations i
        WHERE i.id::text = target AND i.workspace_id = actor.workspace_id FOR UPDATE;
        IF NOT FOUND THEN
            outcome := 'changed';
            RETURN;
        END IF;
        invited_role := old.role;
    END IF;
    IF NOT coalesce(invited_role = ANY (assignable_roles(authority, invited_role)), false) THEN
        outcome := 'forbidden';
        RETURN;
    END IF;

    IF secret IS NULL THEN
        IF old.ended IS NULL THEN
            UPDATE invitations i SET ended = 'revoked', ended_at = clock_timestamp()
            WHERE i.id = old.id;
        ELSIF old.ended <> 'revoked' THEN
            outcome := 'changed';
            RETURN;
        END IF;
        outcome := 'ok';
        RETURN;
    END IF;

    -- A retry after a lost reply finds what it made, whatever became of that since.
    SELECT * INTO made FROM invitations i
    WHERE i.workspace_id = actor.workspace_id AND i.operation_id = operation;
    IF FOUND THEN
        outcome := CASE WHEN made.invited_by = (
                SELECT m.account_id FROM memberships m WHERE m.id = actor.membership_id)
            AND made.secret_hash = secret AND made.role = invited_role
            AND made.replaces IS NOT DISTINCT FROM old.id THEN 'ok' ELSE 'reused' END;
        invitation := made.id;
        RETURN;
    ELSIF EXISTS (SELECT FROM invitations i WHERE i.secret_hash = secret) THEN
        outcome := 'reused';
        RETURN;
    ELSIF old.ended IS NOT NULL THEN
        outcome := 'changed';
        RETURN;
    ELSIF (SELECT count(*) FROM invitations i WHERE i.workspace_id = actor.workspace_id
            AND i.ended IS NULL AND i.expires_at > clock_timestamp()
            AND i.id IS DISTINCT FROM old.id) >= most THEN
        outcome := 'limit';
        RETURN;
    END IF;
    IF old.id IS NOT NULL THEN
        UPDATE invitations i SET ended = 'replaced', ended_at = clock_timestamp()
        WHERE i.id = old.id;
    END IF;
    INSERT INTO invitations (workspace_id, role, secret_hash, invited_by, inviter,
                             operation_id, replaces)
    SELECT m.workspace_id, invited_role, secret, m.account_id, m.id, operation, old.id
    FROM memberships m WHERE m.id = actor.membership_id
    RETURNING id INTO invitation;
    outcome := 'ok';
END
$$;

-- The invitation behind a secret, and nobody else decides about it or its team until
-- this transaction ends. All NULL if there is none.
CREATE FUNCTION hold_invitation(secret bytea) RETURNS invitations LANGUAGE plpgsql AS $$
DECLARE
    held invitations;
BEGIN
    PERFORM FROM workspaces w
    WHERE w.id = (SELECT i.workspace_id FROM invitations i WHERE i.secret_hash = secret)
    FOR NO KEY UPDATE;
    -- Read again after waiting.
    SELECT * INTO held FROM invitations i WHERE i.secret_hash = secret FOR UPDATE;
    RETURN held;
END
$$;

-- Spend an invitation that is held and pending on one account.
CREATE FUNCTION spend_invitation(held invitations, newcomer uuid) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    begun uuid;
BEGIN
    INSERT INTO memberships (workspace_id, account_id, role)
    VALUES (held.workspace_id, newcomer, held.role) RETURNING id INTO begun;
    UPDATE invitations i SET ended = 'accepted', ended_at = clock_timestamp(),
        accepted_by = newcomer, membership_id = begun
    WHERE i.id = held.id;
END
$$;

-- Join with the account that is signed in. Whoever is a member already stays what they
-- are, and only hears whether it was this invitation that brought them.
CREATE FUNCTION accept_invitation(token bytea, intended_instance text, intended_account text,
                                  secret bytea)
RETURNS TABLE (outcome text, workspace_id text, membership_id text, name text, role text,
               joined boolean)
LANGUAGE plpgsql AS $$
DECLARE
    person uuid;
    held invitations;
BEGIN
    -- Whoever ends this session waits until this is done.
    SELECT s.account_id INTO person
    FROM active_session(token, intended_instance, intended_account) actor
    JOIN sessions s ON s.id = actor.id FOR SHARE OF s;
    IF NOT FOUND THEN
        outcome := 'unauthorized';
        RETURN NEXT;
        RETURN;
    END IF;
    held := hold_invitation(secret);
    outcome := CASE WHEN held.id IS NULL THEN 'unknown' ELSE invitation_state(held) END;
    IF outcome = 'pending' AND NOT EXISTS (SELECT FROM memberships m
            WHERE m.workspace_id = held.workspace_id AND m.account_id = person) THEN
        PERFORM spend_invitation(held, person);
    END IF;
    SELECT 'ok', w.id::text, m.id::text, w.name, m.role,
           EXISTS (SELECT FROM invitations i WHERE i.id = held.id AND i.membership_id = m.id)
    INTO outcome, workspace_id, membership_id, name, role, joined
    FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
    WHERE m.workspace_id = held.workspace_id AND m.account_id = person;
    IF NOT FOUND THEN
        outcome := CASE WHEN held.id IS NULL THEN 'unknown' ELSE invitation_state(held) END;
    END IF;
    RETURN NEXT;
END
$$;

-- Join with a new account. The account, its first session, the membership and the spent
-- invitation are there together or not at all. This is the only way to get an account
-- after the first setup.
CREATE FUNCTION join_with_invitation(secret bytea, new_username text, new_password_hash text,
                                     new_token bytea, new_device text, current_token bytea)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    held invitations;
    state text;
    newcomer uuid;
BEGIN
    held := hold_invitation(secret);
    IF held.id IS NULL THEN
        RETURN 'unknown';
    END IF;
    state := invitation_state(held);
    IF state <> 'pending' THEN
        RETURN state;
    ELSIF EXISTS (SELECT FROM sessions s
            WHERE s.token_hash = current_token AND s.expires_at > clock_timestamp()) THEN
        RETURN 'signed_in';
    END IF;
    INSERT INTO accounts (username, password_hash) VALUES (new_username, new_password_hash)
    ON CONFLICT (lower(username)) DO NOTHING RETURNING id INTO newcomer;
    IF newcomer IS NULL THEN
        RETURN 'taken';
    END IF;
    INSERT INTO sessions (account_id, token_hash, expires_at, device)
    VALUES (newcomer, new_token, clock_timestamp() + interval '30 days', new_device);
    PERFORM spend_invitation(held, newcomer);
    RETURN 'ok';
END
$$;

-- A page that follows a workspace can be told that the people changed, see `people_mark`.
-- Someone who joins has other pages open too, and so do those who manage the team.
CREATE TRIGGER announce_joining AFTER INSERT ON memberships
    FOR EACH ROW EXECUTE FUNCTION announce('account_id');
CREATE TRIGGER announce_member AFTER INSERT ON memberships
    FOR EACH ROW EXECUTE FUNCTION announce('workspace_id');
CREATE TRIGGER announce AFTER INSERT OR UPDATE ON invitations
    FOR EACH ROW EXECUTE FUNCTION announce('workspace_id');

-- Changes when the list of someone's workspaces does, and for a manager also when someone
-- joins or leaves the team or an invitation is made or ends. A page compares it with the
-- last one and reads those lists again. It says nothing about them itself, and to an
-- Editor or a Viewer it stays the same whatever happens to the team.
CREATE FUNCTION people_mark(workspace uuid, reader uuid, reader_role text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT md5(concat_ws('/',
        (SELECT string_agg(m.id::text || m.role, ',' ORDER BY m.id) FROM memberships m
         WHERE m.account_id = (SELECT r.account_id FROM memberships r WHERE r.id = reader)),
        CASE WHEN reader_role IN ('owner', 'admin') THEN concat_ws('/',
            (SELECT string_agg(m.id::text, ',' ORDER BY m.id) FROM memberships m
             WHERE m.workspace_id = workspace),
            (SELECT string_agg(i.id::text || coalesce(i.ended, ''), ',' ORDER BY i.id)
             FROM invitations i WHERE i.workspace_id = workspace
                AND coalesce(i.ended_at, i.expires_at) > now() - interval '7 days')) END))
$$;
