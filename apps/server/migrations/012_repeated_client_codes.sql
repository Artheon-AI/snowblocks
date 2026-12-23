-- Marks a session issued to a native client with the code it was issued for,
-- bound to the client that proved it. Browser sessions have none.
ALTER TABLE sessions ADD COLUMN client_proof bytea UNIQUE;

CREATE OR REPLACE FUNCTION exchange_client_grant(code bytea, proof text, return_port integer,
                                                 token bytea, client text)
RETURNS boolean LANGUAGE plpgsql AS $$
DECLARE
    approver uuid;
    spent client_grants;
    proven bytea := sha256(code || convert_to(proof || ':' || return_port, 'UTF8'));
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
    IF NOT FOUND THEN
        -- RFC 6749, section 4.1.2. The same client asking again never received
        -- the session, or someone else holds its secrets. Either way it ends.
        DELETE FROM sessions s WHERE s.client_proof = proven;
        RETURN false;
    END IF;
    IF spent.expires_at <= clock_timestamp()
       OR spent.challenge <> proof OR spent.port <> return_port THEN
        RETURN false;
    END IF;
    INSERT INTO sessions (account_id, token_hash, expires_at, device, client_proof)
    VALUES (approver, token, now() + interval '30 days', client, proven);
    RETURN true;
END
$$;
