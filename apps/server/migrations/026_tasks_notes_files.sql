-- The name is what a link, a search or the trash calls a record. The title is what somebody
-- wrote, so an empty title and the title "Untitled" stay different.
CREATE TABLE tasks (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    id uuid NOT NULL,
    version bigint NOT NULL,
    title text COLLATE neutral NOT NULL CHECK (char_length(title) BETWEEN 1 AND 400
        AND title COLLATE "C" !~ '[[:cntrl:]]'),
    name text COLLATE neutral GENERATED ALWAYS AS (title) STORED,
    alike text COLLATE "C" GENERATED ALWAYS AS (plain(title)) STORED,
    due date,
    owner uuid REFERENCES accounts,
    finished_at timestamptz,
    finished_by uuid REFERENCES accounts,
    own jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT statement_timestamp(),
    added_by uuid REFERENCES accounts,
    added_with text,
    -- Only the first pass over the deals of a workspace has no person.
    by_server boolean NOT NULL DEFAULT false,
    trashed_at timestamptz,
    search text COLLATE "C" NOT NULL,
    PRIMARY KEY (workspace_id, id),
    CHECK ((added_by IS NULL) = by_server AND (NOT by_server OR added_with IS NULL)),
    CHECK ((finished_at IS NULL) = (finished_by IS NULL))
);
CREATE INDEX tasks_by_name ON tasks (workspace_id, name, id) WHERE trashed_at IS NULL;
CREATE INDEX tasks_alike ON tasks (workspace_id, alike, id);
CREATE INDEX tasks_searched ON tasks USING gin (search gin_trgm_ops);
CREATE INDEX tasks_in_trash ON tasks (workspace_id, trashed_at, id) WHERE trashed_at IS NOT NULL;
CREATE INDEX tasks_to_do ON tasks (workspace_id, due, created_at, id)
    WHERE finished_at IS NULL AND trashed_at IS NULL;
CREATE INDEX tasks_of_owner ON tasks (workspace_id, owner, due, created_at, id)
    WHERE finished_at IS NULL AND trashed_at IS NULL;
CREATE INDEX tasks_done ON tasks (workspace_id, finished_at DESC, id)
    WHERE finished_at IS NOT NULL AND trashed_at IS NULL;

CREATE TABLE notes (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    id uuid NOT NULL,
    version bigint NOT NULL,
    title text COLLATE neutral CHECK (char_length(title) BETWEEN 1 AND 400
        AND title COLLATE "C" !~ '[[:cntrl:]]'),
    name text COLLATE neutral GENERATED ALWAYS AS (coalesce(title, 'Untitled')) STORED,
    alike text COLLATE "C" GENERATED ALWAYS AS (plain(coalesce(title, 'Untitled'))) STORED,
    text text CHECK (char_length(text) <= 50000),
    excerpt jsonb NOT NULL DEFAULT '[]',
    mentions jsonb NOT NULL DEFAULT '[]',
    own jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    added_by uuid NOT NULL REFERENCES accounts,
    added_with text,
    trashed_at timestamptz,
    search text COLLATE "C" NOT NULL,
    PRIMARY KEY (workspace_id, id)
);
CREATE INDEX notes_by_name ON notes (workspace_id, name, id) WHERE trashed_at IS NULL;
CREATE INDEX notes_alike ON notes (workspace_id, alike, id);
CREATE INDEX notes_searched ON notes USING gin (search gin_trgm_ops);
CREATE INDEX notes_in_trash ON notes (workspace_id, trashed_at, id) WHERE trashed_at IS NOT NULL;
CREATE INDEX notes_by_time ON notes (workspace_id, created_at DESC, id) WHERE trashed_at IS NULL;

-- Only the random ID ever names the bytes on disk. A content can exist before a record
-- names it and after the last such record goes.
-- A lost mount can leave an empty folder even before the first upload.
ALTER TABLE installation ADD COLUMN files_marked boolean NOT NULL DEFAULT false;

CREATE TABLE file_contents (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    size bigint NOT NULL CHECK (size BETWEEN 0 AND 26214400),
    media_type text NOT NULL,
    sha256 bytea NOT NULL CHECK (octet_length(sha256) = 32),
    sent_by uuid NOT NULL REFERENCES accounts,
    -- The stay in which it was sent. Whoever comes back has another, and that cannot claim it.
    membership_id uuid NOT NULL,
    sent_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- Once used, an upload can never be claimed again, even after erasure.
    used_at timestamptz,
    unused_since timestamptz DEFAULT clock_timestamp(),
    PRIMARY KEY (workspace_id, id)
);
CREATE INDEX file_contents_unused ON file_contents (unused_since) WHERE unused_since IS NOT NULL;

