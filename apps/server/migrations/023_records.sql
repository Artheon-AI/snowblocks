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

-- A text without accents and capital letters. The tables below have columns made by these three, so
-- they are no texts in quotes. PostgreSQL then knows what each of them needs, and a copy of the
-- database has it in an order that can be restored. This one names the order of the letters,
-- because a database with the locale C knows none but the English ones.
CREATE FUNCTION without_accents(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
    RETURN lower(public.unaccent('public.unaccent', $1) COLLATE public.neutral) COLLATE "C";

-- The same, as a search and a filter compare it. Most texts have only English letters, for which
-- there is a shorter way. PostgreSQL puts this one into the query itself, and the other one it
-- calls for each row, which takes twice as long.
CREATE FUNCTION fold(text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
    RETURN CASE WHEN octet_length($1) = length($1) THEN lower($1 COLLATE "C")
        ELSE public.without_accents($1) END;

-- What two names have in common that only differ in accents, capital letters or punctuation. Empty
-- for a name of nothing else.
CREATE FUNCTION plain(name text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
    RETURN btrim(regexp_replace(public.fold(name) COLLATE public.neutral, '[^[:alnum:]]+', ' ', 'g'));

-- The same for companies, whose names can also differ in the legal form at the end.
CREATE FUNCTION alike(name text) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
    RETURN btrim(regexp_replace(' ' || public.plain(name) || ' ',
        '( (ltd|limited|inc|incorporated|llc|corp|corporation|co|plc|gmbh|ag|kg|ug|bv|nv|sa|sas|sarl'
        '|srl|spa|ab|as|oy|aps|sro|s r o|a s|spol|s a|b v|s l|sl|sp z o o|k s))+ $', ''));

-- How often the records of a workspace changed. It is no column of `workspaces`, because a save
-- would then wait for every turn. No row yet is revision 0.
CREATE TABLE record_revisions (
    workspace_id uuid PRIMARY KEY REFERENCES workspaces ON DELETE CASCADE,
    revision bigint NOT NULL CHECK (revision > 0)
);

-- How many records of a kind are there and not in the trash, so that a list without a filter need
-- not count them. It changes with the revision, and no row is 0.
CREATE TABLE record_counts (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    kind text NOT NULL,
    count bigint NOT NULL CHECK (count >= 0),
    PRIMARY KEY (workspace_id, kind)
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
    -- Empty for what the server did itself.
    account_id uuid REFERENCES accounts,
    -- The kind of the session.
    source text NOT NULL CHECK (source IN ('browser', 'desktop', 'terminal', 'agent', 'server')),
    -- What the agent called itself then. It stays when the person disconnects it.
    agent text,
    -- What an agent does in one go. A new one starts after ten minutes without a change. All that
    -- one undo takes back has a run too, whoever does it.
    run uuid,
    -- The change that this one takes back. It is in force until then.
    undoes bigint,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (workspace_id, revision),
    UNIQUE (workspace_id, operation_id),
    CHECK ((account_id IS NULL) = (source = 'server')),
    CHECK ((agent IS NULL AND undoes IS NULL) = (run IS NULL)),
    CHECK (undoes < revision)
);
-- People name a change by its mark, which belongs to no other one, also after going back to a copy.
CREATE UNIQUE INDEX record_changes_by_mark ON record_changes (workspace_id, mark);
CREATE INDEX record_changes_by_run
    ON record_changes (workspace_id, run, revision) WHERE run IS NOT NULL;
CREATE INDEX record_changes_undone
    ON record_changes (workspace_id, undoes) WHERE undoes IS NOT NULL;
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
    what text NOT NULL CHECK (what IN ('added', 'edited', 'deleted', 'restored', 'erased')),
    -- Each field that changed with its value before and after. A new record has its values itself.
    -- Once a record is erased, nothing is left in here.
    fields jsonb,
    PRIMARY KEY (workspace_id, revision, place),
    FOREIGN KEY (workspace_id, revision) REFERENCES record_changes ON DELETE CASCADE,
    CHECK (CASE what WHEN 'edited' THEN fields IS NOT NULL
        WHEN 'added' THEN fields IS NULL WHEN 'erased' THEN fields IS NULL ELSE true END)
);
CREATE INDEX changed_records_by_record ON changed_records (workspace_id, record_id, revision);
CREATE INDEX changed_records_by_kind ON changed_records (workspace_id, kind, revision);
-- An ID is never used again. It also says of which kind a record is.
CREATE UNIQUE INDEX record_ids ON changed_records (workspace_id, record_id) WHERE what = 'added';

-- What an undo could not put back, for its answer. The history says what it did put back.
CREATE TABLE record_undo_kept (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    -- The run of the undo.
    run uuid NOT NULL,
    kind text NOT NULL,
    record_id uuid NOT NULL,
    -- Empty if it is about the whole record. The key says which one of several values.
    field text NOT NULL,
    key text NOT NULL,
    -- What the undo wanted there.
    want jsonb,
    because text NOT NULL,
    PRIMARY KEY (workspace_id, run, record_id, field, key)
);
CREATE INDEX record_undo_kept_by_record ON record_undo_kept (workspace_id, record_id);

-- Whether a change still counts. One that was taken back does not, unless that was taken back too.
CREATE FUNCTION in_force(workspace uuid, wanted bigint) RETURNS boolean LANGUAGE plpgsql STABLE AS $$
BEGIN
    RETURN NOT EXISTS (SELECT FROM record_changes u
        WHERE u.workspace_id = workspace AND u.undoes = wanted AND in_force(workspace, u.revision));
END
$$;

-- What stayed as it was when a change was taken back: `all`, `some` or nothing. A run can have
-- several changes of a record. That it could not go says something only of the one that added it.
CREATE FUNCTION stayed_of(workspace uuid, wanted bigint) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN EXISTS (SELECT FROM changed_records r
            WHERE r.workspace_id = workspace AND r.revision = u.revision) THEN 'some' ELSE 'all' END
    FROM record_changes u
    WHERE u.workspace_id = workspace AND u.undoes = wanted AND in_force(workspace, u.revision)
        AND EXISTS (SELECT FROM changed_records r JOIN record_undo_kept k
            ON k.workspace_id = workspace AND k.run = u.run AND k.record_id = r.record_id
                AND CASE WHEN k.field = ''
                    THEN r.what <> 'edited' OR k.because NOT IN ('changed', 'linked')
                    -- It came back without an address, which this change never had to name.
                    ELSE r.what = 'deleted' AND k.because = 'taken'
                        OR r.fields @> jsonb_build_array(jsonb_build_object('field', k.field)) END
            WHERE r.workspace_id = workspace AND r.revision = wanted)
$$;

-- The fields that a team added. The values are in the column `own` of the record, under the key
-- without `own.`.
CREATE TABLE record_fields (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    kind text NOT NULL,
    -- Such as `own.plan`. It never changes, whatever people call the field.
    key text COLLATE "C" NOT NULL CHECK (key ~ '^own[.][a-z][a-z0-9_]*$'),
    name text NOT NULL,
    type text NOT NULL CHECK (type IN ('text', 'number', 'date', 'choice', 'person')),
    place integer NOT NULL,
    PRIMARY KEY (workspace_id, kind, key)
);

-- What a field with a choice can say. Each workspace has its own, and a record has the ID. Only
-- the save checks that, because the option of a field of a team is inside `own`.
CREATE TABLE record_options (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    -- Contacts and companies share `status` and `source`. The list of a field of a team has the kind
    -- before its key, as in `contact.own.plan`.
    list text NOT NULL,
    name text NOT NULL,
    colour text NOT NULL CHECK (colour IN
        ('red', 'orange', 'amber', 'green', 'teal', 'blue', 'violet', 'pink', 'slate')),
    place integer NOT NULL,
    -- What Snowblocks knows it by, whatever a team calls it.
    means text CHECK (means IN ('prospect', 'customer')),
    PRIMARY KEY (workspace_id, id),
    UNIQUE (workspace_id, list, means)
);
CREATE INDEX record_options_by_list ON record_options (workspace_id, list, place);

-- The options that every workspace starts with.
CREATE FUNCTION first_options()
RETURNS TABLE (list text, name text, colour text, place integer, means text)
LANGUAGE sql IMMUTABLE AS $$
    VALUES ('status', 'Prospect', 'blue', 1, 'prospect'),
        ('status', 'Customer', 'green', 2, 'customer'),
        ('status', 'Former customer', 'slate', 3, NULL),
        ('status', 'Partner', 'violet', 4, NULL),
        ('industry', 'Software', 'blue', 1, NULL),
        ('industry', 'Services', 'teal', 2, NULL),
        ('industry', 'Finance', 'green', 3, NULL),
        ('industry', 'Healthcare', 'red', 4, NULL),
        ('industry', 'Manufacturing', 'orange', 5, NULL),
        ('industry', 'Construction', 'amber', 6, NULL),
        ('industry', 'Real estate', 'violet', 7, NULL),
        ('industry', 'Retail', 'pink', 8, NULL),
        ('industry', 'Food and hospitality', 'amber', 9, NULL),
        ('industry', 'Transport and logistics', 'orange', 10, NULL),
        ('industry', 'Education', 'blue', 11, NULL),
        ('industry', 'Media', 'pink', 12, NULL),
        ('industry', 'Energy', 'green', 13, NULL),
        ('industry', 'Public sector', 'slate', 14, NULL),
        ('industry', 'Non-profit', 'teal', 15, NULL),
        ('source', 'Website', 'blue', 1, NULL),
        ('source', 'Referral', 'green', 2, NULL),
        ('source', 'Event', 'violet', 3, NULL),
        ('source', 'Cold outreach', 'teal', 4, NULL),
        ('source', 'Advertising', 'orange', 5, NULL),
        ('source', 'Partner', 'pink', 6, NULL)
$$;
INSERT INTO record_options (workspace_id, list, name, colour, place, means)
SELECT w.id, o.* FROM workspaces w CROSS JOIN first_options() o;

CREATE FUNCTION add_first_options() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO record_options (workspace_id, list, name, colour, place, means)
    SELECT NEW.id, o.* FROM first_options() o;
    RETURN NULL;
END
$$;
CREATE TRIGGER first_options AFTER INSERT ON workspaces
    FOR EACH ROW EXECUTE FUNCTION add_first_options();

CREATE TABLE companies (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    id uuid NOT NULL,
    version bigint NOT NULL,
    name text COLLATE neutral NOT NULL CHECK (name <> ''),
    alike text COLLATE "C" NOT NULL GENERATED ALWAYS AS (alike(name)) STORED,
    -- As somebody typed it. A company is found by its domains, which are in `identities`.
    website text,
    linkedin text,
    status uuid NOT NULL,
    industry uuid,
    source uuid,
    owner uuid REFERENCES accounts,
    description text,
    location text,
    employees bigint,
    -- What the fields of the team say, see `record_fields`.
    own jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- Who added it, and what their agent called itself if it was one.
    added_by uuid NOT NULL REFERENCES accounts,
    added_with text,
    -- When it went to the trash. Empty for one that is not there.
    trashed_at timestamptz,
    -- What a search looks in: its name and what identifies it, as `fold` makes it.
    search text COLLATE "C" NOT NULL,
    PRIMARY KEY (workspace_id, id)
) WITH (autovacuum_vacuum_scale_factor = 0.02, autovacuum_vacuum_insert_scale_factor = 0.02,
    autovacuum_analyze_scale_factor = 0.02);
-- It also has what a list of contacts reads of their companies, which then needs no other look.
-- That holds only for what was vacuumed, so both tables ask for it after 2 percent and not 20.
CREATE INDEX companies_by_name ON companies (workspace_id, name, id) INCLUDE (status)
    WHERE trashed_at IS NULL;
CREATE INDEX companies_searched ON companies USING gin (search gin_trgm_ops);
CREATE INDEX companies_in_trash ON companies (workspace_id, trashed_at, id)
    WHERE trashed_at IS NOT NULL;
CREATE INDEX companies_alike ON companies (workspace_id, alike, id);

CREATE TABLE contacts (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    id uuid NOT NULL,
    version bigint NOT NULL,
    first_name text NOT NULL,
    last_name text NOT NULL,
    name text COLLATE neutral
        GENERATED ALWAYS AS (nullif(btrim(first_name || ' ' || last_name), '')) STORED,
    alike text COLLATE "C" NOT NULL
        GENERATED ALWAYS AS (plain(first_name || ' ' || last_name)) STORED,
    linkedin text,
    -- Their own, which counts while they have no company. Otherwise that of the main one does.
    status uuid NOT NULL,
    source uuid,
    owner uuid REFERENCES accounts,
    location text,
    -- What the fields of the team say, see `record_fields`.
    own jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- Who added it, and what their agent called itself if it was one.
    added_by uuid NOT NULL REFERENCES accounts,
    added_with text,
    -- The key of one of its addresses, of one of its numbers, and one of its companies.
    main_email text,
    main_phone text,
    main_company uuid,
    -- When it went to the trash. Empty for one that is not there.
    trashed_at timestamptz,
    -- What a search looks in: its name and what identifies it, as `fold` makes it.
    search text COLLATE "C" NOT NULL,
    PRIMARY KEY (workspace_id, id)
) WITH (autovacuum_vacuum_scale_factor = 0.02, autovacuum_vacuum_insert_scale_factor = 0.02,
    autovacuum_analyze_scale_factor = 0.02);
-- The order of the list. Those without a name come last. It also has what a list by company or
-- status reads.
CREATE INDEX contacts_by_name ON contacts (workspace_id, name, id) INCLUDE (main_company, status)
    WHERE trashed_at IS NULL;
CREATE INDEX contacts_searched ON contacts USING gin (search gin_trgm_ops);
CREATE INDEX contacts_in_trash ON contacts (workspace_id, trashed_at, id)
    WHERE trashed_at IS NOT NULL;
CREATE INDEX contacts_alike ON contacts (workspace_id, alike, id);

-- Where a contact works, and as what.
CREATE TABLE contact_companies (
    workspace_id uuid NOT NULL,
    contact_id uuid NOT NULL,
    company_id uuid NOT NULL,
    job_title text,
    PRIMARY KEY (workspace_id, contact_id, company_id),
    FOREIGN KEY (workspace_id, contact_id) REFERENCES contacts ON DELETE CASCADE,
    -- A save holds a company with this, and only whoever deletes the company waits for it.
    FOREIGN KEY (workspace_id, company_id) REFERENCES companies ON DELETE CASCADE
);
CREATE INDEX contacts_of_company ON contact_companies (workspace_id, company_id, contact_id);

-- What identifies somebody. Each belongs to one record of a workspace, and to any number of those
-- in the trash.
CREATE TABLE identities (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    type text COLLATE "C" NOT NULL CHECK (type IN ('email', 'profile', 'domain')),
    -- How it is compared, and how somebody typed it.
    key text COLLATE "C" NOT NULL,
    written text NOT NULL,
    kind text NOT NULL,
    record_id uuid NOT NULL,
    -- Whether the record is in the trash. It then only remembers this and does not hold it.
    trashed boolean NOT NULL DEFAULT false,
    -- One column for each kind, so that PostgreSQL keeps the link. Every one needs an index, or
    -- deleting a workspace looks through the whole table for each of its records.
    contact_id uuid GENERATED ALWAYS AS (CASE kind WHEN 'contact' THEN record_id END) STORED,
    company_id uuid GENERATED ALWAYS AS (CASE kind WHEN 'company' THEN record_id END) STORED,
    CHECK (num_nonnulls(contact_id, company_id) = 1),
    -- A save takes the address before it writes the record.
    FOREIGN KEY (workspace_id, contact_id) REFERENCES contacts ON DELETE CASCADE
        DEFERRABLE INITIALLY DEFERRED,
    FOREIGN KEY (workspace_id, company_id) REFERENCES companies ON DELETE CASCADE
        DEFERRABLE INITIALLY DEFERRED
);
CREATE UNIQUE INDEX identities_once ON identities (workspace_id, type, key) WHERE NOT trashed;
CREATE INDEX identities_in_trash ON identities (workspace_id, record_id) WHERE trashed;
-- The record comes first. Otherwise PostgreSQL looks for an address through one of these, in all of
-- a workspace that it believes to be small, such as during its first import.
CREATE INDEX identities_of_contact ON identities (contact_id, workspace_id);
CREATE INDEX identities_of_company ON identities (company_id, workspace_id);

-- Phone numbers. Several records can have the same one, so it only suggests that they are one.
CREATE TABLE phones (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    kind text NOT NULL,
    record_id uuid NOT NULL,
    -- Its digits, and how somebody typed it.
    key text COLLATE "C" NOT NULL,
    written text NOT NULL,
    -- What two numbers have in common if only one of them has the prefix of its country.
    tail text COLLATE "C" NOT NULL GENERATED ALWAYS AS (right(key, 9)) STORED,
    -- Whether the record is in the trash.
    trashed boolean NOT NULL DEFAULT false,
    -- One column for each kind, as in `identities`.
    contact_id uuid GENERATED ALWAYS AS (CASE kind WHEN 'contact' THEN record_id END) STORED,
    company_id uuid GENERATED ALWAYS AS (CASE kind WHEN 'company' THEN record_id END) STORED,
    PRIMARY KEY (workspace_id, record_id, key),
    CHECK (num_nonnulls(contact_id, company_id) = 1),
    FOREIGN KEY (workspace_id, contact_id) REFERENCES contacts ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, company_id) REFERENCES companies ON DELETE CASCADE
);
CREATE INDEX phones_by_tail ON phones (workspace_id, tail);
CREATE INDEX phones_of_contact ON phones (workspace_id, contact_id);
CREATE INDEX phones_of_company ON phones (workspace_id, company_id);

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
-- Every point in `seen` has to be in this history, or the database went back to a copy.
CREATE FUNCTION record_news(workspace uuid, since bigint, seen jsonb, kinds text[])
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
    CROSS JOIN LATERAL (SELECT bool_and(coalesce(record_mark(workspace, s.revision) = s.mark, false))
        AS known FROM jsonb_to_recordset(seen) AS s (revision bigint, mark text)) past
    CROSS JOIN LATERAL (SELECT count(*) AS count, coalesce(jsonb_agg(DISTINCT
            jsonb_build_object('kind', c.kind, 'id', c.record_id)), '[]') AS records
        FROM (SELECT kind, record_id FROM changed_records WHERE workspace_id = workspace
            AND changed_records.revision > since
            ORDER BY changed_records.revision LIMIT 201) c) told
$$;

-- Values of one field as `Row` in `src/records/kind.rs` reads them, each with its key. Nothing if
-- there are none.
CREATE FUNCTION identities_row(identities[], wanted text) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_agg(jsonb_build_array(i.key, i.written)) FROM unnest($1) i WHERE i.type = wanted
$$;

CREATE FUNCTION moment(at timestamptz) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT to_char(at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
$$;

CREATE FUNCTION phones_row(workspace uuid, record uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_agg(jsonb_build_array(p.key, p.written)) FROM phones p
    WHERE p.workspace_id = workspace AND p.record_id = record
$$;

CREATE FUNCTION own_row(own jsonb) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT coalesce(jsonb_object_agg('own.' || key, value), '{}') FROM jsonb_each(own)
$$;

CREATE FUNCTION contact_row(c contacts) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_strip_nulls(jsonb_build_object('id', c.id, 'version', c.version,
        'trashed_at', moment(c.trashed_at),
        'fields', own_row(c.own) || jsonb_build_object(
            'first_name', nullif(c.first_name, ''), 'last_name', nullif(c.last_name, ''),
            'emails', identities_row(own.identities, 'email'), 'main_email', c.main_email,
            'phones', phones_row(c.workspace_id, c.id), 'main_phone', c.main_phone,
            'linkedin', c.linkedin, 'status', c.status, 'source', c.source, 'owner', c.owner,
            'location', c.location, 'created_at', moment(c.created_at), 'added_by', c.added_by,
            'added_with', c.added_with,
            'companies', (SELECT jsonb_agg(jsonb_build_array(l.company_id,
                    jsonb_build_object('id', l.company_id, 'job_title', l.job_title)))
                FROM contact_companies l
                WHERE l.workspace_id = c.workspace_id AND l.contact_id = c.id),
            'main_company', c.main_company)))
    FROM (SELECT ARRAY(SELECT i FROM identities i
        WHERE i.workspace_id = c.workspace_id AND i.contact_id = c.id) AS identities) own
$$;

CREATE FUNCTION company_row(c companies) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_strip_nulls(jsonb_build_object('id', c.id, 'version', c.version,
        'trashed_at', moment(c.trashed_at),
        'fields', own_row(c.own) || jsonb_build_object('name', c.name, 'website', c.website,
            'domains', identities_row(own.identities, 'domain'),
            'emails', identities_row(own.identities, 'email'),
            'phones', phones_row(c.workspace_id, c.id), 'linkedin', c.linkedin,
            'status', c.status, 'industry', c.industry, 'source', c.source, 'owner', c.owner,
            'description', c.description, 'location', c.location, 'employees', c.employees,
            'created_at', moment(c.created_at), 'added_by', c.added_by, 'added_with', c.added_with)))
    FROM (SELECT ARRAY(SELECT i FROM identities i
        WHERE i.workspace_id = c.workspace_id AND i.company_id = c.id) AS identities) own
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
