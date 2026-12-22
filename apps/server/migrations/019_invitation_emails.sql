-- Emails that carry an invitation, sent by the server whether or not anyone still looks.
--
-- The secret. A message needs a link that works, and only a digest of a link is kept. So
-- each attempt draws a secret of its own right before it is sent, and saves its digest
-- here first. The secret itself is only in the memory of the server and in the message.
--   * The link a manager copied has its own secret and keeps working beside it.
--   * An attempt that certainly failed leaves nothing, and the next one has a new digest.
--   * After an attempt nobody knows the outcome of, its link works if it did arrive.
--   * Two messages for one invitation have two links. Either one spends the invitation,
--     and the other then says that it was used.
--   * A backup or this table alone gives nobody a link.
-- The other way was to derive every secret from a key outside the database. Then whoever
-- has that key and any backup has every link, and losing or changing the key needs care.
-- All it would add is the same link in every message, which nobody needs.
--
-- The queue. A row is one request to send, saved with the invitation or by whoever asked
-- to try again. Nothing here is a general job system.
--   queued       waits until `due_at`, for the first time or after a failure that can pass
--   sending      a server has it until `claimed_until`, and has not handed anything over
--   handed_over  the message is leaving. From here on nobody can tell by themselves
--                whether the mail server has it, so it is never sent again by itself
--   accepted     the mail server took it. Whether it arrived is not known here
--   unknown      the connection ended after the message was handed over
--   failed       it was not sent and will not be, see `problem`
--   dropped      the invitation ended before it was sent
-- A server that dies leaves `sending`, which is safe to take again once its time is up, or
-- `handed_over`, which then counts as unknown. `delivery_state` derives both, so there is
-- nothing that has to be cleaned up.
CREATE TABLE invitation_emails (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- The order in which they were asked for. The last one is what managers see.
    turn bigint UNIQUE NOT NULL GENERATED ALWAYS AS IDENTITY,
    invitation_id uuid NOT NULL REFERENCES invitations ON DELETE CASCADE,
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    operation_id text NOT NULL,
    -- Gone once the invitation ended, see `discard_emails` and `forget_recipients`.
    recipient text,
    state text NOT NULL DEFAULT 'queued'
        CHECK (state IN ('queued', 'sending', 'handed_over', 'accepted', 'unknown', 'failed',
                         'dropped')),
    problem text CHECK (problem IN ('unreachable', 'busy', 'address', 'refused', 'settings')),
    attempts integer NOT NULL DEFAULT 0,
    due_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- Names one attempt, so that a late one cannot speak for another.
    claim uuid,
    claimed_until timestamptz,
    secret_hash bytea UNIQUE,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    UNIQUE (invitation_id, operation_id)
);
CREATE INDEX emails_to_send ON invitation_emails (due_at) WHERE state IN ('queued', 'sending');
CREATE INDEX emails_of_workspace ON invitation_emails (workspace_id, created_at);
CREATE INDEX emails_with_recipient ON invitation_emails (invitation_id)
    WHERE recipient IS NOT NULL;

CREATE FUNCTION delivery_state(e invitation_emails) RETURNS text LANGUAGE sql VOLATILE AS $$
    SELECT CASE
        WHEN e.state = 'sending' AND e.claimed_until <= clock_timestamp() THEN 'queued'
        WHEN e.state = 'handed_over' AND e.claimed_until <= clock_timestamp() THEN 'unknown'
        WHEN e.state = 'handed_over' THEN 'sending'
        ELSE e.state
    END
$$;

-- The invitation behind a secret, whether its link was copied or sent.
CREATE FUNCTION invitation_behind(secret bytea) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT i.id FROM invitations i WHERE i.secret_hash = secret
    UNION ALL
    SELECT e.invitation_id FROM invitation_emails e WHERE e.secret_hash = secret
$$;

-- As in 018_invitations.sql, for either kind of link.
CREATE OR REPLACE FUNCTION hold_invitation(secret bytea) RETURNS invitations
LANGUAGE plpgsql AS $$
DECLARE
    behind uuid := invitation_behind(secret);
    held invitations;
BEGIN
    PERFORM FROM workspaces w
    WHERE w.id = (SELECT i.workspace_id FROM invitations i WHERE i.id = behind)
    FOR NO KEY UPDATE;
    -- Read again after waiting.
    SELECT * INTO held FROM invitations i WHERE i.id = behind FOR UPDATE;
    RETURN held;
END
$$;

-- An invitation that ends takes its waiting message with it, however it ended. Nobody
-- needs the address any more, and next to the name of whoever accepted it, it would say
-- which account an address belongs to.
CREATE FUNCTION discard_emails() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE invitation_emails e SET recipient = NULL,
        state = CASE WHEN e.state IN ('queued', 'sending') THEN 'dropped' ELSE e.state END,
        claim = CASE WHEN e.state = 'sending' THEN NULL ELSE e.claim END
    WHERE e.invitation_id = NEW.id;
    RETURN NULL;
END
$$;
CREATE TRIGGER discard_emails AFTER UPDATE OF ended ON invitations
    FOR EACH ROW WHEN (NEW.ended IS NOT NULL) EXECUTE FUNCTION discard_emails();