-- A committed removal is retried until the disk has caught up.
CREATE TABLE removed_files (
    workspace_id uuid NOT NULL,
    content_id uuid NOT NULL,
    PRIMARY KEY (workspace_id, content_id)
);

CREATE TABLE files (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    id uuid NOT NULL,
    version bigint NOT NULL,
    name text COLLATE neutral NOT NULL CHECK (char_length(name) BETWEEN 1 AND 255
        AND name COLLATE "C" !~ '[[:cntrl:]]'),
    alike text COLLATE "C" GENERATED ALWAYS AS (plain(name)) STORED,
    content_id uuid NOT NULL,
    own jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    added_by uuid NOT NULL REFERENCES accounts,
    added_with text,
    trashed_at timestamptz,
    search text COLLATE "C" NOT NULL,
    PRIMARY KEY (workspace_id, id),
    FOREIGN KEY (workspace_id, content_id) REFERENCES file_contents
);
CREATE INDEX files_by_content ON files (workspace_id, content_id);
CREATE INDEX files_by_name ON files (workspace_id, name, id) WHERE trashed_at IS NULL;
CREATE INDEX files_alike ON files (workspace_id, alike, id);
CREATE INDEX files_searched ON files USING gin (search gin_trgm_ops);
CREATE INDEX files_in_trash ON files (workspace_id, trashed_at, id) WHERE trashed_at IS NOT NULL;

-- A record ID belongs to one kind in its workspace (record_ids). Both ends have real keys.
CREATE TABLE entry_about (
    workspace_id uuid NOT NULL,
    task_id uuid,
    note_id uuid,
    file_id uuid,
    entry_id uuid GENERATED ALWAYS AS (coalesce(task_id, note_id, file_id)) STORED,
    company_id uuid,
    contact_id uuid,
    deal_id uuid,
    target uuid GENERATED ALWAYS AS (coalesce(company_id, contact_id, deal_id)) STORED,
    -- They stay in the order in which they were added.
    place integer NOT NULL,
    -- Only for tasks. The save copies these here for the next step of a deal.
    due date,
    open boolean,
    task_created_at timestamptz,
    CHECK ((task_id IS NULL) = (task_created_at IS NULL)),
    PRIMARY KEY (workspace_id, entry_id, target),
    CHECK (num_nonnulls(task_id, note_id, file_id) = 1),
    CHECK (num_nonnulls(company_id, contact_id, deal_id) = 1),
    CHECK ((task_id IS NULL) = (open IS NULL) AND (task_id IS NOT NULL OR due IS NULL)),
    FOREIGN KEY (workspace_id, task_id) REFERENCES tasks ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, note_id) REFERENCES notes ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, file_id) REFERENCES files ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, company_id) REFERENCES companies ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, contact_id) REFERENCES contacts ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, deal_id) REFERENCES deals ON DELETE CASCADE
);
CREATE INDEX entry_about_task ON entry_about (workspace_id, task_id);
CREATE INDEX entry_about_note ON entry_about (workspace_id, note_id);
CREATE INDEX entry_about_file ON entry_about (workspace_id, file_id);
CREATE INDEX entry_about_company ON entry_about (workspace_id, company_id);
CREATE INDEX entry_about_contact ON entry_about (workspace_id, contact_id);
CREATE INDEX entry_about_deal ON entry_about (workspace_id, deal_id);
CREATE INDEX entry_about_target ON entry_about (workspace_id, target, entry_id);
-- Count only deals that can have a next step, in the same order as their links.
CREATE INDEX open_deals_by_id ON deals (workspace_id, id) WHERE trashed_at IS NULL AND closed IS NULL;
CREATE INDEX next_steps ON entry_about (workspace_id, deal_id, due, task_created_at, task_id)
    WHERE open AND deal_id IS NOT NULL;

-- Each deal's first open task. The ID breaks ties within a single save.
CREATE VIEW first_steps AS
    SELECT DISTINCT ON (workspace_id, deal_id) workspace_id, deal_id, task_id,
        coalesce(due, 'infinity'::date) AS due
    FROM entry_about WHERE open AND deal_id IS NOT NULL
    ORDER BY workspace_id, deal_id, entry_about.due NULLS LAST, task_created_at, task_id;

