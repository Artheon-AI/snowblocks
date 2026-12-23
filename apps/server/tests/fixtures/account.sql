-- An existing administrator and session before durable claim state was added.
INSERT INTO accounts (id, username, password_hash, instance_admin)
VALUES ('9321fe61-a991-4889-89f2-263c89bb6a87', 'summit', 'disabled', true);

INSERT INTO sessions (account_id, token_hash, expires_at)
VALUES ('9321fe61-a991-4889-89f2-263c89bb6a87', sha256('synthetic-session'::bytea), now() + interval '1 day');
