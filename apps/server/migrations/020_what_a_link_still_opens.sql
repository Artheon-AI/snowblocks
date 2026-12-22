-- What a link still opens, and what everyone hears about it.

-- The form that spent an invitation, as a digest of 128 random bits that only the page
-- with that form knows. Its answer can get lost, and then the same page sends it again.
-- Without them a used link says only that it was used, whatever name or password comes
-- with it. So an old link neither tells whose account it made nor helps to guess a password.
ALTER TABLE invitations ADD COLUMN form_hash bytea;

-- As in 018_invitations.sql, and remember the form.
DROP FUNCTION join_with_invitation;
CREATE FUNCTION join_with_invitation(secret bytea, form bytea, new_username text,
                                     new_password_hash text, new_token bytea, new_device text,
                                     current_token bytea)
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
    UPDATE invitations i SET form_hash = form WHERE i.id = held.id;
    RETURN 'ok';
END
$$;

-- As in 019_invitation_emails.sql, but a link that was sent counts only while its message
-- may have left. Whatever ends an attempt before that, or after the mail server said that
-- it did not take the message, ends the link by leaving these states. So no place that ends
-- an attempt can forget it. `handed_over` is saved before the message leaves.
CREATE OR REPLACE FUNCTION invitation_behind(secret bytea) RETURNS uuid
LANGUAGE sql STABLE AS $$
    SELECT i.id FROM invitations i WHERE i.secret_hash = secret
    UNION ALL
    SELECT e.invitation_id FROM invitation_emails e
    WHERE e.secret_hash = secret AND e.state IN ('handed_over', 'accepted', 'unknown')
$$;

-- As in 019_invitation_emails.sql, but an email is over once someone asked for a newer one.
-- An answer can come after the lease, when managers were told that nobody knows and sent
-- it again. If the late answer is to try later, that newer one already does.
DROP FUNCTION settle_email;
CREATE FUNCTION settle_email(target uuid, mine uuid, became text, why text, pause interval)
RETURNS void LANGUAGE plpgsql AS $$
BEGIN
    -- Nobody asks for a newer one between looking for it and what is written here. As in
    -- `hold_email`, except that an invitation that ended has an outcome too.
    PERFORM FROM workspaces w
    WHERE w.id = (SELECT e.workspace_id FROM invitation_emails e WHERE e.id = target)
    FOR NO KEY UPDATE;
    UPDATE invitation_emails e SET
        state = CASE
            WHEN became <> 'queued' THEN became
            -- Its invitation can have ended while the mail server was thinking.
            WHEN e.recipient IS NULL THEN 'dropped'
            WHEN EXISTS (SELECT FROM invitation_emails newer
                WHERE newer.invitation_id = e.invitation_id AND newer.turn > e.turn) THEN 'failed'
            ELSE 'queued' END,
        problem = why, due_at = clock_timestamp() + pause, claim = NULL, claimed_until = NULL,
        -- An attempt that was put back without a problem does not count.
        attempts = e.attempts - (became = 'queued' AND why IS NULL)::integer
    WHERE e.id = target AND e.claim = mine;
END
$$;

-- Another role changes what a team looks like and which of its invitations work. Everyone
-- in the workspace looks again, and only managers are told, see `people_mark`.
CREATE TRIGGER announce_role_to_team AFTER UPDATE OF role ON memberships
    FOR EACH ROW WHEN (OLD.role IS DISTINCT FROM NEW.role)
    EXECUTE FUNCTION announce('workspace_id');

-- As in 019_invitation_emails.sql. A manager also hears of other people's roles, and of
-- what an invitation is worth now. That changes with the role of whoever made it, and by
-- itself when it runs out, which a waiting page hears at its next answer.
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
                AND coalesce(i.ended_at, i.expires_at) > now() - interval '7 days'),
            (SELECT string_agg(concat(e.id, delivery_state(e), e.attempts), ',' ORDER BY e.turn)
             FROM invitation_emails e JOIN invitations i ON i.id = e.invitation_id
             WHERE i.workspace_id = workspace
                AND coalesce(i.ended_at, i.expires_at) > now() - interval '7 days')) END))
$$;