CREATE OR REPLACE FUNCTION deal_row(d deals) RETURNS SETOF json LANGUAGE sql STABLE ROWS 1 AS $$
    SELECT json_build_object('id', d.id, 'version', d.version,
        'trashed_at', moment(d.trashed_at), 'own', d.own, 'fields', json_build_object(
            'name', d.name,
            'next_step', CASE WHEN d.closed IS NULL THEN
                (SELECT json_build_object('id', s.task_id) FROM first_steps s
                    WHERE s.workspace_id = d.workspace_id AND s.deal_id = d.id) END,
            'company', CASE WHEN d.company IS NOT NULL
                THEN json_build_object('id', d.company) END,
            'contacts', (SELECT json_agg(json_build_array(l.contact_id, json_build_object(
                    'id', l.contact_id, 'role', l.role, 'place', l.place)))
                FROM deal_contacts l
                WHERE l.workspace_id = d.workspace_id AND l.deal_id = d.id),
            'value', CASE WHEN d.currency IS NOT NULL THEN json_build_object(
                'once', amount(d.once), 'monthly', amount(d.monthly), 'months', d.months,
                'currency', d.currency, 'total', amount(d.total)) END,
            'stage', d.stage, 'expected_close', day(d.expected_close), 'owner', d.owner,
            'type', d.type, 'source', d.source,
            'days_in_stage', (SELECT CASE WHEN s.entered_at IS NOT NULL THEN
                    json_build_object('since', moment(s.entered_at),
                        'days', days_since(s.entered_at, w.time_zone),
                        'before', (SELECT * FROM days_before(s, w.time_zone))) END
                FROM deal_stays s JOIN workspaces w ON w.id = s.workspace_id
                WHERE s.workspace_id = d.workspace_id AND s.deal_id = d.id AND s.counts
                ORDER BY s.number DESC LIMIT 1),
            'paused_until', day(d.paused_until),
            'lost_because', d.lost_because, 'lost_note', d.lost_note, 'lost_in', d.lost_in,
            'try_again_on', day(d.try_again_on), 'closed', day(d.closed),
            'runs_until', CASE WHEN d.closed IS NOT NULL AND d.monthly > 0 THEN
                (SELECT day(runs_until(d.closed, d.monthly, d.months)) FROM record_options o
                    WHERE o.workspace_id = d.workspace_id AND o.id = d.stage AND o.means = 'won') END,
            'created_at', moment(d.created_at), 'added_by', d.added_by, 'added_with', d.added_with,
            'lost_before', day(before.closed), 'lost_before_because', before.lost_because,
            'lost_before_note', before.lost_note))
    FROM (SELECT) one LEFT JOIN LATERAL (SELECT e.closed, e.lost_because, e.lost_note
        FROM deal_endings e
        WHERE e.workspace_id = d.workspace_id AND e.deal_id = d.id AND e.counts AND e.ended = 'lost'
        ORDER BY e.revision DESC NULLS LAST, e.number DESC LIMIT 1) before ON true
$$;

-- Only the search, filters and order leave out targets in the trash. The link stays.
-- Each arm has exactly one target. Name that column so a filter by target
-- can also find the company, contact or deal by its ID.
CREATE VIEW entry_subjects AS
    SELECT a.workspace_id, a.entry_id, a.company_id AS target, a.place, k.name, 'company' AS kind FROM entry_about a
        JOIN companies k ON k.workspace_id = a.workspace_id AND k.id = a.company_id
        WHERE k.trashed_at IS NULL
    UNION ALL SELECT a.workspace_id, a.entry_id, a.contact_id, a.place, coalesce(k.name, k.main_email, k.main_phone), 'contact'
        FROM entry_about a JOIN contacts k ON k.workspace_id = a.workspace_id AND k.id = a.contact_id
        WHERE k.trashed_at IS NULL
    UNION ALL SELECT a.workspace_id, a.entry_id, a.deal_id, a.place, k.name, 'deal' FROM entry_about a
        JOIN deals k ON k.workspace_id = a.workspace_id AND k.id = a.deal_id
        WHERE k.trashed_at IS NULL;

CREATE FUNCTION about_row(workspace uuid, entry uuid) RETURNS SETOF json LANGUAGE sql STABLE ROWS 1 AS $$
    SELECT json_agg(json_build_array(a.target, json_build_object('id', a.target, 'place', a.place,
        'kind', CASE WHEN a.company_id IS NOT NULL THEN 'company'
             WHEN a.contact_id IS NOT NULL THEN 'contact' ELSE 'deal' END)))
    FROM entry_about a WHERE a.workspace_id = workspace AND a.entry_id = entry
$$;