-- One that expired stays in the list for a week, where a manager can send a new one to the
-- same address. After that nobody sees the address, and it goes.
CREATE FUNCTION forget_recipients() RETURNS void LANGUAGE sql AS $$
    UPDATE invitation_emails e SET recipient = NULL FROM invitations i
    WHERE e.recipient IS NOT NULL AND i.id = e.invitation_id
        AND i.expires_at < clock_timestamp() - interval '7 days'
$$;

-- Managers' open pages hear of every change. Whoever sends hears of what there is to send.
CREATE FUNCTION announce_email() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('snowblocks', NEW.workspace_id::text);
    IF NEW.state = 'queued' THEN
        PERFORM pg_notify('snowblocks', 'email');
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER announce AFTER INSERT OR UPDATE ON invitation_emails
    FOR EACH ROW EXECUTE FUNCTION announce_email();

-- As in 018_invitations.sql, and a manager also hears what became of a message.
CREATE OR REPLACE FUNCTION people_mark(workspace uuid, reader uuid, reader_role text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT md5(concat_ws('/',
        (SELECT string_agg(m.id::text || m.role, ',' ORDER BY m.id) FROM memberships m
         WHERE m.account_id = (SELECT r.account_id FROM memberships r WHERE r.id = reader)),
        CASE WHEN reader_role IN ('owner', 'admin') THEN concat_ws('/',
            (SELECT string_agg(m.id::text, ',' ORDER BY m.id) FROM memberships m
             WHERE m.workspace_id = workspace),
            (SELECT string_agg(i.id::text || coalesce(i.ended, ''), ',' ORDER BY i.id)
             FROM invitations i WHERE i.workspace_id = workspace
                AND coalesce(i.ended_at, i.expires_at) > now() - interval '7 days'),
            (SELECT string_agg(concat(e.id, delivery_state(e), e.attempts), ',' ORDER BY e.turn)
             FROM invitation_emails e JOIN invitations i ON i.id = e.invitation_id
             WHERE i.workspace_id = workspace
                AND coalesce(i.ended_at, i.expires_at) > now() - interval '7 days')) END))
$$;

-- What a workspace asked to be sent in the last day. Kept here, so a restart forgives nothing.
CREATE FUNCTION emails_today(workspace uuid) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT count(*) FROM invitation_emails e
    WHERE e.workspace_id = workspace AND e.created_at > now() - interval '1 day'
$$;

-- As in 018_invitations.sql, with an address to send the link to. The invitation and what
-- there is to send are saved together or not at all. Without a secret but with an
-- operation, the message of `target` is sent again after `failed_email`, which has to be
-- the last one and to have failed, or have an outcome nobody knows. So neither another
-- window nor a request that comes late can send one more.
DROP FUNCTION manage_invitation;
CREATE FUNCTION manage_invitation(token bytea, intended_instance text, intended_account text,
                                  intended_workspace text, intended_membership text,
                                  target text, operation text, secret bytea, invited_role text,
                                  most integer, address text, failed_email text,
                                  can_send boolean, most_emails bigint,
                                  OUT outcome text, OUT invitation uuid)
LANGUAGE plpgsql AS $$
DECLARE
    actor record;
    authority text;
    old invitations;
    made invitations;
    mail invitation_emails;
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

    IF secret IS NULL AND operation IS NOT NULL THEN
        SELECT * INTO mail FROM invitation_emails e
        WHERE e.invitation_id = old.id ORDER BY e.turn DESC LIMIT 1;
        invitation := old.id;
        outcome := CASE
            WHEN EXISTS (SELECT FROM invitation_emails e
                WHERE e.invitation_id = old.id AND e.operation_id = operation) THEN 'ok'
            WHEN mail.id IS NULL OR mail.id::text IS DISTINCT FROM failed_email
                OR delivery_state(mail) NOT IN ('failed', 'unknown')
                OR invitation_state(old) <> 'pending' THEN 'changed'
            WHEN NOT can_send THEN 'cannot_send'
            WHEN emails_today(actor.workspace_id) >= most_emails THEN 'email_limit'
            ELSE 'send' END;
        IF outcome = 'send' THEN
            INSERT INTO invitation_emails (invitation_id, workspace_id, operation_id, recipient)
            VALUES (old.id, old.workspace_id, operation, mail.recipient);
            outcome := 'ok';
        END IF;
        RETURN;
    ELSIF secret IS NULL THEN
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
        SELECT * INTO mail FROM invitation_emails e
        WHERE e.invitation_id = made.id AND e.operation_id = operation;
        outcome := CASE WHEN made.invited_by = (
                SELECT m.account_id FROM memberships m WHERE m.id = actor.membership_id)
            AND made.secret_hash = secret AND made.role = invited_role
            AND made.replaces IS NOT DISTINCT FROM old.id
            AND (mail.id IS NULL) = (address IS NULL)
            -- The address can be forgotten by now.
            AND coalesce(mail.recipient, address) IS NOT DISTINCT FROM address
            THEN 'ok' ELSE 'reused' END;
        invitation := made.id;
        RETURN;
    ELSIF invitation_behind(secret) IS NOT NULL THEN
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
    ELSIF address IS NOT NULL AND NOT can_send THEN
        outcome := 'cannot_send';
        RETURN;
    ELSIF address IS NOT NULL AND emails_today(actor.workspace_id) >= most_emails THEN
        outcome := 'email_limit';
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
    IF address IS NOT NULL THEN
        INSERT INTO invitation_emails (invitation_id, workspace_id, operation_id, recipient)
        VALUES (invitation, actor.workspace_id, operation, address);
    END IF;
    outcome := 'ok';
END
$$;

-- What a server may send now, or when it should look again. Another one can still be faster.
CREATE FUNCTION next_email(OUT email uuid, OUT seconds double precision)
LANGUAGE sql VOLATILE AS $$
    SELECT e.id, greatest(0, extract(epoch FROM due.at - clock_timestamp()))::float8
    FROM invitation_emails e JOIN invitations i ON i.id = e.invitation_id
    CROSS JOIN LATERAL (
        SELECT CASE e.state WHEN 'sending' THEN e.claimed_until ELSE e.due_at END AS at) due
    WHERE e.state IN ('queued', 'sending') AND invitation_state(i) = 'pending'
    ORDER BY due.at, e.turn LIMIT 1
$$;

-- An email whose invitation still works, held together with everything that could end it.
-- In the order in which `manage_invitation` takes the same locks. All NULL if there is none.
CREATE FUNCTION hold_email(target uuid) RETURNS invitation_emails LANGUAGE plpgsql AS $$
DECLARE
    offer invitations;
    held invitation_emails;
BEGIN
    PERFORM FROM workspaces w
    WHERE w.id = (SELECT e.workspace_id FROM invitation_emails e WHERE e.id = target)
    FOR NO KEY UPDATE;
    -- Read again after waiting.
    SELECT i.* INTO offer FROM invitations i
    WHERE i.id = (SELECT e.invitation_id FROM invitation_emails e WHERE e.id = target);
    IF offer.id IS NOT NULL AND invitation_state(offer) = 'pending' THEN
        SELECT * INTO held FROM invitation_emails e WHERE e.id = target FOR UPDATE;
    END IF;
    RETURN held;
END
$$;

-- Take one email for one attempt, with the digest of the link it will carry. No row if
-- somebody else has it, it is not due, or its invitation does not work.
CREATE FUNCTION claim_email(target uuid, link bytea, most_attempts integer, lease interval)
RETURNS TABLE (claim uuid, attempt integer, recipient text, invited_role text, invited_by text,
               workspace_name text, expires text)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
    held invitation_emails := hold_email(target);
    taken invitation_emails;
BEGIN
    IF held.id IS NULL OR delivery_state(held) <> 'queued'
        OR (held.state = 'queued' AND held.due_at > clock_timestamp()) THEN
        RETURN;
    ELSIF held.attempts >= most_attempts THEN
        -- The last attempt ended with the server that made it.
        UPDATE invitation_emails e SET state = 'failed', problem = 'unreachable', claim = NULL
        WHERE e.id = held.id;
        RETURN;
    END IF;
    UPDATE invitation_emails e SET state = 'sending', attempts = e.attempts + 1,
        claim = gen_random_uuid(), claimed_until = clock_timestamp() + lease, secret_hash = link
    WHERE e.id = held.id RETURNING e.* INTO taken;
    RETURN QUERY
    SELECT taken.claim, taken.attempts, taken.recipient, i.role, maker.username, w.name,
        to_char(i.expires_at AT TIME ZONE 'UTC', 'FMDD FMMonth YYYY, HH24:MI')
    FROM invitations i JOIN workspaces w ON w.id = i.workspace_id
    JOIN accounts maker ON maker.id = i.invited_by WHERE i.id = taken.invitation_id;
END
$$;

-- The last look before the message leaves. Whoever ends the invitation waits for this, or
-- this sees that it ended. False if the message must not leave.
CREATE FUNCTION hand_over_email(target uuid, mine uuid, lease interval) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
    held invitation_emails := hold_email(target);
BEGIN
    IF held.id IS NULL OR held.state <> 'sending' OR held.claim IS DISTINCT FROM mine THEN
        RETURN false;
    END IF;
    UPDATE invitation_emails e
    SET state = 'handed_over', claimed_until = clock_timestamp() + lease WHERE e.id = held.id;
    RETURN true;
END
$$;

-- What became of one attempt. It counts for nothing if somebody else has the email by now.
CREATE FUNCTION settle_email(target uuid, mine uuid, became text, why text, pause interval)
RETURNS void LANGUAGE sql AS $$
    UPDATE invitation_emails e SET
        -- Its invitation can have ended while the mail server was thinking.
        state = CASE WHEN became = 'queued' AND e.recipient IS NULL THEN 'dropped' ELSE became END,
        problem = why, due_at = clock_timestamp() + pause, claim = NULL, claimed_until = NULL,
        -- An attempt that was put back without a problem does not count.
        attempts = e.attempts - (became = 'queued' AND why IS NULL)::integer
    WHERE e.id = target AND e.claim = mine
$$;
