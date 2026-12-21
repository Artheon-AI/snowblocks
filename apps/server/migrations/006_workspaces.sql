CREATE TABLE workspaces (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
    created_by uuid NOT NULL REFERENCES accounts,
    creation_id text UNIQUE NOT NULL,
    first_setup boolean NOT NULL,
    created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

-- Two tabs resuming setup cannot both create the first business.
CREATE UNIQUE INDEX first_setup_once ON workspaces (first_setup) WHERE first_setup;

CREATE TABLE memberships (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES accounts,
    role text NOT NULL CHECK (role IN ('owner', 'admin', 'editor', 'viewer')),
    PRIMARY KEY (workspace_id, account_id),
    owned_workspace uuid GENERATED ALWAYS AS
        (CASE WHEN role = 'owner' THEN workspace_id END) STORED UNIQUE
);
CREATE INDEX memberships_by_account ON memberships (account_id);

-- Uniqueness allows at most one owner. Require that owner at commit, allowing
-- creation and later transfers to update both sides in a single transaction.
ALTER TABLE workspaces ADD CONSTRAINT requires_owner
    FOREIGN KEY (id) REFERENCES memberships (owned_workspace) DEFERRABLE INITIALLY DEFERRED;

CREATE FUNCTION create_workspace(token bytea, intended_instance text, intended_account text,
                                 operation text, business text, setup boolean)
RETURNS TABLE (outcome text, workspace_id text, name text, role text)
LANGUAGE plpgsql AS $$
DECLARE
    creator uuid;
    administrator boolean;
    created uuid;
BEGIN
    SELECT a.id, a.instance_admin INTO creator, administrator
    FROM active_session(token, intended_instance, intended_account) actor
    JOIN accounts a ON a.id = actor.account_id
    JOIN sessions s ON s.id = actor.id
    FOR SHARE OF a, s;
    IF NOT FOUND THEN
        outcome := 'unauthorized';
    ELSIF NOT administrator THEN
        outcome := 'forbidden';
    ELSE
        INSERT INTO workspaces (created_by, creation_id, name, first_setup)
        SELECT creator, operation, business, setup
        WHERE setup = (NOT EXISTS (SELECT FROM workspaces))
        ON CONFLICT DO NOTHING
        RETURNING id INTO created;
        IF FOUND THEN
            INSERT INTO memberships (workspace_id, account_id, role)
            VALUES (created, creator, 'owner');
        END IF;

        -- A concurrent request may have won. Read its committed result only
        -- for the same intent and only while the creator is still a member.
        SELECT w.id::text, w.name, m.role INTO workspace_id, name, role
        FROM workspaces w JOIN memberships m ON m.workspace_id = w.id
        WHERE w.creation_id = operation AND w.created_by = creator
          AND w.name = business AND w.first_setup = setup AND m.account_id = creator;
        outcome := CASE WHEN FOUND THEN 'ok' ELSE 'conflict' END;
    END IF;
    RETURN NEXT;
END
$$;