CREATE FUNCTION task_row(t tasks) RETURNS SETOF json LANGUAGE sql STABLE ROWS 1 AS $$
    SELECT json_build_object('id', t.id, 'version', t.version,
        'trashed_at', moment(t.trashed_at), 'own', t.own, 'fields', json_build_object(
            'title', t.title, 'due', day(t.due), 'owner', t.owner,
            'finished_at', moment(t.finished_at), 'finished_by', t.finished_by,
            'about', (SELECT * FROM about_row(t.workspace_id, t.id)),
            'created_at', moment(t.created_at), 'added_by', t.added_by, 'added_with', t.added_with))
$$;

-- One occurrence per target in a change. Removing a mention keeps the change that brought it,
-- so an undo or a move in one stretch of writing can bring back the same occurrence.
CREATE TABLE note_mentions (
    workspace_id uuid NOT NULL,
    note_id uuid NOT NULL,
    company_id uuid,
    contact_id uuid,
    deal_id uuid,
    -- An account stays when its member leaves.
    member_id uuid REFERENCES accounts,
    target uuid GENERATED ALWAYS AS (coalesce(company_id, contact_id, deal_id, member_id)) STORED,
    revision bigint NOT NULL,
    gone_at timestamptz,
    gone_in bigint,
    is_member boolean GENERATED ALWAYS AS (member_id IS NOT NULL) STORED,
    PRIMARY KEY (workspace_id, note_id, target, is_member, revision),
    CHECK ((gone_at IS NULL) = (gone_in IS NULL)),
    CHECK (num_nonnulls(company_id, contact_id, deal_id, member_id) = 1),
    FOREIGN KEY (workspace_id, note_id) REFERENCES notes ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, company_id) REFERENCES companies ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, contact_id) REFERENCES contacts ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, deal_id) REFERENCES deals ON DELETE CASCADE,
    -- The change says who named them and when.
    FOREIGN KEY (workspace_id, revision) REFERENCES record_changes ON DELETE CASCADE
);
CREATE UNIQUE INDEX note_mentions_present ON note_mentions (workspace_id, note_id, target, is_member)
    WHERE gone_at IS NULL;
CREATE INDEX note_mentions_company ON note_mentions (workspace_id, company_id);
CREATE INDEX note_mentions_contact ON note_mentions (workspace_id, contact_id);
CREATE INDEX note_mentions_deal ON note_mentions (workspace_id, deal_id);
CREATE INDEX note_mentions_member ON note_mentions (workspace_id, member_id);
CREATE INDEX note_mentions_change ON note_mentions (workspace_id, revision);

-- Search the name as it is today. No copy of it survives a rename.
CREATE INDEX companies_named ON companies USING gin (fold(name) gin_trgm_ops);
CREATE INDEX contacts_named ON contacts USING gin (fold(coalesce(name, main_email, main_phone)) gin_trgm_ops);
CREATE INDEX deals_named ON deals USING gin (fold(name) gin_trgm_ops);
CREATE INDEX accounts_named ON accounts USING gin (fold(name) gin_trgm_ops);
CREATE INDEX notes_by_writer ON notes (workspace_id, added_by);
CREATE VIEW mentioned_names AS
    SELECT m.workspace_id, m.note_id, c.name FROM note_mentions m JOIN companies c
        ON c.workspace_id=m.workspace_id AND c.id=m.company_id WHERE m.gone_at IS NULL
    UNION ALL SELECT m.workspace_id, m.note_id, coalesce(c.name, c.main_email, c.main_phone)
        FROM note_mentions m JOIN contacts c ON c.workspace_id=m.workspace_id AND c.id=m.contact_id
        WHERE m.gone_at IS NULL
    UNION ALL SELECT m.workspace_id, m.note_id, d.name FROM note_mentions m JOIN deals d
        ON d.workspace_id=m.workspace_id AND d.id=m.deal_id WHERE m.gone_at IS NULL
    UNION ALL SELECT m.workspace_id, m.note_id, a.name FROM note_mentions m JOIN accounts a
        ON a.id=m.member_id WHERE m.gone_at IS NULL;

