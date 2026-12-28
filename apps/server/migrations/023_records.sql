-- The records of native blocks, how they are saved and what identifies somebody.
-- docs/adr/0018-how-records-are-saved.md, 0019-lists-of-any-size.md and 0020-who-somebody-is.md say
-- why it works like this. `src/records` is what all kinds share, and `src/crm` has the kinds of the
-- CRM.

-- For finding a name in the middle of a word and without its accents. An ordinary account may
-- create both.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;
-- The order of names, the same in every language.
CREATE COLLATION neutral (provider = icu, locale = 'und');

-- How often the records of a workspace changed. It is no column of `workspaces`, because a save
-- would then wait for every turn. No row yet is revision 0.
CREATE TABLE record_revisions (
    workspace_id uuid PRIMARY KEY REFERENCES workspaces ON DELETE CASCADE,
    revision bigint NOT NULL CHECK (revision > 0)
);

-- What one person or agent saved at one moment. Only `src/records/save.rs` writes it.
CREATE TABLE record_changes (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    revision bigint NOT NULL,
    -- Random, so that a revision of another history is noticed.
    mark uuid NOT NULL DEFAULT gen_random_uuid(),
    operation_id text NOT NULL,
    -- The digest of what was asked for, so that another request with the same ID is refused.
    request bytea NOT NULL,
    account_id uuid NOT NULL REFERENCES accounts,
    -- The kind of the session.
    source text NOT NULL CHECK (source IN ('browser', 'desktop', 'terminal', 'agent')),
    -- What the agent called itself then. It stays when the person disconnects it.
    agent text,
    -- What an agent does in one go. A new one starts after ten minutes without a change.
    run uuid,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (workspace_id, revision),
    UNIQUE (workspace_id, operation_id),
    CHECK ((agent IS NULL) = (run IS NULL))
);
CREATE INDEX record_changes_of_agents
    ON record_changes (workspace_id, account_id, source, agent, revision) WHERE agent IS NOT NULL;

-- What a change did to each record in it.
CREATE TABLE changed_records (
    workspace_id uuid NOT NULL,
    revision bigint NOT NULL,
    -- Its place in the request, so that a repeated one gets its answer in the same order.
    place integer NOT NULL,
    kind text NOT NULL,
    record_id uuid NOT NULL,
    -- The version that the record has since.
    version bigint NOT NULL,
    what text NOT NULL CHECK (what IN ('added', 'edited')),
    -- Each field that changed with its value before and after. A new record has its values itself.
    fields jsonb,
    PRIMARY KEY (workspace_id, revision, place),
    FOREIGN KEY (workspace_id, revision) REFERENCES record_changes ON DELETE CASCADE,
    CHECK ((what = 'edited') = (fields IS NOT NULL))
);
CREATE INDEX changed_records_by_record ON changed_records (workspace_id, record_id, revision);
CREATE INDEX changed_records_by_kind ON changed_records (workspace_id, kind, revision);
-- An ID is never used again. It also says of which kind a record is.
CREATE UNIQUE INDEX record_ids ON changed_records (workspace_id, record_id) WHERE what = 'added';

CREATE TABLE contacts (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    id uuid NOT NULL,
    version bigint NOT NULL,
    first_name text NOT NULL,
    last_name text NOT NULL,
    name text COLLATE neutral NOT NULL
        GENERATED ALWAYS AS (btrim(first_name || ' ' || last_name)) STORED,
    -- The key of one of its addresses.
    main_email text,
    PRIMARY KEY (workspace_id, id)
);
-- The order of the list. Those without a name come last.
CREATE INDEX contacts_by_name ON contacts (workspace_id, (name = ''), name, id);

