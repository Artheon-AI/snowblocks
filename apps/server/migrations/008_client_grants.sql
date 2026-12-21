-- One pending approval per browser session. Ending that session, or every
-- session during recovery, also voids an approval that nobody has used.
CREATE TABLE client_grants (
    session_id uuid PRIMARY KEY REFERENCES sessions ON DELETE CASCADE,
    code_hash bytea UNIQUE NOT NULL,
    challenge text NOT NULL,
    port integer NOT NULL,
    expires_at timestamptz NOT NULL
);

CREATE FUNCTION exchange_client_grant(code bytea, proof text, return_port integer,
                                      token bytea, client text)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    approver uuid;
    spent client_grants;
BEGIN
    -- Take the same account lock as recovery, then read the grant again.
    SELECT a.id INTO approver
    FROM client_grants g JOIN sessions s ON s.id = g.session_id
    JOIN accounts a ON a.id = s.account_id
    WHERE g.code_hash = code FOR UPDATE OF a;
    -- Any attempt spends the code, including one with the wrong proof.
    DELETE FROM client_grants g USING sessions s
    WHERE g.code_hash = code AND s.id = g.session_id
      AND s.expires_at > clock_timestamp()
    RETURNING g.* INTO spent;
    IF NOT FOUND OR spent.expires_at <= clock_timestamp()
       OR spent.challenge <> proof OR spent.port <> return_port THEN
        RETURN false;
    END IF;
    INSERT INTO sessions (account_id, token_hash, expires_at, device)
    VALUES (approver, token, now() + interval '30 days', client);
    RETURN true;
END
$$;