-- Kind and ID are all that the document remembers. In particular a guessed
-- account ID never names somebody outside this workspace.
-- What is in the trash keeps its name, because it can come back. Only erasing takes it.
CREATE FUNCTION document_name(w uuid, target jsonb) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT coalesce(CASE target->>'mention'
        WHEN 'company' THEN (SELECT name FROM companies
            WHERE workspace_id = w AND id = (target->>'id')::uuid)
        WHEN 'contact' THEN (SELECT coalesce(name, main_email, main_phone) FROM contacts
            WHERE workspace_id = w AND id = (target->>'id')::uuid)
        WHEN 'deal' THEN (SELECT name FROM deals
            WHERE workspace_id = w AND id = (target->>'id')::uuid)
        WHEN 'member' THEN (SELECT a.name FROM accounts a WHERE a.id IN (
            SELECT m.member_id FROM note_mentions m WHERE m.workspace_id = w
                AND m.member_id = ($2->>'id')::uuid))
        END, 'Removed ' || (target->>'mention'))
$$;

CREATE FUNCTION document_trashed(w uuid, target jsonb) RETURNS timestamptz LANGUAGE sql STABLE AS $$
    SELECT CASE target->>'mention'
        WHEN 'company' THEN (SELECT trashed_at FROM companies
            WHERE workspace_id = w AND id = (target->>'id')::uuid)
        WHEN 'contact' THEN (SELECT trashed_at FROM contacts
            WHERE workspace_id = w AND id = (target->>'id')::uuid)
        WHEN 'deal' THEN (SELECT trashed_at FROM deals
            WHERE workspace_id = w AND id = (target->>'id')::uuid)
        END
$$;

-- A string is a piece of plain text. An object stands for one whole mention.
CREATE FUNCTION document_excerpt(w uuid, pieces jsonb) RETURNS text LANGUAGE sql STABLE AS $$
    SELECT left(string_agg(CASE WHEN jsonb_typeof(piece) = 'string' THEN piece #>> '{}'
        ELSE document_name(w, piece) END, '' ORDER BY at), 160)
    FROM jsonb_array_elements(pieces) WITH ORDINALITY AS p(piece, at)
$$;

-- Lists and linked answers only ever ask for the short row.
CREATE FUNCTION note_row(n notes, whole boolean DEFAULT false)
RETURNS SETOF json LANGUAGE sql STABLE ROWS 1 AS $$
    SELECT json_build_object('id', n.id, 'version', n.version,
        'trashed_at', moment(n.trashed_at), 'own', n.own, 'fields', json_build_object(
            'title', n.title, 'text', CASE WHEN whole THEN n.text END,
            'partial', CASE WHEN NOT whole THEN true END,
            'excerpt', CASE WHEN NOT whole THEN document_excerpt(n.workspace_id, n.excerpt) END,
            'about', (SELECT * FROM about_row(n.workspace_id, n.id)),
            'created_at', moment(n.created_at), 'added_by', n.added_by, 'added_with', n.added_with))
$$;

CREATE FUNCTION file_row(f files) RETURNS SETOF json LANGUAGE sql STABLE ROWS 1 AS $$
    SELECT json_build_object('id', f.id, 'version', f.version,
        'trashed_at', moment(f.trashed_at), 'own', f.own, 'fields', json_build_object(
            'size', c.size, 'media_type', c.media_type,
            'name', f.name, 'about', (SELECT * FROM about_row(f.workspace_id, f.id)),
            'created_at', moment(f.created_at), 'added_by', f.added_by, 'added_with', f.added_with))
    FROM file_contents c WHERE c.workspace_id = f.workspace_id AND c.id = f.content_id
$$;

-- A cursor must still work after a restart and on another server of the same installation.
ALTER TABLE installation ADD COLUMN history_key uuid NOT NULL DEFAULT gen_random_uuid();

-- The entry can belong to any block. Each block gives its entries a key to their own table.
-- The time is when it happened, even for an entry that arrived much later.
CREATE TABLE timeline (
    workspace_id uuid NOT NULL,
    kind text NOT NULL CHECK (kind <> ''),
    entry_id uuid NOT NULL,
    task_id uuid GENERATED ALWAYS AS (CASE WHEN kind = 'task' THEN entry_id END) STORED,
    note_id uuid GENERATED ALWAYS AS (CASE WHEN kind = 'note' THEN entry_id END) STORED,
    file_id uuid GENERATED ALWAYS AS (CASE WHEN kind = 'file' THEN entry_id END) STORED,
    company_id uuid,
    contact_id uuid,
    deal_id uuid,
    target uuid GENERATED ALWAYS AS (coalesce(company_id, contact_id, deal_id)) STORED,
    about boolean NOT NULL,
    mentioned boolean NOT NULL,
    happened_at timestamptz NOT NULL,
    PRIMARY KEY (workspace_id, kind, entry_id, target),
    CHECK (num_nonnulls(company_id, contact_id, deal_id) = 1),
    CHECK (about OR mentioned),
    FOREIGN KEY (workspace_id, task_id) REFERENCES tasks ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, note_id) REFERENCES notes ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, file_id) REFERENCES files ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, company_id) REFERENCES companies ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, contact_id) REFERENCES contacts ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, deal_id) REFERENCES deals ON DELETE CASCADE
);
CREATE INDEX timeline_task ON timeline (workspace_id, task_id);
CREATE INDEX timeline_note ON timeline (workspace_id, note_id);
CREATE INDEX timeline_file ON timeline (workspace_id, file_id);
CREATE INDEX timeline_company ON timeline (workspace_id, company_id);
CREATE INDEX timeline_contact ON timeline (workspace_id, contact_id);
CREATE INDEX timeline_deal ON timeline (workspace_id, deal_id);
CREATE INDEX timeline_of_record ON timeline (workspace_id, target, happened_at DESC, kind, entry_id);