-- What identifies somebody. Each belongs to one record of a workspace.
CREATE TABLE identities (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    type text COLLATE "C" NOT NULL CHECK (type IN ('email')),
    -- How it is compared, and how somebody typed it.
    key text COLLATE "C" NOT NULL,
    written text NOT NULL,
    kind text NOT NULL,
    record_id uuid NOT NULL,
    -- One column for each kind, so that PostgreSQL keeps the link. Every one needs an index, or
    -- deleting a workspace looks through the whole table for each of its records.
    contact_id uuid GENERATED ALWAYS AS (CASE kind WHEN 'contact' THEN record_id END) STORED,
    CHECK (num_nonnulls(contact_id) = 1),
    -- A save takes the address before it writes the contact.
    FOREIGN KEY (workspace_id, contact_id) REFERENCES contacts ON DELETE CASCADE
        DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX identities_once ON identities (workspace_id, type, key);
CREATE INDEX identities_of_contact ON identities (workspace_id, contact_id);

-- The settings of the CRM. A workspace without a row has them as they are at first.
CREATE TABLE crm_settings (
    workspace_id uuid PRIMARY KEY REFERENCES workspaces ON DELETE CASCADE,
    -- Whether a new contact brings the company of their address along, if it is not there yet.
    creates_companies boolean NOT NULL DEFAULT true
);
CREATE TRIGGER announce AFTER INSERT OR UPDATE ON crm_settings
    FOR EACH ROW EXECUTE FUNCTION announce('workspace_id');

-- In which days a workspace filters, and in what it counts money. The server checks both.
ALTER TABLE workspaces ADD COLUMN time_zone text NOT NULL DEFAULT 'UTC',
    ADD COLUMN currency text NOT NULL DEFAULT 'EUR';
DROP TRIGGER announce_name ON workspaces;
CREATE TRIGGER announce_name AFTER UPDATE OF name, time_zone, currency ON workspaces
    FOR EACH ROW WHEN ((OLD.name, OLD.time_zone, OLD.currency)
        IS DISTINCT FROM (NEW.name, NEW.time_zone, NEW.currency))
    EXECUTE FUNCTION announce_name();

-- The mark of a revision. Revision 0 is a workspace without records, as with `mark_at`.
CREATE FUNCTION record_mark(workspace uuid, wanted bigint) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN wanted = 0 THEN workspace::text ELSE (
        SELECT c.mark::text FROM record_changes c WHERE c.workspace_id = workspace AND c.revision = wanted
    ) END
$$;

-- Whoever reads records, with the revision of what they read. No row means no session, and a row
-- without a workspace no access.
CREATE FUNCTION record_reader(token bytea, intended_instance text, intended_account text,
                              intended_workspace text, intended_membership text)
RETURNS TABLE (workspace_id uuid, revision bigint, mark text) LANGUAGE sql STABLE AS $$
    SELECT actor.workspace_id, now.revision, record_mark(actor.workspace_id, now.revision)
    FROM active_membership(token, intended_instance, intended_account,
        intended_workspace, intended_membership) actor
    CROSS JOIN LATERAL (SELECT coalesce((SELECT r.revision FROM record_revisions r
        WHERE r.workspace_id = actor.workspace_id), 0) AS revision) now
$$;

-- What changed since a revision. It names up to 200 records, or the kinds of which there are many.
-- An unknown mark means that the database went back to a copy.
CREATE FUNCTION record_news(workspace uuid, since bigint, known_by text, kinds text[])
RETURNS TABLE (revision bigint, mark text, known boolean, changed jsonb, many text[])
LANGUAGE sql STABLE AS $$
    SELECT now.revision, record_mark(workspace, now.revision), past.known,
        CASE WHEN past.known AND told.count <= 200 THEN told.records ELSE '[]' END,
        CASE WHEN past.known AND told.count > 200 THEN ARRAY(
            SELECT kind FROM unnest(kinds) kind WHERE EXISTS (SELECT FROM changed_records c
                WHERE c.workspace_id = workspace AND c.kind = kind.kind AND c.revision > since)
        ) ELSE '{}' END
    FROM (SELECT coalesce((SELECT r.revision FROM record_revisions r
        WHERE r.workspace_id = workspace), 0) AS revision) now
    CROSS JOIN LATERAL (SELECT coalesce(record_mark(workspace, since) = known_by, false)
        AS known) past
    CROSS JOIN LATERAL (SELECT count(*) AS count, coalesce(jsonb_agg(DISTINCT
            jsonb_build_object('kind', c.kind, 'id', c.record_id)), '[]') AS records
        FROM (SELECT kind, record_id FROM changed_records WHERE workspace_id = workspace
            AND changed_records.revision > since
            ORDER BY changed_records.revision LIMIT 201) c) told
$$;

-- A contact as `src/crm/contacts.rs` reads it, each address with its key.
CREATE FUNCTION contact_row(c contacts) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('id', c.id, 'version', c.version, 'first_name', c.first_name,
        'last_name', c.last_name, 'main_email', c.main_email,
        'emails', coalesce((SELECT jsonb_agg(jsonb_build_array(i.key, i.written))
            FROM identities i WHERE i.workspace_id = c.workspace_id AND i.contact_id = c.id), '[]'))
$$;

-- Only pages that hold records wait for this subject. The others stay asleep during an import.
CREATE FUNCTION announce_records() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('snowblocks', 'records/' || NEW.workspace_id);
    RETURN NULL;
END
$$;
CREATE TRIGGER announce AFTER INSERT ON record_changes
    FOR EACH ROW EXECUTE FUNCTION announce_records();

-- Every member sees who else is in the workspace, by name, address, photo and role, and its
-- settings. Only the Owner and Admins hear of its invitations, and everyone of their own
-- workspaces, agents and account.
DROP FUNCTION people_mark(uuid, uuid, text);
DROP FUNCTION people_mark_without_agents(uuid, uuid, text);
CREATE FUNCTION people_mark(workspace uuid, reader uuid, reader_role text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT md5(concat_ws('/',
        (SELECT concat(a.instance_admin, a.name, '/', p.id)
         FROM accounts a LEFT JOIN pictures p ON p.account_id = a.id
         WHERE a.id = own.account_id),
        (SELECT string_agg(concat(m.id, m.role, w.name, '/', w.time_zone, w.currency, p.id),
            ',' ORDER BY m.id)
         FROM memberships m JOIN workspaces w ON w.id = m.workspace_id
         LEFT JOIN pictures p ON p.workspace_id = w.id
         WHERE m.account_id = own.account_id),
        coalesce((SELECT s.creates_companies FROM crm_settings s
            WHERE s.workspace_id = workspace), true),
        (SELECT string_agg(concat(m.id, m.role, a.name, '/', a.email, '/', p.id), ',' ORDER BY m.id)
         FROM memberships m JOIN accounts a ON a.id = m.account_id
         LEFT JOIN pictures p ON p.account_id = a.id
         WHERE m.workspace_id = workspace),
        CASE WHEN reader_role IN ('owner', 'admin') THEN
            (SELECT string_agg(concat(i.id, invitation_state(i), maker.name, '/', joined.name),
                ',' ORDER BY i.id)
             FROM invitations i JOIN accounts maker ON maker.id = i.invited_by
             LEFT JOIN accounts joined ON joined.id = i.accepted_by
             WHERE i.workspace_id = workspace
                AND coalesce(i.ended_at, i.expires_at)
                    > statement_timestamp() - interval '7 days') END,
        (SELECT string_agg(g.id::text, ',' ORDER BY g.id) FROM agents g
         WHERE g.account_id = own.account_id)))
    FROM (SELECT (SELECT r.account_id FROM memberships r WHERE r.id = reader)) own (account_id)
$$;

DROP TRIGGER announce_person ON accounts;
CREATE TRIGGER announce_person AFTER UPDATE OF name, email ON accounts
    FOR EACH ROW WHEN ((OLD.name, OLD.email) IS DISTINCT FROM (NEW.name, NEW.email))
    EXECUTE FUNCTION announce_person();
