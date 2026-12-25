-- The photo of a person or the picture of a workspace, as the server wrote it, never as someone
-- sent it. Every new one has a new ID, so whoever has seen an ID needs to load it only once.
CREATE TABLE pictures (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    account_id uuid UNIQUE REFERENCES accounts (id) ON DELETE CASCADE,
    workspace_id uuid UNIQUE REFERENCES workspaces (id) ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('image/jpeg', 'image/png')),
    image bytea NOT NULL CHECK (octet_length(image) BETWEEN 1 AND 300000),
    CHECK (num_nonnulls(account_id, workspace_id) = 1)
);

-- As in 011_names.sql, and a picture counts wherever a name does that someone sees it beside: the
-- photo of the reader, the pictures of their workspaces, and for a manager the photos of the team.
CREATE OR REPLACE FUNCTION people_mark(workspace uuid, reader uuid, reader_role text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT md5(concat_ws('/',
        (SELECT concat(a.instance_admin, a.name, '/', p.id)
         FROM accounts a LEFT JOIN pictures p ON p.account_id = a.id
         WHERE a.id = (SELECT r.account_id FROM memberships r WHERE r.id = reader)),
        (SELECT string_agg(concat(m.id, m.role, w.name, '/', p.id), ',' ORDER BY m.id)
         FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
         LEFT JOIN pictures p ON p.workspace_id = w.id
         WHERE m.account_id = (SELECT r.account_id FROM memberships r WHERE r.id = reader)),
        CASE WHEN reader_role IN ('owner', 'admin') THEN concat_ws('/',
            (SELECT string_agg(concat(m.id, m.role, a.name, '/', p.id), ',' ORDER BY m.id)
             FROM memberships m JOIN accounts a ON a.id = m.account_id
             LEFT JOIN pictures p ON p.account_id = a.id
             WHERE m.workspace_id = workspace),
            (SELECT string_agg(concat(i.id, invitation_state(i), maker.name, '/', joined.name),
                ',' ORDER BY i.id)
             FROM invitations i JOIN accounts maker ON maker.id = i.invited_by
             LEFT JOIN accounts joined ON joined.id = i.accepted_by
             WHERE i.workspace_id = workspace
                AND coalesce(i.ended_at, i.expires_at)
                    > statement_timestamp() - interval '7 days')) END))
$$;

-- A photo concerns every team of the person, like their name. The picture of a workspace concerns
-- each of its members, who may have another workspace open and see it in their list.
CREATE FUNCTION announce_picture() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    changed pictures := CASE TG_OP WHEN 'DELETE' THEN OLD ELSE NEW END;
BEGIN
    PERFORM pg_notify('snowblocks', m.workspace_id::text)
        FROM memberships m WHERE m.account_id = changed.account_id;
    PERFORM pg_notify('snowblocks', m.account_id::text)
        FROM memberships m WHERE m.workspace_id = changed.workspace_id;
    RETURN NULL;
END
$$;
CREATE TRIGGER announce_picture AFTER INSERT OR UPDATE OR DELETE ON pictures
    FOR EACH ROW EXECUTE FUNCTION announce_picture();
