-- What people are called. The username stays what they type to sign in and what tells two people
-- with the same name apart, and it is the name until someone chooses another one.
ALTER TABLE accounts ADD COLUMN name text CHECK (char_length(name) BETWEEN 1 AND 100);
UPDATE accounts SET name = username WHERE true;
ALTER TABLE accounts ALTER COLUMN name SET NOT NULL;

-- As in 010_administrators.sql, and what people are called counts too: the reader for everyone, and
-- for a manager whoever is in the team or in its invitations. They may have left since.
CREATE OR REPLACE FUNCTION people_mark(workspace uuid, reader uuid, reader_role text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT md5(concat_ws('/',
        (SELECT a.instance_admin::text || a.name FROM accounts a
         WHERE a.id = (SELECT r.account_id FROM memberships r WHERE r.id = reader)),
        (SELECT string_agg(m.id::text || m.role || w.name, ',' ORDER BY m.id)
         FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
         WHERE m.account_id = (SELECT r.account_id FROM memberships r WHERE r.id = reader)),
        CASE WHEN reader_role IN ('owner', 'admin') THEN concat_ws('/',
            (SELECT string_agg(m.id::text || m.role || a.name, ',' ORDER BY m.id)
             FROM memberships m JOIN accounts a ON a.id = m.account_id
             WHERE m.workspace_id = workspace),
            (SELECT string_agg(concat(i.id, invitation_state(i), maker.name, '/', joined.name),
                ',' ORDER BY i.id)
             FROM invitations i JOIN accounts maker ON maker.id = i.invited_by
             LEFT JOIN accounts joined ON joined.id = i.accepted_by
             WHERE i.workspace_id = workspace
                AND coalesce(i.ended_at, i.expires_at)
                    > statement_timestamp() - interval '7 days')) END))
$$;

-- A new name concerns the person on their other devices, and every team they belong to.
CREATE FUNCTION announce_person() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('snowblocks', NEW.id::text);
    PERFORM pg_notify('snowblocks', m.workspace_id::text)
        FROM memberships m WHERE m.account_id = NEW.id;
    RETURN NULL;
END
$$;
CREATE TRIGGER announce_person AFTER UPDATE OF name ON accounts
    FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name) EXECUTE FUNCTION announce_person();