-- Which record caused an automatic change, and what the save answered about it.
ALTER TABLE changed_records ADD COLUMN effect jsonb;

-- One row each time the server sets the day, so undo also restores the end
-- the task stood for. That end survives even the erasure of the task.
CREATE TABLE made_tasks (
    workspace_id uuid NOT NULL,
    deal_id uuid NOT NULL,
    stay integer NOT NULL,
    revision bigint NOT NULL,
    purpose text NOT NULL CHECK (purpose IN ('try_again', 'renew')),
    made_for date NOT NULL,
    task_id uuid,
    -- Once the task is erased nothing else says that no person had deleted it.
    put_away boolean NOT NULL DEFAULT false,
    PRIMARY KEY (workspace_id, deal_id, stay, revision),
    FOREIGN KEY (workspace_id, deal_id, stay) REFERENCES deal_stays ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, revision) REFERENCES record_changes ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, task_id) REFERENCES tasks ON DELETE SET NULL (task_id)
);
CREATE INDEX made_tasks_by_task ON made_tasks (workspace_id, task_id);
CREATE INDEX made_tasks_by_change ON made_tasks (workspace_id, revision);

-- The values the server supplied, only on the changes that supplied them.
-- Removing the task also removes every copy of its title.
CREATE TABLE made_task_values (
    workspace_id uuid NOT NULL,
    task_id uuid NOT NULL,
    revision bigint NOT NULL,
    due date,
    owner uuid REFERENCES accounts,
    title text CHECK (char_length(title) BETWEEN 1 AND 400),
    deal_id uuid NOT NULL,
    PRIMARY KEY (workspace_id, task_id, revision),
    FOREIGN KEY (workspace_id, deal_id) REFERENCES deals ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, task_id) REFERENCES tasks ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, revision) REFERENCES record_changes ON DELETE CASCADE
);
CREATE INDEX made_task_values_by_deal ON made_task_values (workspace_id, deal_id);
CREATE INDEX made_task_values_by_change ON made_task_values (workspace_id, revision);
-- Only the workspaces here at migration time need a pass. A new workspace
-- has no settings row until its first change, and is done from the start.
ALTER TABLE crm_settings ADD COLUMN made_tasks_at timestamptz,
    ADD COLUMN made_tasks_through uuid;
INSERT INTO crm_settings (workspace_id) SELECT id FROM workspaces ON CONFLICT DO NOTHING;
ALTER TABLE crm_settings ALTER COLUMN made_tasks_at SET DEFAULT clock_timestamp();

-- Older saves keep their marks, requests and revisions. Only the last of a stretch has
-- the values before and after. The others point ahead and have an empty list of changes.
ALTER TABLE changed_records ADD COLUMN joined_into bigint CHECK (joined_into > revision),
    ADD FOREIGN KEY (workspace_id, joined_into) REFERENCES record_changes ON DELETE CASCADE;
-- Find and count the keys first. Only the page itself needs the saved fields.
DROP INDEX changed_records_by_record;
CREATE INDEX changed_records_by_record ON changed_records (workspace_id, record_id, revision DESC, place)
    INCLUDE (joined_into);
CREATE INDEX changed_records_joined ON changed_records (workspace_id, joined_into, record_id)
    WHERE joined_into IS NOT NULL;

-- A deleted workspace leaves its folder too, so neither ID can have a foreign key here.
CREATE TABLE unknown_files (
    workspace_id uuid NOT NULL,
    content_id uuid NOT NULL,
    first_seen timestamptz NOT NULL,
    PRIMARY KEY (workspace_id, content_id)
);

