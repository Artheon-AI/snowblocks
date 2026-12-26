WITH consumed AS (
    UPDATE installation SET claimed = true, setup_code_hash = NULL, setup_expires_at = NULL
    WHERE id::text = $1 AND NOT claimed AND setup_code_hash = $2
        AND setup_expires_at > clock_timestamp()
    RETURNING id
), administrator AS (
    INSERT INTO accounts (username, name, password_hash, email, instance_admin)
    SELECT $3, $3, $4, $5, true FROM consumed RETURNING id
)
INSERT INTO sessions (account_id, token_hash, expires_at, device, client_proof, kind)
SELECT id, $6, now() + interval '30 days', $7, $8,
    CASE WHEN $8::bytea IS NULL THEN 'browser' ELSE 'desktop' END FROM administrator;
