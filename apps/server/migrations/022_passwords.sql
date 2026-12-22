-- Change a password, reset a forgotten one, and know which address belongs to an account.
-- docs/adr/0004-accounts-and-sign-in.md says why it works like this.
--
-- Whoever changes what can get someone into an account holds that account first, with
-- FOR NO KEY UPDATE. That waits for a sign-in that is under way and makes the next one see
-- the new password. It does not wait for work that only refers to the account, such as
-- joining a workspace, which could wait for one of these sessions in turn.

-- Addresses from before nobody has proven, so no link goes to them until someone does.
ALTER TABLE accounts ADD COLUMN email_confirmed_at timestamptz;

-- One way to set a new password without knowing the old one. The link carries 128 random
-- bits and only a digest is kept, here if an administrator made it, or with the email.
CREATE TABLE password_resets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
    -- The instance administrator who made the link. NULL if the person asked for an email.
    made_by uuid REFERENCES accounts ON DELETE CASCADE,
    secret_hash bytea UNIQUE,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL,
    ended text CHECK (ended IN ('used', 'replaced', 'cancelled')),
    ended_at timestamptz,
    -- The form that used it, as in 020_what_a_link_still_opens.sql.
    form_hash bytea,
    CHECK ((ended IS NULL) = (ended_at IS NULL)),
    CHECK ((made_by IS NULL) = (secret_hash IS NULL))
);
-- Anyone who knows a username can ask for an email, so that does not end the link an
-- administrator made. A new link from an administrator ends every other.
CREATE UNIQUE INDEX open_resets ON password_resets (account_id)
    WHERE ended IS NULL AND made_by IS NOT NULL;
CREATE INDEX resets_of_account ON password_resets (account_id, created_at);