-- A pass ends with its agent or membership. An upload keeps the intended links, a download
-- names one file. Only a completed transfer uses the pass, and then it is gone with the name in it.
ALTER TABLE memberships ADD UNIQUE (workspace_id, id, account_id);
ALTER TABLE agents ADD UNIQUE (id, account_id);
CREATE TABLE file_passes (
    -- An upload starts its operation and joins a run before its bytes arrive.
    operation_id uuid NOT NULL DEFAULT gen_random_uuid(),
    run uuid,
    digest bytea PRIMARY KEY CHECK (octet_length(digest) = 32),
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    membership_id uuid NOT NULL,
    account_id uuid NOT NULL,
    agent_id uuid NOT NULL,
    FOREIGN KEY (workspace_id, membership_id, account_id)
        REFERENCES memberships (workspace_id, id, account_id) ON DELETE CASCADE,
    FOREIGN KEY (agent_id, account_id) REFERENCES agents (id, account_id) ON DELETE CASCADE,
    direction text NOT NULL CHECK (direction IN ('upload', 'download')),
    file_id uuid,
    name text CHECK (char_length(name) BETWEEN 1 AND 255),
    -- If erasing a record removed a link, the pass no longer names everything it should.
    target_count integer NOT NULL DEFAULT 0 CHECK (target_count BETWEEN 0 AND 50),
    expires_at timestamptz NOT NULL,
    CHECK ((direction = 'download') = (file_id IS NOT NULL)),
    CHECK ((direction = 'upload') = (name IS NOT NULL)),
    FOREIGN KEY (workspace_id, file_id) REFERENCES files ON DELETE CASCADE,
    UNIQUE (workspace_id, digest)
);
CREATE INDEX file_passes_file ON file_passes (workspace_id, file_id);
CREATE INDEX file_passes_expires ON file_passes (expires_at);
CREATE INDEX file_passes_agent ON file_passes (agent_id);
CREATE INDEX file_passes_member ON file_passes (membership_id);
CREATE INDEX file_passes_pending ON file_passes (workspace_id, account_id, expires_at)
    WHERE run IS NOT NULL;

CREATE TABLE file_pass_about (
    workspace_id uuid NOT NULL,
    digest bytea NOT NULL,
    company_id uuid,
    contact_id uuid,
    deal_id uuid,
    target uuid GENERATED ALWAYS AS (coalesce(company_id, contact_id, deal_id)) STORED,
    PRIMARY KEY (workspace_id, digest, target),
    CHECK (num_nonnulls(company_id, contact_id, deal_id) = 1),
    FOREIGN KEY (workspace_id, digest) REFERENCES file_passes (workspace_id, digest) ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, company_id) REFERENCES companies ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, contact_id) REFERENCES contacts ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, deal_id) REFERENCES deals ON DELETE CASCADE
);
CREATE INDEX file_pass_about_company ON file_pass_about (workspace_id, company_id);
CREATE INDEX file_pass_about_contact ON file_pass_about (workspace_id, contact_id);
CREATE INDEX file_pass_about_deal ON file_pass_about (workspace_id, deal_id);

-- Disputed lines, records that lost their last step and completions that
-- changed nothing. Keep only what the history cannot tell us. A page that waits for an answer
-- asks within days, so after thirty only the fact that the operation was used stays.
CREATE TABLE save_replies (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    operation_id text NOT NULL,
    account_id uuid NOT NULL REFERENCES accounts,
    request bytea NOT NULL,
    records uuid[] NOT NULL,
    versions bigint[] NOT NULL,
    conflicts jsonb NOT NULL,
    without_next_step uuid[] NOT NULL,
    -- Only when a merge gave a different answer from the edit in the request.
    replaced jsonb,
    -- Whom these lines mention, also when they never reached the record.
    mentions uuid[] NOT NULL,
    at timestamptz NOT NULL DEFAULT clock_timestamp(),
    PRIMARY KEY (workspace_id, operation_id)
);
CREATE INDEX save_replies_full ON save_replies (at) WHERE request <> '';
CREATE INDEX save_replies_records ON save_replies USING gin (records);
CREATE INDEX save_replies_steps ON save_replies USING gin (without_next_step);
CREATE INDEX save_replies_mentions ON save_replies USING gin (mentions);

-- Every part of a list uses the day at the start of its transaction.
CREATE OR REPLACE FUNCTION days_since(since timestamptz, zone text) RETURNS integer LANGUAGE sql STABLE PARALLEL SAFE
    RETURN (now() AT TIME ZONE zone)::date - (since AT TIME ZONE zone)::date;

