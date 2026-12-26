-- Every session says what it is, because only a browser may let someone else in.
-- docs/adr/0011-agents.md says why.

ALTER TABLE sessions ADD COLUMN kind text
    CHECK (kind IN ('browser', 'desktop', 'terminal', 'agent'));
-- Until now a session said so by how it began. Only a browser began without a proof.
UPDATE sessions SET kind = CASE WHEN client_proof IS NULL THEN 'browser'
    WHEN device LIKE 'CLI on %' THEN 'terminal' ELSE 'desktop' END
    WHERE true;
-- Without a default, so that whatever begins a session has to say it.
ALTER TABLE sessions ALTER COLUMN kind SET NOT NULL;

COMMENT ON COLUMN sessions.client_proof IS
    'What a desktop app or a terminal used once for this session. When it comes again, the session ends.';