-- Requests for a link by email that nobody has looked at yet. Saved the same way whether or
-- not there is such an account. `subject` is a digest, as in `attempts` below.
CREATE TABLE reset_requests (
    id bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    subject bytea NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE FUNCTION announce_reset_request() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('snowblocks', 'forgot');
    RETURN NULL;
END
$$;
CREATE TRIGGER announce AFTER INSERT ON reset_requests
    FOR EACH ROW EXECUTE FUNCTION announce_reset_request();

-- An address that someone says is theirs, until they type the code that was sent there.
CREATE TABLE address_codes (
    account_id uuid PRIMARY KEY REFERENCES accounts ON DELETE CASCADE,
    id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
    address text NOT NULL,
    tries integer NOT NULL DEFAULT 0,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '30 minutes'
);

-- What happened to the ways into an account, for the person it belongs to. `by` is the
-- instance administrator who made a link, and NULL otherwise.
CREATE TABLE account_events (
    id bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
    what text NOT NULL CHECK (what IN ('password_changed', 'password_reset',
        'password_recovered', 'link_sent', 'link_made', 'link_cancelled', 'email_confirmed',
        'email_removed')),
    -- The form that changed the password, so that it is known when it is sent again.
    form_hash bytea,
    by uuid REFERENCES accounts ON DELETE SET NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX events_of_account ON account_events (account_id, id);

-- Attempts that count towards a limit. `subject` is a digest, because people type their
-- password into the wrong field.
CREATE TABLE attempts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    kind text NOT NULL,
    subject bytea NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    forget_at timestamptz NOT NULL
);
CREATE INDEX attempts_of_subject ON attempts (kind, subject, at);
CREATE INDEX attempts_to_forget ON attempts (forget_at);

-- Take one attempt before anything is checked, so that attempts at the same moment share the
-- limit. No `attempt` if there were too many. Whoever turns out to be right deletes it.
-- `today` says that it takes until tomorrow, and `crowded` that there were many of this kind
-- for all subjects together.
CREATE FUNCTION reserve_attempt(about text, whom bytea, per_minute integer, per_day integer,
                                OUT attempt uuid, OUT crowded boolean, OUT today boolean)
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_advisory_xact_lock(hashtext('snowblocks.attempts'),
                                  hashtext(about || encode(whom, 'hex')));
    DELETE FROM attempts a WHERE a.id IN (
        SELECT o.id FROM attempts o WHERE o.forget_at <= clock_timestamp()
        ORDER BY o.forget_at LIMIT 64 FOR UPDATE SKIP LOCKED);
    SELECT count(*) >= 60 INTO crowded FROM attempts a
    WHERE a.kind = about AND a.at > clock_timestamp() - interval '1 minute';
    today := coalesce((SELECT count(*) FROM attempts a WHERE a.kind = about AND a.subject = whom
        AND a.at > clock_timestamp() - interval '1 day') >= per_day, false);
    IF today OR (SELECT count(*) FROM attempts a WHERE a.kind = about AND a.subject = whom
            AND a.at > clock_timestamp() - interval '1 minute') >= per_minute THEN
        RETURN;
    END IF;
    INSERT INTO attempts (kind, subject, forget_at)
    VALUES (about, whom, clock_timestamp()
        + CASE WHEN per_day IS NULL THEN interval '1 minute' ELSE interval '1 day' END)
    RETURNING id INTO attempt;
END
$$;

-- Emails about an account wait in the same queue as invitations, see
-- 019_invitation_emails.sql, which keeps its name.
--   reset            a link, for as long as `reset_id` is open
--   code             a code, for as long as `code_id` waits for it
--   everything else  tells what happened, and is worth sending for a day
ALTER TABLE invitation_emails
    ALTER COLUMN invitation_id DROP NOT NULL,
    ALTER COLUMN workspace_id DROP NOT NULL,
    ALTER COLUMN operation_id DROP NOT NULL,
    ADD COLUMN kind text NOT NULL DEFAULT 'invitation' CHECK (kind IN ('invitation', 'reset',
        'code', 'password_changed', 'password_reset', 'link_made', 'address_changed')),
    ADD COLUMN account_id uuid REFERENCES accounts ON DELETE CASCADE,
    ADD COLUMN reset_id uuid REFERENCES password_resets ON DELETE CASCADE,
    ADD COLUMN code_id uuid,
    ADD CONSTRAINT one_subject CHECK (CASE WHEN kind = 'invitation'
        THEN invitation_id IS NOT NULL AND workspace_id IS NOT NULL AND operation_id IS NOT NULL
            AND account_id IS NULL
        ELSE invitation_id IS NULL AND workspace_id IS NULL AND account_id IS NOT NULL END),
    ADD CHECK ((kind = 'reset') = (reset_id IS NOT NULL)),
    ADD CHECK ((kind = 'code') = (code_id IS NOT NULL));
CREATE INDEX emails_of_account ON invitation_emails (account_id) WHERE account_id IS NOT NULL;
CREATE INDEX emails_of_reset ON invitation_emails (reset_id) WHERE reset_id IS NOT NULL;

-- A link by email works until a newer one was sent. One that could not be sent ends nothing.
CREATE FUNCTION reset_state(r password_resets) RETURNS text LANGUAGE sql VOLATILE AS $$
    SELECT CASE WHEN r.ended IS NOT NULL THEN r.ended
        WHEN r.made_by IS NULL AND EXISTS (SELECT FROM password_resets n
            JOIN invitation_emails e ON e.reset_id = n.id
            WHERE n.account_id = r.account_id AND n.created_at > r.created_at
                AND delivery_state(e) IN ('accepted', 'unknown')) THEN 'replaced'
        WHEN r.expires_at <= clock_timestamp() THEN 'expired' ELSE 'open' END
$$;

-- As in 019_invitation_emails.sql. A notice without a name would wake everyone.
CREATE OR REPLACE FUNCTION announce_email() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.workspace_id IS NOT NULL THEN
        PERFORM pg_notify('snowblocks', NEW.workspace_id::text);
    END IF;
    IF NEW.state = 'queued' THEN
        PERFORM pg_notify('snowblocks', 'email');
    END IF;
    RETURN NULL;
END
$$;

-- Whether there is still a reason to send it.
CREATE FUNCTION email_stands(e invitation_emails) RETURNS boolean LANGUAGE sql VOLATILE AS $$
    SELECT CASE e.kind
        WHEN 'invitation' THEN EXISTS (SELECT FROM invitations i
            WHERE i.id = e.invitation_id AND invitation_state(i) = 'pending')
        WHEN 'reset' THEN e.recipient IS NOT NULL AND EXISTS (SELECT FROM password_resets r
            WHERE r.id = e.reset_id AND reset_state(r) = 'open')
        WHEN 'code' THEN e.recipient IS NOT NULL AND EXISTS (SELECT FROM address_codes c
            WHERE c.id = e.code_id AND c.expires_at > clock_timestamp())
        ELSE e.recipient IS NOT NULL AND e.created_at > clock_timestamp() - interval '1 day'
    END
$$;

-- As in 019_invitation_emails.sql, for every kind.
CREATE OR REPLACE FUNCTION next_email(OUT email uuid, OUT seconds double precision)
LANGUAGE sql VOLATILE AS $$
    SELECT e.id, greatest(0, extract(epoch FROM due.at - clock_timestamp()))::float8
    FROM invitation_emails e
    CROSS JOIN LATERAL (
        SELECT CASE e.state WHEN 'sending' THEN e.claimed_until ELSE e.due_at END AS at) due
    WHERE e.state IN ('queued', 'sending') AND email_stands(e)
    ORDER BY due.at, e.turn LIMIT 1
$$;

-- As in 019_invitation_emails.sql. What ends an email about an account holds the account.
CREATE OR REPLACE FUNCTION hold_email(target uuid) RETURNS invitation_emails
LANGUAGE plpgsql AS $$
DECLARE
    held invitation_emails;
BEGIN
    PERFORM FROM workspaces w
    WHERE w.id = (SELECT e.workspace_id FROM invitation_emails e WHERE e.id = target)
    FOR NO KEY UPDATE;
    PERFORM FROM accounts a
    WHERE a.id = (SELECT e.account_id FROM invitation_emails e WHERE e.id = target)
    FOR NO KEY UPDATE;
    -- Read again after waiting.
    SELECT * INTO held FROM invitation_emails e
    WHERE e.id = target AND email_stands(e) FOR UPDATE;
    RETURN held;
END
$$;

-- As in 019_invitation_emails.sql, and says what kind of message it is. A code has few
-- digits, so its digest covers the email too, and no two emails share one.
DROP FUNCTION claim_email;
CREATE FUNCTION claim_email(target uuid, link bytea, code bytea, most_attempts integer,
                            lease interval)
RETURNS TABLE (kind text, claim uuid, attempt integer, recipient text, invited_role text,
               person text, workspace_name text, expires text, happened text)
LANGUAGE plpgsql AS $$
#variable_conflict use_column
DECLARE
    held invitation_emails := hold_email(target);
    taken invitation_emails;
    clock text := 'FMDD FMMonth YYYY, HH24:MI';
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
        claim = gen_random_uuid(), claimed_until = clock_timestamp() + lease,
        secret_hash = CASE WHEN e.kind IN ('invitation', 'reset') THEN link
                           WHEN e.kind = 'code' THEN code END
    WHERE e.id = held.id RETURNING e.* INTO taken;
    RETURN QUERY
    SELECT taken.kind, taken.claim, taken.attempts, taken.recipient, i.role,
        coalesce(maker.username, owner.username), w.name,
        to_char(coalesce(i.expires_at, r.expires_at, c.expires_at) AT TIME ZONE 'UTC', clock),
        to_char(taken.created_at AT TIME ZONE 'UTC', clock)
    FROM (SELECT) one
    LEFT JOIN invitations i ON i.id = taken.invitation_id
    LEFT JOIN workspaces w ON w.id = i.workspace_id
    LEFT JOIN accounts maker ON maker.id = i.invited_by
    LEFT JOIN accounts owner ON owner.id = taken.account_id
    LEFT JOIN password_resets r ON r.id = taken.reset_id
    LEFT JOIN address_codes c ON c.id = taken.code_id;
END
$$;

-- As in 019_invitation_emails.sql. What was about an account goes after a day, and what
-- strangers can cause goes after a month.
--
-- Everyone else holds an account, then its links and codes, and their emails last. This works
-- on many accounts at once and holds none of them, so it takes links and codes before emails
-- too, and leaves whatever someone else holds for the next time.
CREATE OR REPLACE FUNCTION forget_recipients() RETURNS void LANGUAGE sql AS $$
    DELETE FROM password_resets WHERE id IN (SELECT r.id FROM password_resets r
        WHERE r.expires_at < clock_timestamp() - interval '30 days' FOR UPDATE SKIP LOCKED);
    DELETE FROM address_codes WHERE id IN (SELECT c.id FROM address_codes c
        WHERE c.expires_at < clock_timestamp() FOR UPDATE SKIP LOCKED);
    UPDATE invitation_emails SET recipient = NULL WHERE id IN (SELECT e.id
        FROM invitation_emails e JOIN invitations i ON i.id = e.invitation_id
        WHERE e.recipient IS NOT NULL AND i.expires_at < clock_timestamp() - interval '7 days'
        FOR UPDATE OF e SKIP LOCKED);
    DELETE FROM invitation_emails WHERE id IN (SELECT e.id FROM invitation_emails e
        WHERE e.account_id IS NOT NULL AND e.created_at < clock_timestamp() - interval '1 day'
        FOR UPDATE SKIP LOCKED);
    DELETE FROM account_events v WHERE v.what = 'link_sent'
        AND v.at < clock_timestamp() - interval '30 days';
    DELETE FROM attempts WHERE id IN (SELECT a.id FROM attempts a
        WHERE a.forget_at <= clock_timestamp() FOR UPDATE SKIP LOCKED);
    DELETE FROM reset_requests WHERE id IN (SELECT q.id FROM reset_requests q
        WHERE q.at < clock_timestamp() - interval '1 hour' FOR UPDATE SKIP LOCKED)
$$;

-- An email that has nothing left to open keeps no address, and does not leave any more.
CREATE FUNCTION discard_account_emails(reset uuid, code uuid) RETURNS void LANGUAGE sql AS $$
    UPDATE invitation_emails e SET recipient = NULL,
        state = CASE WHEN e.state IN ('queued', 'sending') THEN 'dropped' ELSE e.state END,
        claim = CASE WHEN e.state = 'sending' THEN NULL ELSE e.claim END
    WHERE e.reset_id = reset OR e.code_id = code
$$;
CREATE FUNCTION discard_reset_emails() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM discard_account_emails(NEW.id, NULL);
    RETURN NULL;
END
$$;
CREATE TRIGGER discard_emails AFTER UPDATE OF ended ON password_resets
    FOR EACH ROW WHEN (NEW.ended IS NOT NULL) EXECUTE FUNCTION discard_reset_emails();
CREATE FUNCTION discard_code_emails() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM discard_account_emails(NULL, OLD.id);
    RETURN NULL;
END
$$;
CREATE TRIGGER discard_emails AFTER DELETE ON address_codes
    FOR EACH ROW EXECUTE FUNCTION discard_code_emails();

-- Tell someone by email what happened, if their address is known to be theirs.
CREATE FUNCTION tell_account(person uuid, about text, can_send boolean) RETURNS void
LANGUAGE sql AS $$
    INSERT INTO invitation_emails (kind, account_id, recipient)
    SELECT about, a.id, a.email FROM accounts a
    WHERE a.id = person AND can_send AND a.email_confirmed_at IS NOT NULL
$$;

-- The one way a password changes. The caller holds the account. Whatever else could get
-- someone in ends with the old password: every session but `kept`, the approval of a desktop
-- app that `kept` gave and nobody used, every open link and a code that is still on its way.
CREATE FUNCTION set_password(person uuid, new_hash text, kept uuid, happened text, actor uuid,
                             form bytea, can_send boolean)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    UPDATE accounts a SET password_hash = new_hash WHERE a.id = person;
    DELETE FROM sessions s WHERE s.account_id = person AND s.id IS DISTINCT FROM kept;
    DELETE FROM client_grants g WHERE g.session_id = kept;
    UPDATE password_resets r SET ended = 'replaced', ended_at = clock_timestamp()
    WHERE r.account_id = person AND r.ended IS NULL;
    DELETE FROM address_codes c WHERE c.account_id = person;
    INSERT INTO account_events (account_id, what, by, form_hash)
    VALUES (person, happened, actor, form);
    PERFORM tell_account(person, CASE happened WHEN 'password_changed' THEN happened
        ELSE 'password_reset' END, can_send);
END
$$;

-- Hold the account of a session that is still there. NULL if it ended.
CREATE FUNCTION hold_account(token bytea, intended_instance text, intended_account text,
                             OUT person uuid, OUT session uuid)
LANGUAGE plpgsql AS $$
BEGIN
    PERFORM FROM accounts a WHERE a.id = (
        SELECT actor.account_id FROM active_session(token, intended_instance, intended_account)
            actor)
    FOR NO KEY UPDATE;
    -- Read again after waiting, with everything that `active_session` asks for.
    SELECT s.account_id, s.id INTO person, session FROM sessions s, installation i
    WHERE s.token_hash = token AND s.account_id::text = intended_account
        AND i.id::text = intended_instance AND s.expires_at > clock_timestamp()
    FOR SHARE OF s;
END
$$;

-- Whether the password in place is the one that this form set.
CREATE FUNCTION changed_with(person uuid, form bytea) RETURNS boolean LANGUAGE sql VOLATILE AS $$
    SELECT coalesce((SELECT v.form_hash = form FROM account_events v
        WHERE v.account_id = person
            AND v.what IN ('password_changed', 'password_reset', 'password_recovered')
        ORDER BY v.id DESC LIMIT 1), false)
$$;

-- `seen_hash` is what the current password was checked against.
CREATE FUNCTION change_password(token bytea, intended_instance text, intended_account text,
                                seen_hash text, form bytea, new_hash text, can_send boolean)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    held record;
BEGIN
    held := hold_account(token, intended_instance, intended_account);
    IF held.person IS NULL THEN
        RETURN 'unauthorized';
    ELSIF changed_with(held.person, form) THEN
        -- The same request was sent twice, and the other one was faster.
        RETURN 'ok';
    ELSIF NOT EXISTS (SELECT FROM accounts a
            WHERE a.id = held.person AND a.password_hash = seen_hash) THEN
        RETURN 'changed';
    END IF;
    PERFORM set_password(held.person, new_hash, held.session, 'password_changed', NULL, form,
        can_send);
    RETURN 'ok';
END
$$;

-- For the operator of the host, who needs no email and no session.
CREATE FUNCTION recover_administrator(name text, new_hash text, can_send boolean)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    person uuid;
BEGIN
    SELECT a.id INTO person FROM accounts a
    WHERE lower(a.username) = lower(name) AND a.instance_admin FOR NO KEY UPDATE;
    IF person IS NULL THEN
        RETURN false;
    END IF;
    PERFORM set_password(person, new_hash, NULL, 'password_recovered', NULL, NULL, can_send);
    RETURN true;
END
$$;

-- Send a link to someone who says that they forgot their password. Whoever asked hears
-- nothing of what this finds. The pause and the most a day keep a stranger who knows a name
-- from filling its owner's mailbox.
CREATE FUNCTION request_reset(name bytea, pause interval, per_day bigint) RETURNS void
LANGUAGE plpgsql AS $$
DECLARE
    person uuid;
    address text;
    made uuid;
BEGIN
    SELECT a.id, a.email INTO person, address FROM accounts a
    WHERE sha256(convert_to(lower(a.username), 'UTF8')) = name AND a.email IS NOT NULL
        AND a.email_confirmed_at IS NOT NULL
    FOR NO KEY UPDATE;
    IF person IS NULL
        OR EXISTS (SELECT FROM password_resets r WHERE r.account_id = person
            AND r.made_by IS NULL AND r.created_at > clock_timestamp() - pause)
        OR (SELECT count(*) FROM password_resets r WHERE r.account_id = person
            AND r.made_by IS NULL
            AND r.created_at > clock_timestamp() - interval '1 day') >= per_day THEN
        RETURN;
    END IF;
    -- One that waits to be sent does not leave any more. One that was sent works until this
    -- one was sent too, see `reset_state`.
    UPDATE password_resets r SET ended = 'replaced', ended_at = clock_timestamp()
    WHERE r.account_id = person AND r.made_by IS NULL AND r.ended IS NULL
        AND NOT EXISTS (SELECT FROM invitation_emails e
            WHERE e.reset_id = r.id AND e.state IN ('handed_over', 'accepted', 'unknown'));
    INSERT INTO password_resets (account_id, expires_at)
    VALUES (person, clock_timestamp() + interval '1 hour') RETURNING id INTO made;
    INSERT INTO invitation_emails (kind, account_id, reset_id, recipient)
    VALUES ('reset', person, made, address);
    INSERT INTO account_events (account_id, what) VALUES (person, 'link_sent');
END
$$;

-- Look up the name that waits longest. False if none does. Whoever asked an hour ago has
-- given up or asked again.
CREATE FUNCTION next_reset_request(pause interval, per_day bigint) RETURNS boolean
LANGUAGE plpgsql AS $$
DECLARE
    whom bytea;
BEGIN
    SELECT q.subject INTO whom FROM reset_requests q
    WHERE q.at > clock_timestamp() - interval '1 hour'
    ORDER BY q.id LIMIT 1 FOR UPDATE SKIP LOCKED;
    IF whom IS NULL THEN
        RETURN false;
    END IF;
    -- Asking many times is asking once.
    DELETE FROM reset_requests WHERE id IN (SELECT q.id FROM reset_requests q
        WHERE q.subject = whom FOR UPDATE SKIP LOCKED);
    PERFORM request_reset(whom, pause, per_day);
    RETURN true;
END
$$;

-- What a link opens. One that was sent counts as in 020_what_a_link_still_opens.sql.
CREATE FUNCTION reset_behind(secret bytea) RETURNS uuid LANGUAGE sql STABLE AS $$
    SELECT r.id FROM password_resets r WHERE r.secret_hash = secret
    UNION ALL
    SELECT e.reset_id FROM invitation_emails e WHERE e.secret_hash = secret
        AND e.kind = 'reset' AND e.state IN ('handed_over', 'accepted', 'unknown')
$$;

CREATE FUNCTION reset_password(secret bytea, form bytea, new_hash text, can_send boolean)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    behind uuid := reset_behind(secret);
    held password_resets;
    state text;
BEGIN
    PERFORM FROM accounts a
    WHERE a.id = (SELECT r.account_id FROM password_resets r WHERE r.id = behind)
    FOR NO KEY UPDATE;
    -- Read again after waiting.
    SELECT * INTO held FROM password_resets r WHERE r.id = behind FOR UPDATE;
    IF held.id IS NULL THEN
        RETURN 'unknown';
    END IF;
    state := reset_state(held);
    IF state = 'used' AND held.form_hash = form THEN
        RETURN 'ok';
    ELSIF state <> 'open' THEN
        RETURN state;
    END IF;
    UPDATE password_resets r SET ended = 'used', ended_at = clock_timestamp(), form_hash = form
    WHERE r.id = held.id;
    PERFORM set_password(held.account_id, new_hash, NULL, 'password_reset', held.made_by, NULL,
        can_send);
    RETURN 'ok';
END
$$;

-- An instance administrator makes a link for someone who cannot get in, or cancels it
-- without a `secret`. Administrators do not do that to each other or to themselves.
-- `seen_hash` is what the administrator's own password was checked against.
CREATE FUNCTION manage_reset(token bytea, intended_instance text, intended_account text,
                             target text, secret bytea, seen_hash text, can_send boolean,
                             OUT outcome text, OUT link uuid)
LANGUAGE plpgsql AS $$
DECLARE
    administrator uuid := (hold_account(token, intended_instance, intended_account)).person;
    person uuid;
    made password_resets;
BEGIN
    IF administrator IS NULL THEN
        outcome := 'unauthorized';
        RETURN;
    ELSIF NOT (SELECT a.instance_admin FROM accounts a WHERE a.id = administrator) THEN
        outcome := 'forbidden';
        RETURN;
    ELSIF secret IS NOT NULL AND NOT EXISTS (SELECT FROM accounts a
            WHERE a.id = administrator AND a.password_hash = seen_hash) THEN
        outcome := 'changed';
        RETURN;
    END IF;
    SELECT a.id INTO person FROM accounts a
    WHERE a.id::text = target AND NOT a.instance_admin FOR NO KEY UPDATE;
    IF person IS NULL THEN
        outcome := 'forbidden';
        RETURN;
    END IF;
    IF secret IS NULL THEN
        UPDATE password_resets r SET ended = 'cancelled', ended_at = clock_timestamp()
        WHERE r.account_id = person AND r.made_by IS NOT NULL AND r.ended IS NULL;
        IF FOUND THEN
            INSERT INTO account_events (account_id, what, by)
            VALUES (person, 'link_cancelled', administrator);
        END IF;
        outcome := 'ok';
        RETURN;
    END IF;
    -- A retry after a lost reply finds the link it made, whatever became of it since.
    SELECT * INTO made FROM password_resets r WHERE r.secret_hash = secret;
    IF FOUND THEN
        link := made.id;
        outcome := CASE WHEN made.account_id <> person OR made.made_by <> administrator
            THEN 'reused' WHEN reset_state(made) = 'open' THEN 'ok' ELSE 'changed' END;
        RETURN;
    END IF;
    UPDATE password_resets r SET ended = 'replaced', ended_at = clock_timestamp()
    WHERE r.account_id = person AND r.ended IS NULL;
    INSERT INTO password_resets (account_id, made_by, secret_hash, expires_at)
    VALUES (person, administrator, secret, clock_timestamp() + interval '1 day')
    RETURNING id INTO link;
    INSERT INTO account_events (account_id, what, by) VALUES (person, 'link_made', administrator);
    PERFORM tell_account(person, 'link_made', can_send);
    outcome := 'ok';
END
$$;

-- End the links that went to an address which is not the one any more.
CREATE FUNCTION end_emailed_resets(person uuid) RETURNS void LANGUAGE sql AS $$
    UPDATE password_resets r SET ended = 'replaced', ended_at = clock_timestamp()
    WHERE r.account_id = person AND r.made_by IS NULL AND r.ended IS NULL
$$;

-- Send a code to `address`, or forget the one there is without an address.
CREATE FUNCTION set_address(token bytea, intended_instance text, intended_account text,
                            seen_hash text, address text, can_send boolean)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    held record;
    own accounts;
    waiting address_codes;
    allowed record;
BEGIN
    held := hold_account(token, intended_instance, intended_account);
    IF held.person IS NULL THEN
        RETURN 'unauthorized';
    END IF;
    SELECT * INTO own FROM accounts a WHERE a.id = held.person;
    IF own.password_hash <> seen_hash THEN
        RETURN 'changed';
    ELSIF address IS NULL THEN
        DELETE FROM address_codes c WHERE c.account_id = own.id;
        IF own.email IS NOT NULL THEN
            PERFORM tell_account(own.id, 'address_changed', can_send);
            PERFORM end_emailed_resets(own.id);
            UPDATE accounts a SET email = NULL, email_confirmed_at = NULL WHERE a.id = own.id;
            INSERT INTO account_events (account_id, what) VALUES (own.id, 'email_removed');
        END IF;
        RETURN 'ok';
    ELSIF own.email = address AND own.email_confirmed_at IS NOT NULL THEN
        DELETE FROM address_codes c WHERE c.account_id = own.id;
        RETURN 'ok';
    ELSIF NOT can_send THEN
        RETURN 'cannot_send';
    END IF;
    SELECT * INTO waiting FROM address_codes c WHERE c.account_id = own.id;
    -- The same request again, or an impatient person. Not someone who saw that it failed.
    IF waiting.address = address AND waiting.created_at > clock_timestamp() - interval '1 minute'
        AND EXISTS (SELECT FROM invitation_emails e WHERE e.code_id = waiting.id
            AND delivery_state(e) IN ('queued', 'sending', 'accepted')) THEN
        RETURN 'ok';
    END IF;
    allowed := reserve_attempt('code', convert_to(own.id::text, 'UTF8'), 3, 10);
    IF allowed.attempt IS NULL THEN
        RETURN 'email_limit';
    END IF;
    DELETE FROM address_codes c WHERE c.account_id = own.id;
    INSERT INTO address_codes (account_id, address) VALUES (own.id, address)
    RETURNING * INTO waiting;
    INSERT INTO invitation_emails (kind, account_id, code_id, recipient)
    VALUES ('code', own.id, waiting.id, address);
    RETURN 'ok';
END
$$;

-- The address is theirs once they type what was sent there. After `most` wrong ones the code
-- is worth nothing.
CREATE FUNCTION confirm_address(token bytea, intended_instance text, intended_account text,
                                code text, most integer, can_send boolean)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    held record;
    waiting address_codes;
    before text;
BEGIN
    held := hold_account(token, intended_instance, intended_account);
    IF held.person IS NULL THEN
        RETURN 'unauthorized';
    END IF;
    UPDATE address_codes c SET tries = c.tries + 1
    WHERE c.account_id = held.person AND c.expires_at > clock_timestamp()
    RETURNING * INTO waiting;
    IF waiting.id IS NULL THEN
        RETURN 'expired';
    ELSIF NOT EXISTS (SELECT FROM invitation_emails e
            WHERE e.code_id = waiting.id AND e.state IN ('handed_over', 'accepted', 'unknown')
                AND e.secret_hash = sha256(convert_to(e.id::text || ':' || code, 'UTF8'))) THEN
        IF waiting.tries < most THEN
            RETURN 'wrong';
        END IF;
        DELETE FROM address_codes c WHERE c.id = waiting.id;
        RETURN 'expired';
    END IF;
    SELECT a.email INTO before FROM accounts a
    WHERE a.id = held.person AND a.email_confirmed_at IS NOT NULL;
    IF before IS NOT NULL THEN
        PERFORM tell_account(held.person, 'address_changed', can_send);
    END IF;
    PERFORM end_emailed_resets(held.person);
    UPDATE accounts a SET email = waiting.address, email_confirmed_at = clock_timestamp()
    WHERE a.id = held.person;
    DELETE FROM address_codes c WHERE c.id = waiting.id;
    INSERT INTO account_events (account_id, what) VALUES (held.person, 'email_confirmed');
    RETURN 'ok';
END
$$;
