ALTER TABLE sessions
    ADD COLUMN device text NOT NULL DEFAULT 'Browser',
    ADD COLUMN created_at timestamptz;
ALTER TABLE sessions ALTER COLUMN created_at SET DEFAULT clock_timestamp();
CREATE INDEX sessions_by_account ON sessions(account_id);

-- Match the intended destination against the live session on each operation.
CREATE FUNCTION active_session(token bytea, intended_instance text, intended_account text)
RETURNS TABLE (id uuid, account_id uuid) LANGUAGE sql STABLE AS $$
    SELECT s.id, s.account_id
    FROM sessions s, installation i
    WHERE s.token_hash = token AND s.expires_at > statement_timestamp()
      AND i.id::text = intended_instance AND s.account_id::text = intended_account
$$;
