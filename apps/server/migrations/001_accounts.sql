-- The installation, the accounts on it and every way into one of them.
-- docs/adr/0004-accounts-and-sign-in.md says why it works like this.

CREATE TABLE installation (
    -- Every client names it, so that it never talks to another installation by accident.
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- Setup is open until someone claims the installation, and never again.
    claimed boolean NOT NULL DEFAULT false,
    setup_code_hash bytea,
    setup_expires_at timestamptz,
    CHECK ((setup_code_hash IS NULL) = (setup_expires_at IS NULL)),
    CHECK (NOT claimed OR setup_code_hash IS NULL)
);
-- Every row would have the same index key, so only one can exist.
CREATE UNIQUE INDEX one_installation ON installation ((true));
INSERT INTO installation DEFAULT VALUES;

-- Someone signs in with either name, and upper and lower case make no difference.
CREATE TABLE accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username text NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL,
    instance_admin boolean NOT NULL DEFAULT false
);
CREATE UNIQUE INDEX account_username ON accounts (lower(username));
CREATE UNIQUE INDEX account_email ON accounts (lower(email));

CREATE TABLE sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
    token_hash bytea UNIQUE NOT NULL,
    expires_at timestamptz NOT NULL,
    device text NOT NULL DEFAULT 'Browser',
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- The code that a desktop app exchanged for this session, bound to the app that proved
    -- it. When the same code comes again, this session ends. A browser has none.
    client_proof bytea UNIQUE
);
CREATE INDEX sessions_by_account ON sessions (account_id);
CREATE INDEX sessions_by_expiry ON sessions (expires_at);

-- A browser session approved a desktop app, which has not come for its own session yet. One
-- at a time, and it ends with the session that gave it.
CREATE TABLE client_grants (
    session_id uuid PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,
    code_hash bytea UNIQUE NOT NULL,
    challenge text NOT NULL,
    port integer NOT NULL,
    expires_at timestamptz NOT NULL
);

-- A link that sets a new password without the old one. It carries 128 random bits, and only
-- a digest is kept.
CREATE TABLE password_resets (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
    -- The instance administrator.
    made_by uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
    secret_hash bytea UNIQUE NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL,
    ended text CHECK (ended IN ('used', 'replaced', 'cancelled')),
    ended_at timestamptz,
    -- The form that used it. When its answer got lost, the same form may ask again.
    form_hash bytea,
    CHECK ((ended IS NULL) = (ended_at IS NULL))
);
CREATE UNIQUE INDEX open_resets ON password_resets (account_id) WHERE ended IS NULL;
CREATE INDEX resets_of_account ON password_resets (account_id, created_at);

-- What happened to the ways into an account, for the person it belongs to.
CREATE TABLE account_events (
    id bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
    account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
    what text NOT NULL CHECK (what IN ('password_changed', 'password_reset',
        'password_recovered', 'email_changed', 'link_made', 'link_cancelled')),
    -- The form that changed the password, so that it is known when it is sent again.
    form_hash bytea,
    -- The instance administrator who had a hand in it.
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

-- What many queries share. None of these functions writes, and none is VOLATILE. Such a
-- function would look at the database again, and then one statement mixes two moments.
-- They take the time from `statement_timestamp()`. In a turn that is after the wait, while
-- `now()` is before it.

-- Whether someone is signed in to the account that they mean, on the installation they mean.
CREATE FUNCTION active_session(token bytea, intended_instance text, intended_account text)
RETURNS TABLE (id uuid, account_id uuid) LANGUAGE sql STABLE AS $$
    SELECT s.id, s.account_id
    FROM sessions s, installation i
    WHERE s.token_hash = token AND s.expires_at > statement_timestamp()
      AND i.id::text = intended_instance AND s.account_id::text = intended_account
$$;

-- What a link is worth now. This is not stored, because time alone can end it.
CREATE FUNCTION reset_state(r password_resets) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN r.ended IS NOT NULL THEN r.ended
        WHEN r.expires_at <= statement_timestamp() THEN 'expired' ELSE 'open' END
$$;

-- Whether the password in place is the one that this form set.
CREATE FUNCTION changed_with(person uuid, form bytea) RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT v.form_hash = form FROM account_events v
        WHERE v.account_id = person
            AND v.what IN ('password_changed', 'password_reset', 'password_recovered')
        ORDER BY v.id DESC LIMIT 1), false)
$$;
