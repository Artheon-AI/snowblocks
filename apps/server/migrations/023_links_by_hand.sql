-- Snowblocks sends nothing by itself. People hand over invitations and links for a new
-- password, and nobody has to prove an address. docs/adr/0004-accounts-and-sign-in.md
-- says why. So the queue, the codes and the requests for a link go, and the functions
-- below lose what they did for them.

-- A link that somebody asked for by themselves was never made by an administrator.
DROP TRIGGER discard_emails ON password_resets;
DELETE FROM password_resets WHERE made_by IS NULL;
DELETE FROM account_events WHERE what IN ('link_sent', 'email_confirmed', 'email_removed');

DROP TRIGGER discard_emails ON invitations;
DROP FUNCTION manage_invitation, emails_today, invitation_behind, next_email, claim_email,
    hand_over_email, settle_email, hold_email, email_stands, forget_recipients,
    discard_emails, discard_reset_emails, request_reset, next_reset_request, reset_behind,
    tell_account, end_emailed_resets, set_address, confirm_address, set_password,
    change_password, recover_administrator, reset_password, manage_reset, reset_state;
DROP TABLE address_codes, reset_requests;
DROP FUNCTION discard_code_emails, discard_account_emails, announce_reset_request;

-- As in 020_what_a_link_still_opens.sql, without the messages.
CREATE OR REPLACE FUNCTION people_mark(workspace uuid, reader uuid, reader_role text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT md5(concat_ws('/',
        (SELECT string_agg(m.id::text || m.role, ',' ORDER BY m.id) FROM memberships m
         WHERE m.account_id = (SELECT r.account_id FROM memberships r WHERE r.id = reader)),
        CASE WHEN reader_role IN ('owner', 'admin') THEN concat_ws('/',
            (SELECT string_agg(m.id::text || m.role, ',' ORDER BY m.id) FROM memberships m
             WHERE m.workspace_id = workspace),
            (SELECT string_agg(i.id::text || invitation_state(i), ',' ORDER BY i.id)
             FROM invitations i WHERE i.workspace_id = workspace
                AND coalesce(i.ended_at, i.expires_at) > now() - interval '7 days')) END))
$$;

DROP FUNCTION delivery_state;
DROP TABLE invitation_emails;
DROP FUNCTION announce_email;

ALTER TABLE accounts DROP COLUMN email_confirmed_at;
-- Every link was made by an administrator now, and one account has one at a time.
ALTER TABLE password_resets
    DROP CONSTRAINT password_resets_check1,
    ALTER COLUMN made_by SET NOT NULL,
    ALTER COLUMN secret_hash SET NOT NULL;
DROP INDEX open_resets;
CREATE UNIQUE INDEX open_resets ON password_resets (account_id) WHERE ended IS NULL;
ALTER TABLE account_events
    DROP CONSTRAINT account_events_what_check,
    ADD CONSTRAINT account_events_what_check CHECK (what IN ('password_changed',
        'password_reset', 'password_recovered', 'link_made', 'link_cancelled'));

-- As in 018_invitations.sql.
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

CREATE OR REPLACE FUNCTION hold_invitation(secret bytea) RETURNS invitations
LANGUAGE plpgsql AS $$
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

CREATE FUNCTION reset_state(r password_resets) RETURNS text LANGUAGE sql VOLATILE AS $$
    SELECT CASE WHEN r.ended IS NOT NULL THEN r.ended
        WHEN r.expires_at <= clock_timestamp() THEN 'expired' ELSE 'open' END
$$;

-- What nobody needs any more. It holds no account, so it leaves whatever someone else holds
-- for the next time.
CREATE FUNCTION forget_old_attempts() RETURNS void LANGUAGE sql AS $$
    DELETE FROM password_resets WHERE id IN (SELECT r.id FROM password_resets r
        WHERE r.expires_at < clock_timestamp() - interval '30 days' FOR UPDATE SKIP LOCKED);
    DELETE FROM attempts WHERE id IN (SELECT a.id FROM attempts a
        WHERE a.forget_at <= clock_timestamp() FOR UPDATE SKIP LOCKED)
$$;

-- The one way a password changes. The caller holds the account. Whatever else could get
-- someone in ends with the old password: every session but `kept`, the approval of a desktop
-- app that `kept` gave and nobody used, and an open link.
CREATE FUNCTION set_password(person uuid, new_hash text, kept uuid, happened text, actor uuid,
                             form bytea)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    UPDATE accounts a SET password_hash = new_hash WHERE a.id = person;
    DELETE FROM sessions s WHERE s.account_id = person AND s.id IS DISTINCT FROM kept;
    DELETE FROM client_grants g WHERE g.session_id = kept;
    UPDATE password_resets r SET ended = 'replaced', ended_at = clock_timestamp()
    WHERE r.account_id = person AND r.ended IS NULL;
    INSERT INTO account_events (account_id, what, by, form_hash)
    VALUES (person, happened, actor, form);
END
$$;

-- `seen_hash` is what the current password was checked against.
CREATE FUNCTION change_password(token bytea, intended_instance text, intended_account text,
                                seen_hash text, form bytea, new_hash text)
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
    PERFORM set_password(held.person, new_hash, held.session, 'password_changed', NULL, form);
    RETURN 'ok';
END
$$;

-- For the operator of the host, who needs no session.
CREATE FUNCTION recover_administrator(name text, new_hash text)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    person uuid;
BEGIN
    SELECT a.id INTO person FROM accounts a
    WHERE lower(a.username) = lower(name) AND a.instance_admin FOR NO KEY UPDATE;
    IF person IS NULL THEN
        RETURN false;
    END IF;
    PERFORM set_password(person, new_hash, NULL, 'password_recovered', NULL, NULL);
    RETURN true;
END
$$;

CREATE FUNCTION reset_password(secret bytea, form bytea, new_hash text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    held password_resets;
    state text;
BEGIN
    PERFORM FROM accounts a
    WHERE a.id = (SELECT r.account_id FROM password_resets r WHERE r.secret_hash = secret)
    FOR NO KEY UPDATE;
    -- Read again after waiting.
    SELECT * INTO held FROM password_resets r WHERE r.secret_hash = secret FOR UPDATE;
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
    PERFORM set_password(held.account_id, new_hash, NULL, 'password_reset', held.made_by, NULL);
    RETURN 'ok';
END
$$;

-- An instance administrator makes a link for someone who cannot get in, or cancels it
-- without a `secret`. Administrators do not do that to each other or to themselves.
-- `seen_hash` is what the administrator's own password was checked against.
CREATE FUNCTION manage_reset(token bytea, intended_instance text, intended_account text,
                             target text, secret bytea, seen_hash text,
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
        WHERE r.account_id = person AND r.ended IS NULL;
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
    outcome := 'ok';
END
$$;