-- Name the deals to refresh, including the old end of a move. Once a task is
-- erased its old links are gone. As for a large change, fall back to the kind.
ALTER FUNCTION record_news(uuid, bigint, jsonb, text[]) RENAME TO direct_record_news;
CREATE FUNCTION record_news(workspace uuid, since bigint, seen jsonb, kinds text[])
RETURNS TABLE (revision bigint, mark text, known boolean, changed jsonb, many text[],
    arranged text[], options boolean, steps uuid[])
LANGUAGE sql STABLE AS $$
    SELECT n.*, CASE WHEN n.changed @> '[{"kind":"task"}]' THEN (
        WITH changes AS (
            SELECT record_id, fields, what FROM changed_records
            WHERE workspace_id = workspace AND revision > since AND kind = 'task'
        ), affected AS (
            SELECT a.deal_id FROM changes c JOIN entry_about a
                ON a.workspace_id = workspace AND a.task_id = c.record_id
                WHERE a.deal_id IS NOT NULL
            UNION
            SELECT (f->'before'->>'id')::uuid FROM changes c, jsonb_array_elements(c.fields) f
                WHERE f->>'field' = 'about' AND f->'before'->>'kind' = 'deal'
        )
        SELECT CASE WHEN count(*) <= 200 AND NOT EXISTS (SELECT FROM changes WHERE what = 'erased')
            THEN coalesce(array_agg(deal_id ORDER BY deal_id), '{}') END FROM affected
    ) END FROM direct_record_news(workspace, since, seen, kinds) n
$$;

-- A stretch has a stable key (its first revision). Each save points to its immediate
-- successor. Only one row moves on each keystroke, however long the stretch.
-- Zero is a change of links alone, which neither joins nor interrupts the writing.
ALTER TABLE changed_records ADD COLUMN stretch bigint CHECK (stretch BETWEEN 0 AND revision);
CREATE INDEX stretches ON changed_records (workspace_id, stretch, revision DESC) WHERE stretch > 0;

CREATE FUNCTION last_save(w uuid, wanted bigint) RETURNS bigint LANGUAGE sql STABLE AS $$
    SELECT coalesce((SELECT last.revision FROM changed_records r
        JOIN changed_records last ON last.workspace_id=w AND last.stretch=r.stretch
            AND last.stretch > 0 AND last.joined_into IS NULL
        WHERE r.workspace_id=w AND r.revision=wanted AND r.joined_into IS NOT NULL), wanted)
$$;

CREATE OR REPLACE FUNCTION in_force(workspace uuid, wanted bigint) RETURNS boolean LANGUAGE plpgsql STABLE AS $$
BEGIN
    wanted := last_save(workspace, wanted);
    RETURN NOT EXISTS (SELECT FROM record_changes u
        WHERE u.workspace_id = workspace AND u.undoes = wanted
            AND in_force(workspace, u.revision));
END
$$;

-- The original 'added' remains the permanent reservation of this ID. For history
-- and undo the last save represents the addition, with all the words still on it.
CREATE VIEW record_versions AS
    SELECT r.workspace_id, r.revision, r.place, r.record_id, r.kind, r.version, r.fields,
        r.stretch, coalesce(first.what, r.what) AS what
    FROM changed_records r LEFT JOIN changed_records first
        ON first.workspace_id=r.workspace_id AND first.revision=r.stretch AND first.place=0
    WHERE r.joined_into IS NULL;

-- An earlier subject is still relevant when removing a person's words.
CREATE INDEX changed_records_about ON changed_records (workspace_id,kind)
    WHERE fields @> '[{"field":"about"}]';
-- An edit with an older base checks for an intervening erasure.
CREATE INDEX changed_records_when_erased ON changed_records (workspace_id,revision)
    WHERE what='erased';
-- A task supplied for an existing deal can be in a revision of its own.
CREATE INDEX changed_records_source ON changed_records (workspace_id,((effect->>'source')::uuid))
    WHERE effect IS NOT NULL;

-- The Notes page counts its authors even during a search. The same index
-- lets a search for an agent skip notes written without one.
CREATE INDEX note_authors ON notes (workspace_id, added_with, added_by, trashed_at);

-- Search in notes by the names of linked records, without visiting the
-- links to tasks and files that happen to name the same records.
CREATE INDEX notes_by_target ON entry_about (workspace_id, target, note_id)
    WHERE note_id IS NOT NULL;

-- Erasing contacts checks for files that would lose their last link.
-- The target and the file ID together answer that without reading unrelated files.
CREATE INDEX files_by_target ON entry_about (workspace_id, target, file_id)
    WHERE file_id IS NOT NULL;
