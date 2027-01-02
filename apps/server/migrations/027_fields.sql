-- A field keeps its key through a rename, deletion and undo. Even after an
-- erase, a script that knows its key must never write to another field.
ALTER TABLE record_fields
    ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid(),
    ADD COLUMN ask boolean NOT NULL DEFAULT false,
    ADD COLUMN removed_at timestamptz,
    ADD COLUMN removed_by uuid,
    ADD COLUMN erasing boolean NOT NULL DEFAULT false CHECK (NOT erasing OR removed_at IS NOT NULL),
    ADD UNIQUE (workspace_id, id),
    ADD UNIQUE (workspace_id, key),
    DROP CONSTRAINT record_fields_type_check,
    ADD CONSTRAINT record_fields_type_check CHECK (type IN
        ('text','number','money','date','choice','several','yes_no','link','person','rating'));

CREATE TABLE record_field_keys (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    key text COLLATE "C" NOT NULL,
    PRIMARY KEY (workspace_id, key)
);
INSERT INTO record_field_keys SELECT workspace_id, key FROM record_fields;

-- What changed about the shape beside options and the records themselves.
ALTER TABLE record_changes ADD COLUMN shape jsonb;
CREATE INDEX record_changes_of_shape ON record_changes (workspace_id, revision)
    WHERE shape IS NOT NULL;

-- The same signal tells an open page to read its fields and options again.
ALTER FUNCTION record_news(uuid, bigint, jsonb, text[]) RENAME TO news_before_fields;
CREATE FUNCTION record_news(workspace uuid, since bigint, seen jsonb, kinds text[])
RETURNS TABLE (revision bigint, mark text, known boolean, changed jsonb, many text[],
    arranged text[], options boolean, steps uuid[])
LANGUAGE sql STABLE AS $$
    SELECT n.revision, n.mark, n.known, n.changed, n.many, n.arranged,
        n.options OR (coalesce(n.known, false) AND EXISTS (
            SELECT FROM record_changes c WHERE c.workspace_id = workspace
                AND c.revision > since AND c.shape IS NOT NULL)), n.steps
    FROM news_before_fields(workspace, since, seen, kinds) n
