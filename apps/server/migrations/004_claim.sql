ALTER TABLE installation
    ADD COLUMN claimed boolean NOT NULL DEFAULT false,
    ADD COLUMN setup_code_hash bytea,
    ADD COLUMN setup_expires_at timestamptz,
    ADD CHECK ((setup_code_hash IS NULL) = (setup_expires_at IS NULL)),
    ADD CHECK (NOT claimed OR setup_code_hash IS NULL);

-- Never reopen setup for an installation that already has accounts.
UPDATE installation SET claimed = EXISTS (SELECT FROM accounts);
