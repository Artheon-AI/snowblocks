-- Programs that work for a person, such as Claude Code. Each registers itself, someone allows it
-- in a browser, and it renews its access by itself from then on.
-- docs/adr/0011-agents.md says why it works like this.

-- Anyone can register a program, so this says nothing about who it is. One without access is
-- deleted after a day, see `accounts/limits.rs`.
CREATE TABLE agent_clients (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    -- The address of the instance where it registered. It is worth nothing at another one.
    address text NOT NULL,
    -- What it calls itself.
    name text NOT NULL,
    -- Where it may ask to be sent back to.
    redirects text[] NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX agent_clients_by_time ON agent_clients (created_at);

-- A program asks someone to allow it.
CREATE TABLE agent_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    client_id uuid NOT NULL REFERENCES agent_clients,
    -- What the link of the page carries.
    link_hash bytea UNIQUE NOT NULL,
    redirect text NOT NULL,
    -- The program proves with it that the code is for it (RFC 7636).
    challenge text NOT NULL,
    -- Its own text, which it wants back.
    state text,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL,
    refused_at timestamptz,
    -- The browser session that allowed it. An allowed request ends with that session.
    session_id uuid REFERENCES sessions ON DELETE CASCADE,
    code_hash bytea UNIQUE,
    code_expires_at timestamptz,
    used_at timestamptz,
    CHECK (refused_at IS NULL OR session_id IS NULL),
    CHECK ((session_id IS NULL) = (code_hash IS NULL)),
    CHECK ((code_hash IS NULL) = (code_expires_at IS NULL)),
    CHECK (used_at IS NULL OR session_id IS NOT NULL)
);
CREATE INDEX agent_requests_by_expiry ON agent_requests (expires_at);
CREATE INDEX agent_requests_by_session ON agent_requests (session_id);
CREATE INDEX agent_requests_by_client ON agent_requests (client_id);

-- What a request is worth now. This is not stored, because time alone can end it.
CREATE FUNCTION agent_request_state(r agent_requests) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN r.used_at IS NOT NULL THEN 'used'
        WHEN r.refused_at IS NOT NULL THEN 'refused'
        WHEN r.session_id IS NOT NULL THEN 'allowed'
        WHEN r.expires_at <= statement_timestamp() THEN 'expired' ELSE 'open' END
$$;

-- An agent that someone allowed. It acts for this account at the address where it registered.
CREATE TABLE agents (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
    client_id uuid NOT NULL REFERENCES agent_clients,
    -- The website that has the access. Without one it is a program on the person's machine.
    goes_to text,
    -- The code it came with. When that comes again, the access ends.
    code_hash bytea UNIQUE NOT NULL,
    -- The part that stays the same in everything it renews with. So one that was used before is
    -- still known, and the access ends.
    family_hash bytea UNIQUE NOT NULL,
    -- What it renews with next, once.
    renewal_hash bytea NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- To the minute.
    used_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX agents_of_account ON agents (account_id);
CREATE INDEX agents_by_client ON agents (client_id);
CREATE INDEX agents_by_use ON agents (used_at);

-- Its access is a session of an hour. `token_hash` is not the digest of what the agent has, so
-- that nothing but `/mcp` takes it, see `agents/access.rs`.
ALTER TABLE sessions ADD COLUMN agent_id uuid REFERENCES agents ON DELETE CASCADE;
ALTER TABLE sessions ADD CONSTRAINT agent_sessions CHECK ((kind = 'agent') = (agent_id IS NOT NULL));
CREATE INDEX sessions_of_agent ON sessions (agent_id);