$$;
-- What stayed when an undo changed a field or an option.
CREATE OR REPLACE FUNCTION stayed_of(workspace uuid, wanted bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN u.shape IS NOT NULL OR u.options IS NOT NULL OR EXISTS (SELECT FROM changed_records r
            WHERE r.workspace_id = workspace AND r.revision = u.revision) THEN 'some' ELSE 'all' END
    FROM record_changes u
    WHERE u.workspace_id = workspace AND u.undoes = wanted AND in_force(workspace, u.revision)
        AND (EXISTS (SELECT FROM changed_records r JOIN record_undo_kept k
                ON k.workspace_id = workspace AND k.run = u.run AND k.record_id = r.record_id
                    AND wanted = ANY(k.changes)
                WHERE r.workspace_id = workspace AND r.revision = wanted)
            OR EXISTS (SELECT FROM record_undo_kept k WHERE k.workspace_id = workspace
                AND k.run = u.run AND k.kind IN ('field', 'option') AND wanted = ANY(k.changes)))
$$;

-- In a run each choice stands on its own. Include fields in the trash,
-- since someone can restore them while the run still stands.
ALTER FUNCTION run_values(uuid, uuid[], uuid[], bigint, jsonb) RENAME TO run_with_rules;
CREATE FUNCTION run_values(workspace uuid, runs uuid[], these uuid[], since bigint, rules jsonb)
RETURNS TABLE (run uuid, kind text, record_id uuid, what text, field text, parts jsonb,
    came bigint[], at timestamptz, stands boolean, hidden boolean) LANGUAGE sql STABLE AS $$
    SELECT * FROM run_with_rules(workspace, runs, these, since, rules || coalesce((
        SELECT jsonb_agg(jsonb_build_object('kind', f.kind, 'field', f.key, 'many', true,
            'always', false))
        FROM record_fields f WHERE f.workspace_id = workspace AND f.type = 'several'
    ), '[]'::jsonb))
$$;

-- A place belongs to one field even while it waits in the trash. A new
-- field may share a pool with a different type, never a place.
CREATE FUNCTION field_pool(of_type text) RETURNS text LANGUAGE sql IMMUTABLE
RETURN CASE of_type WHEN 'date' THEN 'd' WHEN 'several' THEN 'm'
    WHEN 'text' THEN 't' WHEN 'link' THEN 't'
    WHEN 'number' THEN 'n' WHEN 'money' THEN 'n' WHEN 'rating' THEN 'n'
    ELSE 'c' END;
CREATE FUNCTION field_capacity(pool text) RETURNS integer LANGUAGE sql IMMUTABLE
RETURN CASE pool WHEN 't' THEN 15 WHEN 'd' THEN 10 WHEN 'm' THEN 10 ELSE 20 END;

ALTER TABLE record_fields ADD COLUMN slot integer
    CHECK (slot BETWEEN 1 AND field_capacity(field_pool(type)));
CREATE UNIQUE INDEX one_field_per_slot ON record_fields(workspace_id,kind,field_pool(type),slot)
    WHERE slot IS NOT NULL;

WITH numbered AS (
    SELECT workspace_id,id,field_pool(type) AS pool,
        row_number() OVER (PARTITION BY workspace_id,kind,field_pool(type) ORDER BY place,key) AS n
    FROM record_fields
)
UPDATE record_fields f SET slot=n.n FROM numbered n
WHERE f.workspace_id=n.workspace_id AND f.id=n.id AND n.n <= field_capacity(n.pool);

CREATE FUNCTION place_field() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pool text := field_pool(NEW.type);
BEGIN
    SELECT min(n) INTO NEW.slot FROM generate_series(1,field_capacity(pool)) n
    WHERE NOT EXISTS (SELECT FROM record_fields f WHERE f.workspace_id=NEW.workspace_id
        AND f.kind=NEW.kind AND field_pool(f.type)=pool AND f.slot=n);
    RETURN NEW;
END $$;
CREATE TRIGGER place_field BEFORE INSERT ON record_fields FOR EACH ROW EXECUTE FUNCTION place_field();

-- One row per record, including the trash. The name and date of deletion
-- let an ordinary list find the first page without reading the full rows.
-- PostgreSQL walks over every column before the one it wants, also the empty
-- ones. The first places of each type are taken first, so they stand first.
CREATE TABLE typed_companies (
    workspace_id uuid NOT NULL,
    id uuid NOT NULL,
    name text COLLATE neutral,
    trashed_at timestamptz,
    c1 uuid, c2 uuid, c3 uuid, c4 uuid, c5 uuid,
    n1 numeric, n2 numeric, n3 numeric, n4 numeric, n5 numeric,
    d1 date, d2 date, d3 date, d4 date, d5 date,
    t1 text COLLATE neutral, t2 text COLLATE neutral, t3 text COLLATE neutral, t4 text COLLATE neutral, t5 text COLLATE neutral,
    m1 uuid[], m2 uuid[], m3 uuid[], m4 uuid[], m5 uuid[],
    b1 boolean, b2 boolean, b3 boolean, b4 boolean, b5 boolean,
    currency1 text, currency2 text, currency3 text, currency4 text, currency5 text,
    c6 uuid, c7 uuid, c8 uuid, c9 uuid, c10 uuid,
    n6 numeric, n7 numeric, n8 numeric, n9 numeric, n10 numeric,
    d6 date, d7 date, d8 date, d9 date, d10 date,
    t6 text COLLATE neutral, t7 text COLLATE neutral, t8 text COLLATE neutral, t9 text COLLATE neutral, t10 text COLLATE neutral,
    m6 uuid[], m7 uuid[], m8 uuid[], m9 uuid[], m10 uuid[],
    b6 boolean, b7 boolean, b8 boolean, b9 boolean, b10 boolean,
    currency6 text, currency7 text, currency8 text, currency9 text, currency10 text,
    c11 uuid, c12 uuid, c13 uuid, c14 uuid, c15 uuid,
    n11 numeric, n12 numeric, n13 numeric, n14 numeric, n15 numeric,
    t11 text COLLATE neutral, t12 text COLLATE neutral, t13 text COLLATE neutral, t14 text COLLATE neutral, t15 text COLLATE neutral,
    b11 boolean, b12 boolean, b13 boolean, b14 boolean, b15 boolean,
    currency11 text, currency12 text, currency13 text, currency14 text, currency15 text,
    c16 uuid, c17 uuid, c18 uuid, c19 uuid, c20 uuid,
    n16 numeric, n17 numeric, n18 numeric, n19 numeric, n20 numeric,
    b16 boolean, b17 boolean, b18 boolean, b19 boolean, b20 boolean,
    currency16 text, currency17 text, currency18 text, currency19 text, currency20 text,
    PRIMARY KEY (workspace_id, id),
    FOREIGN KEY (workspace_id, id) REFERENCES companies ON DELETE CASCADE
);
-- Keep the company before the optional values. A list can read the link
-- without walking every slot or fetching the full record.
CREATE TABLE typed_contacts (main_company uuid, LIKE typed_companies INCLUDING INDEXES,
    FOREIGN KEY (workspace_id, id) REFERENCES contacts ON DELETE CASCADE);
-- Adding up numbers by a field of the company reads every contact. This has
-- all that it needs and is less than half as large.
CREATE INDEX numbers_of_contacts ON typed_contacts (workspace_id, main_company)
    INCLUDE (id, trashed_at, n1, n2, n3, n4, n5, n6, n7, n8, n9, n10,
        n11, n12, n13, n14, n15, n16, n17, n18, n19, n20);
CREATE TABLE typed_deals (company uuid, LIKE typed_companies INCLUDING INDEXES,
    FOREIGN KEY (workspace_id, id) REFERENCES deals ON DELETE CASCADE);

-- Compile one projection for a whole statement. Keys are quoted as
-- literals. An amount and its currency share a place, as do an ID and a
-- boolean (only one of the two is ever present).
CREATE FUNCTION copy_values(workspace uuid, of_kind text, records text, rebuilding boolean)
RETURNS text LANGUAGE plpgsql STABLE AS $$
DECLARE
    f record;
    names text := 'name,trashed_at';
    expressions text;
    source text := CASE WHEN rebuilding THEN records ELSE 'written' END;
    destination text := 'typed_' || records;
    updates text;
    incoming text;
BEGIN
    names := names || CASE of_kind WHEN 'contact' THEN ',main_company'
        WHEN 'deal' THEN ',company' ELSE '' END;
    expressions := names;
    FOR f IN SELECT type, slot, substr(key,5) AS key, field_pool(type) AS pool
        FROM record_fields WHERE workspace_id=workspace AND kind=of_kind AND slot IS NOT NULL
    LOOP
        names := names || ',' || CASE WHEN f.type='yes_no' THEN 'b' ELSE f.pool END || f.slot;
        expressions := expressions || ', ' || format(CASE
            WHEN f.type='yes_no' THEN '(own->>%L)::boolean'
            WHEN f.type='money' THEN '(own->%L->>''total'')::numeric'
            WHEN f.pool='n' THEN '(own->%L)::numeric'
            WHEN f.pool='c' THEN '(own->>%L)::uuid'
            WHEN f.pool='d' THEN '(own->>%L)::date'
            WHEN f.pool='m' THEN '(SELECT array_agg(v::uuid) FROM jsonb_array_elements_text(own->%L) v)'
            ELSE 'own->>%L' END, f.key);
        IF f.type='money' THEN
            names := names || ',currency' || f.slot;
            expressions := expressions || format(', own->%L->>''currency''', f.key);
        END IF;
    END LOOP;
    -- The repair replaces even unused columns. A normal write need only
    -- set the ones that belong to a field.
    IF rebuilding THEN
        SELECT string_agg(quote_ident(attname),',') INTO updates FROM pg_attribute
        WHERE attrelid=destination::regclass AND attnum>0 AND NOT attisdropped
            AND attname NOT IN ('workspace_id','id');
    ELSE
        updates := names;
    END IF;
    incoming := 'excluded.' || replace(updates,',',',excluded.');
    RETURN format('INSERT INTO %I AS t (workspace_id,id,%s)
        SELECT workspace_id,id,%s FROM %I WHERE workspace_id=$1
        ON CONFLICT (workspace_id,id) DO UPDATE SET (%s)=(%s)
        WHERE t IS DISTINCT FROM excluded', destination,names,expressions,source,updates,incoming);
END $$;

CREATE FUNCTION keep_values() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE workspace uuid;
BEGIN
    FOR workspace IN SELECT DISTINCT workspace_id FROM written LOOP
        EXECUTE copy_values(workspace,TG_ARGV[0],TG_TABLE_NAME,false) USING workspace;
    END LOOP;
    RETURN NULL;
END $$;

CREATE TRIGGER keep_added AFTER INSERT ON contacts REFERENCING NEW TABLE AS written
    FOR EACH STATEMENT EXECUTE FUNCTION keep_values('contact');
CREATE TRIGGER keep_changed AFTER UPDATE ON contacts REFERENCING NEW TABLE AS written
    FOR EACH STATEMENT EXECUTE FUNCTION keep_values('contact');
CREATE TRIGGER keep_added AFTER INSERT ON companies REFERENCING NEW TABLE AS written
    FOR EACH STATEMENT EXECUTE FUNCTION keep_values('company');
CREATE TRIGGER keep_changed AFTER UPDATE ON companies REFERENCING NEW TABLE AS written
    FOR EACH STATEMENT EXECUTE FUNCTION keep_values('company');
CREATE TRIGGER keep_added AFTER INSERT ON deals REFERENCING NEW TABLE AS written
    FOR EACH STATEMENT EXECUTE FUNCTION keep_values('deal');
CREATE TRIGGER keep_changed AFTER UPDATE ON deals REFERENCING NEW TABLE AS written
    FOR EACH STATEMENT EXECUTE FUNCTION keep_values('deal');

-- The migration and the operator's repair use the same projections.
CREATE FUNCTION typed_projections()
RETURNS TABLE(workspace_id uuid,kind text,statement text) LANGUAGE sql STABLE AS $$
    SELECT w.id, k.of_kind, copy_values(w.id,k.of_kind,k.records,true)
    FROM workspaces w CROSS JOIN (VALUES ('company','companies'),('contact','contacts'),('deal','deals'))
        AS k(of_kind,records)
$$;
DO $$
DECLARE projection record;
BEGIN
    FOR projection IN SELECT * FROM typed_projections() LOOP
        EXECUTE projection.statement USING projection.workspace_id;
    END LOOP;
END $$;

-- A large change by a person has a run, too. An agent's next ordinary
-- save must never extend one of these runs.
ALTER TABLE record_changes DROP CONSTRAINT record_changes_run_check,
    ADD CONSTRAINT record_changes_run_check CHECK (
        CASE WHEN only_arranged THEN run IS NULL
             WHEN agent IS NOT NULL OR undoes IS NOT NULL THEN run IS NOT NULL
             ELSE run IS NULL OR account_id IS NOT NULL END);

CREATE TABLE jobs (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    id uuid NOT NULL DEFAULT gen_random_uuid(),
    operation_id text NOT NULL,
    request bytea,
    account_id uuid NOT NULL REFERENCES accounts,
    -- No foreign key. When this membership ends a later one cannot take over.
    membership_id uuid NOT NULL,
    source text NOT NULL,
    agent text,
    work jsonb,
    needs uuid[] NOT NULL,
    kind text NOT NULL,
    run uuid,
    mark uuid,
    started_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    ended_at timestamptz,
    reason text,
    total bigint NOT NULL DEFAULT 0,
    done bigint NOT NULL DEFAULT 0,
    changed bigint NOT NULL DEFAULT 0,
    skipped bigint NOT NULL DEFAULT 0,
    PRIMARY KEY (workspace_id, id),
    UNIQUE (workspace_id, operation_id),
    CHECK (0 <= changed AND 0 <= skipped AND changed + skipped <= done AND done <= total),
    CHECK (ended_at IS NULL OR done = total OR reason IS NOT NULL)
);
CREATE INDEX jobs_pending ON jobs (workspace_id, started_at, id) WHERE ended_at IS NULL;
CREATE UNIQUE INDEX jobs_run ON jobs (workspace_id, run) WHERE run IS NOT NULL;

-- Only IDs and versions, never a copy of the old values. One row per
-- ordinary save keeps both settling the set and advancing it cheap.
CREATE TABLE job_parts (
    workspace_id uuid NOT NULL,
    job_id uuid NOT NULL,
    part bigint NOT NULL,
    ids uuid[] NOT NULL,
    versions bigint[] NOT NULL,
    changed uuid[],
    skipped jsonb,
    PRIMARY KEY (workspace_id, job_id, part),
    FOREIGN KEY (workspace_id, job_id) REFERENCES jobs ON DELETE CASCADE,
    CHECK (cardinality(ids) = cardinality(versions))
);

-- Both the removal and its undo can retire a field or an option. A job
-- which needed it ends even if it is restored before the next part.
CREATE FUNCTION retire_job_input() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    UPDATE jobs SET ended_at=coalesce(ended_at, clock_timestamp()),
        reason=CASE WHEN ended_at IS NULL THEN TG_ARGV[0] ELSE reason END,
        work=NULL, request=NULL
    WHERE workspace_id=NEW.workspace_id AND NEW.id=ANY(needs)
        AND (ended_at IS NULL OR request IS NOT NULL);
    RETURN NULL;
END $$;
CREATE TRIGGER field_in_jobs AFTER UPDATE OF removed_at ON record_fields
    FOR EACH ROW WHEN (OLD.removed_at IS NULL AND NEW.removed_at IS NOT NULL)
    EXECUTE FUNCTION retire_job_input('field_removed');
CREATE TRIGGER option_in_jobs AFTER UPDATE OF removed_at ON record_options
    FOR EACH ROW WHEN (OLD.removed_at IS NULL AND NEW.removed_at IS NOT NULL)
    EXECUTE FUNCTION retire_job_input('option_removed');

-- An undo has a run of its own. Its parts use the negative revision for
-- their order, so the latest save goes back first.
ALTER TABLE jobs ADD COLUMN undoes uuid,
    -- Which fields it sets, by key, so that people read what it is about. None moves to the trash.
    ADD COLUMN fields text[] NOT NULL DEFAULT '{}',
    ADD COLUMN needs_admin boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX one_undo ON jobs (workspace_id,undoes)
    WHERE undoes IS NOT NULL AND ended_at IS NULL;

-- Job notices have their own position. Even stopping a job or finishing
-- with a part that changed nothing has to wake a page. An ordinary edit in
-- between must never swallow the final refresh.
CREATE TABLE job_clocks (
    workspace_id uuid PRIMARY KEY REFERENCES workspaces ON DELETE CASCADE,
    position bigint NOT NULL
);
ALTER TABLE jobs
    ADD COLUMN told bigint,
    ADD COLUMN refreshed bigint,
    ADD COLUMN told_at timestamptz,
    ADD COLUMN refreshed_at timestamptz,
    ADD COLUMN progress jsonb,
    ADD COLUMN latest bigint,
    ADD COLUMN affected text[] NOT NULL DEFAULT '{}';
CREATE INDEX job_notices ON jobs (workspace_id,told) WHERE told IS NOT NULL;

CREATE FUNCTION tell_job() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
    at_time timestamptz := clock_timestamp();
    last_save bigint;
BEGIN
    IF NEW.run IS NULL OR OLD.ended_at IS NOT NULL OR
        (NEW.done=OLD.done AND NEW.total=OLD.total AND NEW.ended_at IS NULL) THEN
        RETURN NEW;
    END IF;
    IF NEW.done > OLD.done THEN
        SELECT revision INTO last_save FROM record_changes
            WHERE workspace_id=NEW.workspace_id AND run=NEW.run ORDER BY revision DESC LIMIT 1;
        IF last_save IS DISTINCT FROM OLD.latest THEN
            NEW.latest := last_save;
            NEW.affected := ARRAY(SELECT unnest(OLD.affected) UNION
                SELECT kind FROM changed_records WHERE workspace_id=NEW.workspace_id
                    AND revision=last_save);
        END IF;
    END IF;
    IF NEW.ended_at IS NULL AND at_time < OLD.told_at + interval '2 seconds' THEN
        RETURN NEW;
    END IF;
    INSERT INTO job_clocks AS n VALUES(NEW.workspace_id,1)
        ON CONFLICT (workspace_id) DO UPDATE SET position=n.position+1
        RETURNING position INTO NEW.told;
    NEW.told_at := at_time;
    IF NEW.ended_at IS NOT NULL OR at_time >= OLD.refreshed_at + interval '5 seconds' THEN
        NEW.refreshed := NEW.told;
        NEW.refreshed_at := at_time;
    END IF;
    NEW.refreshed_at := coalesce(NEW.refreshed_at,at_time);
    NEW.progress := jsonb_build_object('id',NEW.id,'account_id',NEW.account_id,'kind',NEW.kind,
        'fields',NEW.fields,'option_ids',NEW.option_ids,'kinds',NEW.kinds,
        'total',NEW.total,'done',NEW.done,'changed',NEW.changed,'skipped',NEW.skipped,
        'same',NEW.done-NEW.changed-NEW.skipped,'ended',NEW.ended_at IS NOT NULL);
    PERFORM pg_notify('snowblocks','records/' || NEW.workspace_id);
    RETURN NEW;
END $$;
CREATE TRIGGER progress BEFORE UPDATE OF total,done,ended_at ON jobs
    FOR EACH ROW EXECUTE FUNCTION tell_job();

-- Only the clock announces parts. All other changes still wake everyone.
CREATE FUNCTION announce_save() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.run IS NULL OR NOT EXISTS (SELECT FROM jobs
        WHERE workspace_id=NEW.workspace_id AND run=NEW.run) THEN
        PERFORM pg_notify('snowblocks','records/' || NEW.workspace_id);
    END IF;
    RETURN NULL;
END $$;
DROP TRIGGER announce ON record_changes;
CREATE TRIGGER announce AFTER INSERT ON record_changes
    FOR EACH ROW EXECUTE FUNCTION announce_save();

-- Keep the usual news for edits between parts, including the IDs of
-- precisely those tasks that changed outside a job.
CREATE VIEW ordinary_records AS
    SELECT r.* FROM changed_records r WHERE NOT EXISTS (
        SELECT FROM record_changes c JOIN jobs j ON j.workspace_id=c.workspace_id AND j.run=c.run
        WHERE c.workspace_id=r.workspace_id AND c.revision=r.revision);

CREATE OR REPLACE FUNCTION direct_record_news(workspace uuid, since bigint, seen jsonb, kinds text[])
RETURNS TABLE (revision bigint, mark text, known boolean, changed jsonb, many text[],
    arranged text[], options boolean)
LANGUAGE sql STABLE AS $$
    SELECT now.revision, record_mark(workspace, now.revision), past.known,
        CASE WHEN past.known AND told.count <= 200 THEN told.records ELSE '[]' END,
        CASE WHEN past.known AND told.count > 200 THEN ARRAY(
            SELECT kind FROM unnest(kinds) kind WHERE EXISTS (SELECT FROM ordinary_records c
                WHERE c.workspace_id = workspace AND c.kind = kind.kind AND c.revision > since)
        ) ELSE '{}' END,
        CASE WHEN past.known THEN ARRAY(SELECT DISTINCT a.one->>'column' FROM record_changes c
            CROSS JOIN LATERAL jsonb_array_elements(c.arranged) a (one)
            WHERE c.workspace_id = workspace AND c.revision > since AND c.arranged IS NOT NULL
            ORDER BY 1) ELSE '{}' END,
        coalesce(past.known, false) AND EXISTS (SELECT FROM record_changes c
            WHERE c.workspace_id = workspace AND c.revision > since AND c.options IS NOT NULL)
    FROM (SELECT coalesce((SELECT r.revision FROM record_revisions r
        WHERE r.workspace_id = workspace), 0) AS revision) now
    CROSS JOIN LATERAL (SELECT bool_and(coalesce(record_mark(workspace, s.revision) = s.mark, false))
        AS known FROM jsonb_to_recordset(seen) AS s (revision bigint, mark text)) past
    CROSS JOIN LATERAL (SELECT count(*) AS count, coalesce(jsonb_agg(DISTINCT
            jsonb_build_object('kind', c.kind, 'id', c.record_id)), '[]') AS records
        FROM (SELECT kind, record_id FROM ordinary_records WHERE workspace_id = workspace
            AND ordinary_records.revision > since
            ORDER BY ordinary_records.revision LIMIT 201) c) told
$$;

CREATE OR REPLACE FUNCTION news_before_fields(workspace uuid, since bigint, seen jsonb, kinds text[])
RETURNS TABLE (revision bigint, mark text, known boolean, changed jsonb, many text[],
    arranged text[], options boolean, steps uuid[])
LANGUAGE sql STABLE AS $$
    SELECT n.*, CASE WHEN n.changed @> '[{"kind":"task"}]' THEN (
        WITH changes AS (
            SELECT record_id, fields, what FROM ordinary_records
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

-- A page that missed several notices needs only the latest per job and
-- one refresh for all affected kinds. A new page already has a revision.
CREATE FUNCTION job_news(workspace uuid, since bigint, heard bigint)
RETURNS TABLE (jobs bigint, progress jsonb, refresh text[], quiet boolean)
LANGUAGE sql STABLE AS $$
    WITH notices AS MATERIALIZED (
        SELECT j.progress,j.affected,j.refreshed FROM jobs j
        WHERE j.workspace_id=workspace AND j.told IS NOT NULL
            AND CASE WHEN heard IS NULL THEN j.ended_at IS NULL OR j.latest>since
                ELSE j.told>heard END ORDER BY j.told
    )
    SELECT coalesce((SELECT position FROM job_clocks WHERE workspace_id=workspace),0),
        coalesce((SELECT jsonb_agg(n.progress) FROM notices n),'[]'),
        ARRAY(SELECT DISTINCT unnest(n.affected) FROM notices n
            WHERE n.refreshed>coalesce(heard,0) ORDER BY 1),
        NOT EXISTS (SELECT FROM record_changes c WHERE c.workspace_id=workspace AND c.revision>since
            AND NOT EXISTS (SELECT FROM jobs j WHERE j.workspace_id=workspace AND j.run=c.run))
$$;

-- An unsuccessful save retries the same part after 1, 2, 4, 8 and 16 seconds.
ALTER TABLE jobs ADD COLUMN failures integer NOT NULL DEFAULT 0,
    ADD COLUMN retry_at timestamptz;

-- Keep the immediate destination. Undoing a later removal then repairs
-- every chain that passed through it. A removed row with NULL means empty.
ALTER TABLE record_options ADD COLUMN successor uuid;
UPDATE record_options o SET successor = (
    SELECT (v->'to'->>'id')::uuid FROM record_changes c,
        LATERAL jsonb_array_elements(c.options) v
    WHERE c.workspace_id=o.workspace_id AND v->>'id'=o.id::text AND v->>'what'='removed'
    ORDER BY c.revision DESC LIMIT 1
) WHERE removed_at IS NOT NULL;

CREATE FUNCTION offered_option(workspace uuid, wanted uuid) RETURNS uuid
LANGUAGE sql STABLE AS $$
    WITH RECURSIVE chain(id,removed_at,successor) AS (
        SELECT id,removed_at,successor FROM record_options
            WHERE workspace_id=workspace AND id=wanted
        UNION
        SELECT o.id,o.removed_at,o.successor FROM record_options o JOIN chain c ON o.id=c.successor
            WHERE o.workspace_id=workspace AND c.removed_at IS NOT NULL
    ) SELECT id FROM chain WHERE removed_at IS NULL
$$;

-- An undo can include options from more than one field.
CREATE FUNCTION admin_options(changed jsonb) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
    SELECT EXISTS (SELECT FROM jsonb_array_elements(changed) o
        WHERE o->>'list' NOT LIKE '%.own.%')
$$;

-- An editor's job can add an option of a team field. It takes the
-- exclusive option lock without asking for an administrator's rights.
ALTER TABLE jobs ADD COLUMN changes_options boolean NOT NULL DEFAULT false;


-- Keep the IDs on the run for its history. Only a live removal reserves
-- its options, even while waiting for the job ahead of it. Every exit,
-- including the last failed retry, releases them in that same transaction.
ALTER TABLE jobs ADD COLUMN option_ids uuid[] NOT NULL DEFAULT '{}',
    ADD COLUMN kinds text[] NOT NULL DEFAULT '{}',
    ADD COLUMN removing boolean NOT NULL DEFAULT false;
-- A removal can span several kinds. Undoing its undo sometimes adds
-- parts for new records, before the revision which retires the option.
ALTER TABLE job_parts ADD COLUMN kind text, ADD COLUMN undo_revision bigint;

-- A handover keeps the two accounts by ID. Even a completed handover
-- reads their names afresh. Its undo keeps the same subject for access.
ALTER TABLE jobs ADD COLUMN handed_from uuid REFERENCES accounts,
    ADD COLUMN handed_to uuid REFERENCES accounts,
    ADD COLUMN giving_back boolean NOT NULL DEFAULT false,
    ADD CHECK ((handed_from IS NULL) = (handed_to IS NULL));
ALTER TABLE job_parts ADD COLUMN kinds text[],
    ADD CHECK (cardinality(kinds) = cardinality(ids));

CREATE FUNCTION can_read_job(j jobs, reader uuid) RETURNS boolean
LANGUAGE sql STABLE AS $$
    SELECT j.handed_from IS NULL OR EXISTS (
        SELECT FROM memberships m WHERE m.workspace_id=j.workspace_id AND m.account_id=reader
            AND (m.role='owner' OR (m.role='admin' AND NOT EXISTS (
                SELECT FROM memberships o WHERE o.workspace_id=j.workspace_id
                    AND o.account_id=j.handed_from AND o.role='owner'))))
$$;

CREATE FUNCTION job_person(workspace uuid, person uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT jsonb_build_object('account_id',a.id,'username',a.username,'name',a.name,
        'left',NOT EXISTS(SELECT FROM memberships WHERE workspace_id=workspace AND account_id=a.id))
    FROM accounts a WHERE a.id=person
$$;

CREATE FUNCTION handover_of(j jobs) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN j.handed_from IS NOT NULL THEN jsonb_build_object(
        'by',job_person(j.workspace_id,j.account_id),
        'from',job_person(j.workspace_id,CASE WHEN j.giving_back THEN j.handed_to ELSE j.handed_from END),
        'to',job_person(j.workspace_id,CASE WHEN j.giving_back THEN j.handed_from ELSE j.handed_to END)) END
$$;

CREATE FUNCTION progress_of(j jobs, reader uuid) RETURNS jsonb
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN j.handed_from IS NULL THEN j.progress
        WHEN can_read_job(j,reader) THEN j.progress || jsonb_build_object('handover',handover_of(j)) END
$$;

-- Every page still refreshes the affected kinds, including pages that
-- may not see who handed over how many records.
DROP FUNCTION job_news(uuid,bigint,bigint);
CREATE FUNCTION job_news(workspace uuid, since bigint, heard bigint, reader uuid)
RETURNS TABLE (jobs bigint, progress jsonb, refresh text[], quiet boolean)
LANGUAGE sql STABLE AS $$
    WITH notices AS MATERIALIZED (
        SELECT progress_of(j,reader) AS progress,j.affected,j.refreshed FROM jobs j
        WHERE j.workspace_id=workspace AND j.told IS NOT NULL
            AND CASE WHEN heard IS NULL THEN j.ended_at IS NULL OR j.latest>since
                ELSE j.told>heard END ORDER BY j.told
    )
    SELECT coalesce((SELECT position FROM job_clocks WHERE workspace_id=workspace),0),
        coalesce((SELECT jsonb_agg(n.progress) FROM notices n WHERE n.progress IS NOT NULL),'[]'),
        ARRAY(SELECT DISTINCT unnest(n.affected) FROM notices n
            WHERE n.refreshed>coalesce(heard,0) ORDER BY 1),
        NOT EXISTS (SELECT FROM record_changes c WHERE c.workspace_id=workspace AND c.revision>since
            AND NOT EXISTS (SELECT FROM jobs j WHERE j.workspace_id=workspace AND j.run=c.run))
        AND NOT EXISTS (SELECT FROM notices WHERE progress IS NULL AND refreshed>coalesce(heard,0))
$$;
