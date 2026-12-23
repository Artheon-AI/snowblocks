-- Workspaces, who belongs to them and how others join.

CREATE TABLE workspaces (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    created_by uuid NOT NULL REFERENCES accounts,
    -- The operation that made it, so that a repeated request finds it.
    creation_id text UNIQUE NOT NULL,
    first_setup boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- How many changes its history has, see 003_blocks.sql. Only a turn counts on.
    sync_position bigint NOT NULL DEFAULT 0,
    -- The position of the change that last renamed it. 0 if it has the name it was made with.
    named_at bigint NOT NULL DEFAULT 0
);
-- Two tabs that finish the setup cannot both make the first workspace.
CREATE UNIQUE INDEX first_setup_once ON workspaces (first_setup) WHERE first_setup;

CREATE TABLE memberships (
    -- One ID for each stay. Whoever comes back gets a new one, so nothing that was meant for
    -- the earlier stay applies again.
    id uuid UNIQUE NOT NULL DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES accounts,
    role text NOT NULL CHECK (role IN ('owner', 'admin', 'editor', 'viewer')),
    PRIMARY KEY (workspace_id, account_id),
    owned_workspace uuid GENERATED ALWAYS AS
        (CASE WHEN role = 'owner' THEN workspace_id END) STORED UNIQUE
);
CREATE INDEX memberships_by_account ON memberships (account_id);

-- Exactly one Owner. `owned_workspace` is unique, so there is never a second one, and this
-- needs one at every commit. A transfer can therefore change both people in one transaction.
ALTER TABLE workspaces ADD CONSTRAINT requires_owner
    FOREIGN KEY (id) REFERENCES memberships (owned_workspace) DEFERRABLE INITIALLY DEFERRED;

-- Transfers, departures and deletions that were done, for whoever asks again because the
-- answer got lost. They may have no membership left that could tell them, so this belongs to
-- the account and outlives the workspace. It is only a digest: it recognises the same
-- request, and does not say which workspace it was about.
CREATE TABLE settled_requests (
    account_id uuid NOT NULL REFERENCES accounts,
    operation_id text NOT NULL,
    request bytea NOT NULL,
    settled_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (account_id, operation_id)
);

-- Whether someone is signed in and belongs to the workspace they mean, in the stay they mean.
-- No row means no session. A row without a membership means no access.
CREATE FUNCTION active_membership(token bytea, intended_instance text, intended_account text,
                                  intended_workspace text, intended_membership text)
RETURNS TABLE (session_id uuid, workspace_id uuid, membership_id uuid, role text)
LANGUAGE sql STABLE AS $$
    SELECT actor.id, m.workspace_id, m.id, m.role
    FROM active_session(token, intended_instance, intended_account) actor
    LEFT JOIN memberships m ON m.account_id = actor.account_id
        AND m.workspace_id::text = intended_workspace AND m.id::text = intended_membership
$$;

-- The roles one member may give another. Whoever can give a member no role cannot remove them
-- either, which protects the Owner from everyone. The server has the same rule for writes in
-- `Role::assignable`, and a test compares the two.
CREATE FUNCTION assignable_roles(actor text, target text) RETURNS text[]
LANGUAGE sql IMMUTABLE AS $$
    SELECT CASE
        WHEN actor = 'owner' AND target <> 'owner' THEN ARRAY['admin', 'editor', 'viewer']
        WHEN actor = 'admin' AND target IN ('editor', 'viewer') THEN ARRAY['editor', 'viewer']
        ELSE ARRAY[]::text[]
    END
$$;

-- One-use invitations to one workspace, in one role. The link carries 128 random bits that
-- the manager's page draws, and only a digest is kept.
--
-- An invitation ends once, in one way. Its row stays, so that someone who comes late with a
-- real link hears what happened to it. Replacing it makes a new row for the same reason.
CREATE TABLE invitations (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    role text NOT NULL CHECK (role IN ('admin', 'editor', 'viewer')),
    secret_hash bytea UNIQUE NOT NULL,
    invited_by uuid NOT NULL REFERENCES accounts,
    -- The stay during which it was made. It can be over, so this is no reference.
    inviter uuid NOT NULL,
    operation_id text NOT NULL,
    replaces uuid REFERENCES invitations ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    expires_at timestamptz NOT NULL DEFAULT clock_timestamp() + interval '7 days',
    ended text CHECK (ended IN ('accepted', 'revoked', 'replaced')),
    ended_at timestamptz,
    accepted_by uuid REFERENCES accounts,
    -- The stay it began. That can be over too.
    membership_id uuid,
    -- The sign-up form that used it. Only that form may ask again when its answer got lost.
    -- Anyone else hears that the link was used, whatever name or password they send along.
    form_hash bytea,
    UNIQUE (workspace_id, operation_id),
    CHECK ((ended IS NULL) = (ended_at IS NULL)),
    CHECK ((ended IS NOT DISTINCT FROM 'accepted') = (accepted_by IS NOT NULL)),
    CHECK ((accepted_by IS NULL) = (membership_id IS NULL))
);
-- For the foreign key, when a workspace is deleted.
CREATE INDEX invitations_replacing ON invitations (replaces) WHERE replaces IS NOT NULL;

-- What an invitation is worth now. It is as good as what its maker may still do, by the rule
-- that decides which members they manage. So an Admin who is demoted or removed leaves no way
-- in behind. This is not stored, because nothing could then forget to update it.
CREATE FUNCTION invitation_state(i invitations) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE
        WHEN i.ended IS NOT NULL THEN i.ended
        WHEN i.expires_at <= statement_timestamp() THEN 'expired'
        WHEN EXISTS (SELECT FROM memberships m WHERE m.id = i.inviter
            AND m.workspace_id = i.workspace_id
            AND i.role = ANY (assignable_roles(m.role, i.role))) THEN 'pending'
        ELSE 'suspended'
    END
$$;

-- Another value than before tells a reader to look again at their workspaces and, if they are
-- a manager, at the team and its invitations. The name of a workspace counts too, so it also
-- reaches members who have another one open. What an invitation is worth can change with the
-- role of whoever made it, and by itself when it runs out.
CREATE FUNCTION people_mark(workspace uuid, reader uuid, reader_role text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT md5(concat_ws('/',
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
