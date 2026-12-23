CREATE TABLE accounts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    username text NOT NULL,
    password_hash text NOT NULL,
    email text,
    instance_admin boolean NOT NULL DEFAULT false
);

CREATE UNIQUE INDEX account_username ON accounts (lower(username));

CREATE TABLE sessions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
    token_hash bytea UNIQUE NOT NULL,
    expires_at timestamptz NOT NULL
);
