-- Every account has a username and an email address, and signs in with either.
-- docs/adr/0004-accounts-and-sign-in.md says why.

-- Only a person can say what their address is, so an account without one cannot be carried
-- over. src/instance.rs turns this code into what the operator reads.
DO $$
BEGIN
    IF EXISTS (SELECT FROM accounts WHERE email IS NULL)
        OR EXISTS (SELECT FROM accounts GROUP BY lower(email) HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'an account has no email address of its own' USING ERRCODE = 'SB001';
    END IF;
END
$$;
ALTER TABLE accounts ALTER COLUMN email SET NOT NULL;
CREATE UNIQUE INDEX account_email ON accounts (lower(email));

ALTER TABLE account_events
    DROP CONSTRAINT account_events_what_check,
    ADD CONSTRAINT account_events_what_check CHECK (what IN ('password_changed',
        'password_reset', 'password_recovered', 'email_changed', 'link_made',
        'link_cancelled'));

-- As in 020_what_a_link_still_opens.sql, with an address.
DROP FUNCTION join_with_invitation;
CREATE FUNCTION join_with_invitation(secret bytea, form bytea, new_username text, new_email text,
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
    INSERT INTO accounts (username, email, password_hash)
    VALUES (new_username, new_email, new_password_hash)
    ON CONFLICT DO NOTHING RETURNING id INTO newcomer;
    IF newcomer IS NULL THEN
        RETURN CASE WHEN EXISTS (SELECT FROM accounts a WHERE lower(a.username) = lower(new_username))
            THEN 'username_taken' ELSE 'email_taken' END;
    END IF;
    INSERT INTO sessions (account_id, token_hash, expires_at, device)
    VALUES (newcomer, new_token, clock_timestamp() + interval '30 days', new_device);
    PERFORM spend_invitation(held, newcomer);
    UPDATE invitations i SET form_hash = form WHERE i.id = held.id;
    RETURN 'ok';
END
$$;

-- `seen_hash` is what the current password was checked against. No session ends, because the
-- password stays. Whoever repeats it after a lost reply has that address already.
CREATE FUNCTION change_email(token bytea, intended_instance text, intended_account text,
                             seen_hash text, new_email text)
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
    person uuid := (hold_account(token, intended_instance, intended_account)).person;
    own accounts;
BEGIN
    IF person IS NULL THEN
        RETURN 'unauthorized';
    END IF;
    SELECT * INTO own FROM accounts a WHERE a.id = person;
    IF own.password_hash <> seen_hash THEN
        RETURN 'changed';
    ELSIF own.email = new_email THEN
        RETURN 'ok';
    END IF;
    BEGIN
        UPDATE accounts a SET email = new_email WHERE a.id = person;
    EXCEPTION WHEN unique_violation THEN
        RETURN 'taken';
    END;
    INSERT INTO account_events (account_id, what) VALUES (person, 'email_changed');
    RETURN 'ok';
END
$$;
