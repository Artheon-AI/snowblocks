-- How a terminal signs in: it shows a link and a code, and someone allows it in a browser.
-- docs/accounts.md says what a request is worth. The session it gives keeps a digest of the
-- secret in `sessions.client_proof`, so that a second collection finds it and ends it.

CREATE TABLE terminal_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- What the link carries. It leads to the request and never collects a session.
    link_hash bytea UNIQUE NOT NULL,
    -- For people to compare. Nothing is looked up by it.
    code text NOT NULL,
    -- The digest of the secret that stays in the terminal. Only the secret collects a session.
    challenge bytea UNIQUE NOT NULL,
    -- What the terminal calls itself.
    name text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL,
    refused_at timestamptz,
    -- The browser session that allowed it. An allowed request ends with that session.
    session_id uuid REFERENCES sessions ON DELETE CASCADE,
    collected_at timestamptz,
    -- When the terminal last asked, so that one that asks too often can be told so.
    asked_at timestamptz,
    CHECK (refused_at IS NULL OR session_id IS NULL),
    CHECK (collected_at IS NULL OR session_id IS NOT NULL)
);
CREATE INDEX terminal_requests_by_expiry ON terminal_requests (expires_at);
CREATE INDEX terminal_requests_by_session ON terminal_requests (session_id);

-- What a request is worth now. This is not stored, because time alone can end it.
CREATE FUNCTION terminal_request_state(r terminal_requests) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN r.collected_at IS NOT NULL THEN 'used'
        WHEN r.refused_at IS NOT NULL THEN 'refused'
        WHEN r.expires_at <= statement_timestamp() THEN 'expired'
        WHEN r.session_id IS NOT NULL THEN 'allowed' ELSE 'open' END
$$;
