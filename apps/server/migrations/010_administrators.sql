-- An instance can have several administrators with the same powers, and always keeps one.
-- docs/adr/0004-accounts-and-sign-in.md says why it works like this.

-- Whoever stops being one waits here for anyone else who does, and then sees what they left. Each
-- statement in a function like this one looks at the database again. Without the lock two could
-- stop at the same moment, because neither sees what the other has not committed yet.
CREATE FUNCTION keep_administrator() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM FROM installation FOR NO KEY UPDATE;
    IF NOT EXISTS (SELECT FROM accounts WHERE instance_admin) THEN
        RAISE EXCEPTION 'An instance keeps at least one administrator'
            USING ERRCODE = 'check_violation', CONSTRAINT = 'keeps_administrator';
    END IF;
    RETURN NULL;
END
$$;
CREATE TRIGGER keep_administrator AFTER UPDATE OF instance_admin ON accounts
    FOR EACH ROW WHEN (OLD.instance_admin AND NOT NEW.instance_admin)
    EXECUTE FUNCTION keep_administrator();
CREATE TRIGGER keep_administrator_account AFTER DELETE ON accounts
    FOR EACH ROW WHEN (OLD.instance_admin) EXECUTE FUNCTION keep_administrator();

-- Links that someone made end when they stop being an administrator.
CREATE INDEX open_resets_by_maker ON password_resets (made_by) WHERE ended IS NULL;

ALTER TABLE account_events DROP CONSTRAINT account_events_what_check;
ALTER TABLE account_events ADD CONSTRAINT account_events_what_check
    CHECK (what IN ('password_changed', 'password_reset', 'password_recovered', 'email_changed',
        'link_made', 'link_cancelled', 'administrator_made', 'administrator_removed'));

-- The page of whoever becomes one or stops being one looks again at once, see `people_mark`.
CREATE TRIGGER announce_administrator AFTER UPDATE OF instance_admin ON accounts
    FOR EACH ROW WHEN (OLD.instance_admin IS DISTINCT FROM NEW.instance_admin)
    EXECUTE FUNCTION announce('id');

-- As in 002_workspaces.sql, and it also changes when the reader starts or stops administering the
-- instance.
CREATE OR REPLACE FUNCTION people_mark(workspace uuid, reader uuid, reader_role text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT md5(concat_ws('/',
        (SELECT a.instance_admin::text FROM memberships r JOIN accounts a ON a.id = r.account_id
         WHERE r.id = reader),
        (SELECT string_agg(m.id::text || m.role || w.name, ',' ORDER BY m.id)
         FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
         WHERE m.account_id = (SELECT r.account_id FROM memberships r WHERE r.id = reader)),
        CASE WHEN reader_role IN ('owner', 'admin') THEN concat_ws('/',
            (SELECT string_agg(m.id::text || m.role, ',' ORDER BY m.id) FROM memberships m
             WHERE m.workspace_id = workspace),
            (SELECT string_agg(i.id::text || invitation_state(i), ',' ORDER BY i.id)
             FROM invitations i WHERE i.workspace_id = workspace
                AND coalesce(i.ended_at, i.expires_at)
                    > statement_timestamp() - interval '7 days')) END))
$$;
