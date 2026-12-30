-- Deals, and everything that is saved with one.
-- docs/adr/0022-money-and-rates.md, 0023-stages-stays-and-endings.md and
-- 0024-the-order-on-the-board.md say why it is saved like this. `src/native_blocks/crm/deals.rs`
-- reads and writes it.

-- The stages of a deal are options as well, and so are its types, the reasons for losing one and
-- what a contact does in it.
ALTER TABLE record_options
    -- How likely a deal in this stage is won, in percent.
    ADD COLUMN chance smallint CHECK (chance BETWEEN 0 AND 100),
    -- The most days that a deal should stay in it. Empty if nobody minds.
    ADD COLUMN most_days integer CHECK (most_days BETWEEN 1 AND 9999),
    -- Since when nobody is offered it any more. Its row stays, so that the history can name it.
    ADD COLUMN removed_at timestamptz,
    -- One that goes between two others gets the middle of theirs, so no other one changes for it.
    ALTER COLUMN place TYPE numeric,
    DROP CONSTRAINT record_options_means_check,
    ADD CONSTRAINT record_options_means_check
        CHECK (means IN ('prospect', 'customer', 'won', 'lost', 'renewal')),
    ADD CHECK ((list = 'stage') = (chance IS NOT NULL)),
    ADD CHECK (most_days IS NULL OR list = 'stage' AND means IS NULL);

-- The numbers that only the options of some lists have.
CREATE FUNCTION option_numbers(o record_options) RETURNS jsonb LANGUAGE sql IMMUTABLE
    RETURN jsonb_strip_nulls(jsonb_build_object('chance', o.chance, 'most_days', o.most_days));

-- A field of a team can be money as well.
ALTER TABLE record_fields DROP CONSTRAINT record_fields_type_check,
    ADD CONSTRAINT record_fields_type_check
        CHECK (type IN ('text', 'number', 'money', 'date', 'choice', 'person'));

DROP FUNCTION first_options();
CREATE FUNCTION first_options()
RETURNS TABLE (list text, name text, colour text, place integer, means text, chance smallint,
    most_days integer)
LANGUAGE sql IMMUTABLE AS $$
    VALUES ('status', 'Prospect', 'blue', 1, 'prospect', NULL::smallint, NULL::integer),
        ('status', 'Customer', 'green', 2, 'customer', NULL, NULL),
        ('status', 'Former customer', 'slate', 3, NULL, NULL, NULL),
        ('status', 'Partner', 'violet', 4, NULL, NULL, NULL),
        ('industry', 'Software', 'blue', 1, NULL, NULL, NULL),
        ('industry', 'Services', 'teal', 2, NULL, NULL, NULL),
        ('industry', 'Finance', 'green', 3, NULL, NULL, NULL),
        ('industry', 'Healthcare', 'red', 4, NULL, NULL, NULL),
        ('industry', 'Manufacturing', 'orange', 5, NULL, NULL, NULL),
        ('industry', 'Construction', 'amber', 6, NULL, NULL, NULL),
        ('industry', 'Real estate', 'violet', 7, NULL, NULL, NULL),
        ('industry', 'Retail', 'pink', 8, NULL, NULL, NULL),
        ('industry', 'Food and hospitality', 'amber', 9, NULL, NULL, NULL),
        ('industry', 'Transport and logistics', 'orange', 10, NULL, NULL, NULL),
        ('industry', 'Education', 'blue', 11, NULL, NULL, NULL),
        ('industry', 'Media', 'pink', 12, NULL, NULL, NULL),
        ('industry', 'Energy', 'green', 13, NULL, NULL, NULL),
        ('industry', 'Public sector', 'slate', 14, NULL, NULL, NULL),
        ('industry', 'Non-profit', 'teal', 15, NULL, NULL, NULL),
        ('source', 'Website', 'blue', 1, NULL, NULL, NULL),
        ('source', 'Referral', 'green', 2, NULL, NULL, NULL),
        ('source', 'Event', 'violet', 3, NULL, NULL, NULL),
        ('source', 'Cold outreach', 'teal', 4, NULL, NULL, NULL),
        ('source', 'Advertising', 'orange', 5, NULL, NULL, NULL),
        ('source', 'Partner', 'pink', 6, NULL, NULL, NULL),
        ('stage', 'New', 'slate', 1, NULL, 10, 7),
        ('stage', 'Meeting', 'blue', 2, NULL, 30, 14),
        ('stage', 'Proposal', 'violet', 3, NULL, 50, 21),
        ('stage', 'Negotiation', 'amber', 4, NULL, 80, 14),
        ('stage', 'Won', 'green', 5, 'won', 100, NULL),
        ('stage', 'Lost', 'red', 6, 'lost', 0, NULL),
        ('type', 'New business', 'blue', 1, NULL, NULL, NULL),
        ('type', 'Expansion', 'green', 2, NULL, NULL, NULL),
        ('type', 'Renewal', 'violet', 3, 'renewal', NULL, NULL),
        ('lost_because', 'Price', 'orange', 1, NULL, NULL, NULL),
        ('lost_because', 'Timing', 'amber', 2, NULL, NULL, NULL),
        ('lost_because', 'Chose another product', 'violet', 3, NULL, NULL, NULL),
        ('lost_because', 'No answer', 'slate', 4, NULL, NULL, NULL),
        ('lost_because', 'Missing feature', 'pink', 5, NULL, NULL, NULL),
        ('role', 'Decides', 'violet', 1, NULL, NULL, NULL),
        ('role', 'Signs', 'green', 2, NULL, NULL, NULL),
        ('role', 'Uses it', 'blue', 3, NULL, NULL, NULL),
        ('role', 'On our side', 'teal', 4, NULL, NULL, NULL),
        ('role', 'Introduced us', 'orange', 5, NULL, NULL, NULL)
$$;
-- A workspace that is there already has the others, and may have changed them.
INSERT INTO record_options (workspace_id, list, name, colour, place, means, chance, most_days)
SELECT w.id, o.* FROM workspaces w CROSS JOIN first_options() o
WHERE o.list IN ('stage', 'type', 'lost_because', 'role');

CREATE OR REPLACE FUNCTION add_first_options() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO record_options (workspace_id, list, name, colour, place, means, chance, most_days)
    SELECT NEW.id, o.* FROM first_options() o;
    RETURN NULL;
END
$$;

CREATE TABLE deals (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    id uuid NOT NULL,
    version bigint NOT NULL,
    name text COLLATE neutral NOT NULL CHECK (name <> ''),
    alike text COLLATE "C" NOT NULL GENERATED ALWAYS AS (plain(name)) STORED,
    -- A deal has a company, a contact or both, until those are erased.
    company uuid,
    stage uuid NOT NULL,
    -- What it is worth is one value of four parts. Six decimals, so that twelve months of a price
    -- for a year are that price again.
    once numeric(18, 6) CHECK (once BETWEEN 0 AND 999999999999.99),
    monthly numeric(18, 6) CHECK (monthly BETWEEN 0 AND 999999999999.99),
    months smallint CHECK (months BETWEEN 1 AND 240),
    currency text CHECK (currency ~ '^[A-Z]{3}$'),
    -- All of it, rounded to cents only here.
    total numeric(17, 2) GENERATED ALWAYS AS (CASE WHEN currency IS NOT NULL
        THEN round(coalesce(once, 0) + coalesce(monthly * months, 0), 2) END) STORED,
    expected_close date,
    owner uuid REFERENCES accounts,
    type uuid,
    source uuid,
    paused_until date,
    -- How it ended. The day is empty while the deal is open, and so is everything below it.
    closed date,
    lost_in uuid,
    lost_because uuid,
    lost_note text,
    try_again_on date,
    -- The rate that counted then, to which currency it leads, and of which day it is. Empty for a
    -- deal that closed without one. In the currency of the workspace it is 1, and nobody gave it.
    -- PostgreSQL holds what is no number for larger than infinity, so this refuses both.
    rate numeric CHECK (rate > 0 AND rate < 'Infinity'),
    rate_to text CHECK (rate_to ~ '^[A-Z]{3}$'),
    rate_of date,
    rate_by text CHECK (rate_by IN ('bank', 'person')),
    -- What the fields of the team say, see `record_fields`.
    own jsonb NOT NULL DEFAULT '{}',
    created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- Who added it, and what their agent called itself if it was one.
    added_by uuid NOT NULL REFERENCES accounts,
    added_with text,
    -- When it went to the trash. Empty for one that is not there.
    trashed_at timestamptz,
    -- What a search looks in, as `fold` makes it. It finds a deal by its company and contacts too.
    search text COLLATE "C" NOT NULL,
    PRIMARY KEY (workspace_id, id),
    -- The history has to hear of it, so the save empties this before the company goes.
    FOREIGN KEY (workspace_id, company) REFERENCES companies ON DELETE SET NULL (company),
    CHECK ((currency IS NULL) = (once IS NULL AND monthly IS NULL)),
    CHECK ((monthly IS NULL) = (months IS NULL)),
    CHECK (closed IS NOT NULL
        OR num_nonnulls(lost_in, lost_because, lost_note, try_again_on, rate) = 0),
    CHECK (closed IS NULL OR paused_until IS NULL),
    CHECK (num_nonnulls(rate, rate_to, rate_of) IN (0, 3)),
    CHECK (rate IS NULL OR currency IS NOT NULL),
    CHECK (rate IS NULL OR rate_to <> currency OR rate = 1),
    CHECK ((rate_by IS NULL) = (rate IS NULL OR rate_to = currency))
) WITH (autovacuum_vacuum_scale_factor = 0.02, autovacuum_vacuum_insert_scale_factor = 0.02,
    autovacuum_analyze_scale_factor = 0.02);
CREATE INDEX deals_by_name ON deals (workspace_id, name, id) INCLUDE (stage)
    WHERE trashed_at IS NULL;
-- The columns of the board. Won and Lost show only what closed lately. It has all that orders the
-- cards and says what they are worth, so the board reads no deal beside those that it shows.
CREATE INDEX deals_by_stage ON deals (workspace_id, stage, closed) INCLUDE (id, name, paused_until,
        created_at, expected_close, total, currency, rate, rate_to, lost_because)
    WHERE trashed_at IS NULL;
-- How many each column ever had. The index above has so much of each deal that to count there takes
-- as long as to read the deals.
CREATE INDEX deals_in_stage ON deals (workspace_id, stage) WHERE trashed_at IS NULL;
CREATE INDEX deals_searched ON deals USING gin (search gin_trgm_ops);
CREATE INDEX deals_in_trash ON deals (workspace_id, trashed_at, id) WHERE trashed_at IS NOT NULL;
CREATE INDEX deals_alike ON deals (workspace_id, alike, id);
CREATE INDEX deals_of_company ON deals (workspace_id, company, id);
-- Those that closed when nobody knew a rate, until the first one arrives.
CREATE INDEX deals_without_rate ON deals (workspace_id, id)
    WHERE closed IS NOT NULL AND rate IS NULL AND currency IS NOT NULL;

-- A list in another order than by name goes through every record. It finds here what an order needs
-- of each, and does not read the records themselves.
CREATE INDEX contacts_here ON contacts (workspace_id, id) INCLUDE (main_company, status, owner)
    WHERE trashed_at IS NULL;
CREATE INDEX companies_here ON companies (workspace_id, id) INCLUDE (status, owner)
    WHERE trashed_at IS NULL;

-- Who a deal is about, and what they do in it.
CREATE TABLE deal_contacts (
    workspace_id uuid NOT NULL,
    deal_id uuid NOT NULL,
    contact_id uuid NOT NULL,
    role uuid,
    -- They stay in the order in which they were added.
    place integer NOT NULL,
    PRIMARY KEY (workspace_id, deal_id, contact_id),
    FOREIGN KEY (workspace_id, deal_id) REFERENCES deals ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, contact_id) REFERENCES contacts ON DELETE CASCADE
);
CREATE INDEX deals_of_contact ON deal_contacts (workspace_id, contact_id, deal_id);

-- Each time that a deal enters a stage, also Won and Lost. It leaves where the next one begins that
-- counts, so only the start is here. The last one that counts is the stage that the deal is in.
CREATE TABLE deal_stays (
    workspace_id uuid NOT NULL,
    deal_id uuid NOT NULL,
    number integer NOT NULL CHECK (number > 0),
    stage uuid NOT NULL,
    -- Empty only if an import does not know it.
    entered_at timestamptz,
    -- The change that made it. Empty for one that an import brought from somewhere else.
    revision bigint,
    -- Not while that change is taken back.
    counts boolean NOT NULL DEFAULT true,
    PRIMARY KEY (workspace_id, deal_id, number),
    FOREIGN KEY (workspace_id, deal_id) REFERENCES deals ON DELETE CASCADE,
    -- A change goes only with its whole workspace.
    FOREIGN KEY (workspace_id, revision) REFERENCES record_changes ON DELETE CASCADE,
    CHECK (entered_at IS NOT NULL OR revision IS NULL)
);
CREATE INDEX deal_stays_of_change ON deal_stays (workspace_id, revision, deal_id);

-- How a deal ended before it was opened again, or went from lost to won or back. Its present ending
-- is in `deals`, with the same columns. One that an undo took back, or that only had another currency,
-- is here too and never counts: whoever undoes that finds the rate here that the deal had kept.
CREATE TABLE deal_endings (
    workspace_id uuid NOT NULL,
    deal_id uuid NOT NULL,
    number integer NOT NULL CHECK (number > 0),
    ended text NOT NULL CHECK (ended IN ('won', 'lost')),
    closed date NOT NULL,
    lost_in uuid,
    lost_because uuid,
    lost_note text,
    try_again_on date,
    once numeric(18, 6),
    monthly numeric(18, 6),
    months smallint,
    currency text CHECK (currency ~ '^[A-Z]{3}$'),
    rate numeric CHECK (rate > 0 AND rate < 'Infinity'),
    rate_to text CHECK (rate_to ~ '^[A-Z]{3}$'),
    rate_of date,
    rate_by text CHECK (rate_by IN ('bank', 'person')),
    -- The change after which it was no longer the present one, and whether that still holds. Empty
    -- for one that an import brought from somewhere else.
    revision bigint,
    counts boolean NOT NULL DEFAULT true,
    PRIMARY KEY (workspace_id, deal_id, number),
    FOREIGN KEY (workspace_id, deal_id) REFERENCES deals ON DELETE CASCADE,
    FOREIGN KEY (workspace_id, revision) REFERENCES record_changes ON DELETE CASCADE,
    CHECK (ended = 'lost' OR num_nonnulls(lost_in, lost_because, lost_note, try_again_on) = 0),
    CHECK ((currency IS NULL) = (once IS NULL AND monthly IS NULL)),
    CHECK ((monthly IS NULL) = (months IS NULL)),
    CHECK (num_nonnulls(rate, rate_to, rate_of) IN (0, 3)),
    CHECK (rate IS NULL OR currency IS NOT NULL),
    CHECK (rate IS NULL OR rate_to <> currency OR rate = 1),
    CHECK ((rate_by IS NULL) = (rate IS NULL OR rate_to = currency))
);
CREATE INDEX deal_endings_of_change ON deal_endings (workspace_id, revision, deal_id);
-- Those that wait for the first rate.
CREATE INDEX deal_endings_without_rate ON deal_endings (workspace_id, deal_id)
    WHERE rate IS NULL AND currency IS NOT NULL;

-- The deals of a column that somebody put in order. It is no part of a deal, so nobody meets a new
-- version of one that they did not touch. The ID of a deal that left stays for a while, so that an
-- undo brings it back to where it stood.
CREATE TABLE deal_orders (
    workspace_id uuid NOT NULL,
    stage uuid NOT NULL,
    deals uuid[] NOT NULL,
    PRIMARY KEY (workspace_id, stage),
    FOREIGN KEY (workspace_id, stage) REFERENCES record_options ON DELETE CASCADE
);

-- Whoever offers an undo asks which records were erased, and most of a long history is about others.
CREATE INDEX changed_records_erased ON changed_records (workspace_id, record_id) INCLUDE (revision)
    WHERE what = 'erased';
-- Whoever erases somebody asks in which deals they once were.
CREATE INDEX changed_records_contacts ON changed_records (workspace_id)
    WHERE kind = 'deal' AND fields @> '[{"field": "contacts"}]';

ALTER TABLE record_changes
    -- The records that it put in order on a board: `at`, the place of each in the request, its
    -- `column`, and where it `stood` there before. Only IDs are in it.
    ADD COLUMN arranged jsonb,
    -- Whether it did nothing else. Then it is in no history and in no run, and there is nothing to
    -- undo.
    ADD COLUMN only_arranged boolean NOT NULL DEFAULT false,
    -- The options that it changed, each with its fields before and after. An undo needs both, and
    -- the history names an option by what it was called then.
    ADD COLUMN options jsonb,
    -- The changes of a run of which it took back a part, what they did to one record or to one field
    -- of it. The rest of each stays in force, so to the history it is a change like any other.
    ADD COLUMN part_of bigint[],
    DROP CONSTRAINT record_changes_check1,
    ADD CONSTRAINT record_changes_run_check
        CHECK ((agent IS NULL AND undoes IS NULL OR only_arranged) = (run IS NULL)),
    ADD CONSTRAINT record_changes_only_arranged_check
        CHECK (NOT only_arranged OR arranged IS NOT NULL AND undoes IS NULL AND options IS NULL);
CREATE INDEX record_changes_arranged ON record_changes (workspace_id, revision)
    WHERE arranged IS NOT NULL;
CREATE INDEX record_changes_of_options ON record_changes (workspace_id, revision)
    WHERE options IS NOT NULL;

-- What a change took back, also only a part of it, at depth 1. An undo of an undo puts the first change
-- back in force, and so on, so what is at an even depth holds again.
CREATE FUNCTION undone_by(workspace uuid, change bigint) RETURNS TABLE (revision bigint, depth integer)
LANGUAGE sql STABLE AS $$
    WITH RECURSIVE undone AS (SELECT change AS revision, 0 AS depth UNION ALL
        SELECT o.revision, u.depth + 1 FROM undone u
        JOIN record_changes c ON c.workspace_id = workspace AND c.revision = u.revision
        CROSS JOIN LATERAL unnest(CASE WHEN c.undoes IS NOT NULL THEN ARRAY[c.undoes]
            ELSE c.part_of END) AS o (revision))
    SELECT u.revision, u.depth FROM undone u WHERE u.depth > 0
$$;

-- As in `023_records.sql`, also for the options that a change was about.
CREATE OR REPLACE FUNCTION stayed_of(workspace uuid, wanted bigint) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT CASE WHEN u.options IS NOT NULL OR EXISTS (SELECT FROM changed_records r
            WHERE r.workspace_id = workspace AND r.revision = u.revision) THEN 'some' ELSE 'all' END
    FROM record_changes u
    WHERE u.workspace_id = workspace AND u.undoes = wanted AND in_force(workspace, u.revision)
        AND (EXISTS (SELECT FROM changed_records r JOIN record_undo_kept k
                ON k.workspace_id = workspace AND k.run = u.run AND k.record_id = r.record_id
                    AND wanted = ANY(k.changes)
                WHERE r.workspace_id = workspace AND r.revision = wanted)
            OR EXISTS (SELECT FROM record_undo_kept k WHERE k.workspace_id = workspace
                AND k.run = u.run AND k.kind = 'option' AND wanted = ANY(k.changes)))
$$;

-- As in `023_records.sql`, with the columns of a board that have another order, and whether an
-- option changed.
DROP FUNCTION record_news(uuid, bigint, jsonb, text[]);
CREATE FUNCTION record_news(workspace uuid, since bigint, seen jsonb, kinds text[])
RETURNS TABLE (revision bigint, mark text, known boolean, changed jsonb, many text[],
    arranged text[], options boolean)
LANGUAGE sql STABLE AS $$
    SELECT now.revision, record_mark(workspace, now.revision), past.known,
        CASE WHEN past.known AND told.count <= 200 THEN told.records ELSE '[]' END,
        CASE WHEN past.known AND told.count > 200 THEN ARRAY(
            SELECT kind FROM unnest(kinds) kind WHERE EXISTS (SELECT FROM changed_records c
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
        FROM (SELECT kind, record_id FROM changed_records WHERE workspace_id = workspace
            AND changed_records.revision > since
            ORDER BY changed_records.revision LIMIT 201) c) told
$$;

-- Whether the company of a deal becomes a customer when that is won.
ALTER TABLE crm_settings ADD COLUMN won_makes_customer boolean NOT NULL DEFAULT true;

-- The currencies of a workspace beside its own.
CREATE TABLE workspace_currencies (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    -- What somebody typed, for one of it in the currency of the workspace. Empty for the rate of
    -- the day.
    rate numeric CHECK (rate > 0 AND rate < 'Infinity'),
    PRIMARY KEY (workspace_id, currency)
);
CREATE TRIGGER announce AFTER INSERT OR UPDATE OR DELETE ON workspace_currencies
    FOR EACH ROW EXECUTE FUNCTION announce('workspace_id');
-- What one of each currency that the workspace ever had was worth in the first of them, when it
-- came. So the rates that closed deals kept still lead somewhere, and no deal changes. One in which
-- a deal closed never changes, so going back to it gives the first numbers again.
CREATE TABLE currency_factors (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    factor numeric NOT NULL CHECK (factor > 0 AND factor < 'Infinity'),
    PRIMARY KEY (workspace_id, currency)
);
-- What the bank published: so many of a currency for one euro, and 1 for the euro itself. All of it
-- is kept.
CREATE TABLE bank_rates (
    currency text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
    day date NOT NULL,
    rate numeric NOT NULL CHECK (rate > 0 AND rate < 'Infinity'),
    PRIMARY KEY (currency, day)
);
ALTER TABLE installation
    -- When the server last asked the bank, and when it last got an answer that it could use.
    ADD COLUMN rates_asked_at timestamptz,
    ADD COLUMN rates_answered_at timestamptz;

-- Whether to ask the bank. It publishes at about 16:00 in Frankfurt on each working day.
CREATE FUNCTION rates_are_due(at timestamptz, asked timestamptz, answered timestamptz, newest date)
RETURNS boolean LANGUAGE sql STABLE AS $$
    SELECT asked IS NULL OR asked < at - interval '1 hour' AND (answered IS NULL
        OR answered < (last.day + time '16:15') AT TIME ZONE 'Europe/Berlin'
        -- It is late today, or has a holiday.
        OR newest < last.day AND last.day = here.now::date)
    FROM (SELECT at AT TIME ZONE 'Europe/Berlin') here (now)
    CROSS JOIN LATERAL (SELECT (here.now - interval '16 hours 15 minutes')::date) past (day)
    -- On Saturday and Sunday that is Friday.
    CROSS JOIN LATERAL (SELECT past.day - greatest(extract(isodow FROM past.day)::integer - 5, 0))
        last (day)
$$;

-- The workspaces where something is worth another amount with another rate: those that have a second
-- currency, or removed one that deals are still in.
CREATE FUNCTION workspaces_with_rates() RETURNS SETOF uuid LANGUAGE sql STABLE AS $$
    SELECT c.workspace_id FROM workspace_currencies c
    UNION SELECT d.workspace_id FROM deals d JOIN workspaces w ON w.id = d.workspace_id
        WHERE d.rate IS NULL AND d.currency <> w.currency
$$;
CREATE FUNCTION announce_rates() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('snowblocks', w::text) FROM workspaces_with_rates() w;
    RETURN NULL;
END
$$;
CREATE TRIGGER announce AFTER INSERT ON bank_rates
    FOR EACH STATEMENT EXECUTE FUNCTION announce_rates();

-- What one of a currency is worth in another by the newest day on which the bank had both. Without
-- such a day it has no row.
CREATE FUNCTION bank_rate(one text, into_currency text) RETURNS TABLE (rate numeric, day date)
LANGUAGE sql STABLE AS $$
    SELECT round(round(b.rate, 40) / a.rate, 20), a.day
    FROM bank_rates a JOIN bank_rates b ON b.day = a.day AND b.currency = into_currency
    WHERE a.currency = one ORDER BY a.day DESC LIMIT 1
$$;

-- What one of each currency is worth in that of the workspace now, and who says so: the bank, with
-- its day, or a person. Its own is 1, and nobody says it. A currency without a rate has no row.
-- An open deal follows it, and a deal that closes keeps its row.
CREATE FUNCTION rates_of(workspace uuid)
RETURNS TABLE (currency text, rate numeric, day date, given_by text) LANGUAGE sql STABLE AS $$
    WITH RECURSIVE own AS (SELECT w.currency FROM workspaces w WHERE w.id = workspace),
        typed AS (SELECT c.currency, c.rate FROM workspace_currencies c
            WHERE c.workspace_id = workspace AND c.rate IS NOT NULL),
        -- One step for each currency, however many days the bank has.
        listed (currency) AS ((SELECT min(b.currency) FROM bank_rates b)
            UNION ALL SELECT (SELECT min(b.currency) FROM bank_rates b
                WHERE b.currency > l.currency) FROM listed l WHERE l.currency IS NOT NULL)
    SELECT own.currency, 1::numeric, NULL::date, NULL::text FROM own
    UNION ALL SELECT t.currency, t.rate, NULL, 'person' FROM typed t
    UNION ALL SELECT l.currency, b.rate, b.day, 'bank'
        FROM own JOIN listed l ON l.currency <> own.currency
        CROSS JOIN LATERAL bank_rate(l.currency, own.currency) b
        WHERE l.currency NOT IN (SELECT t.currency FROM typed t)
            AND own.currency IN (SELECT known.currency FROM listed known
                WHERE known.currency IS NOT NULL)
$$;

-- What one of each currency that a kept rate leads to is worth in that of the workspace.
CREATE FUNCTION factors_of(workspace uuid) RETURNS TABLE (currency text, factor numeric)
LANGUAGE sql STABLE AS $$
    SELECT w.currency, 1::numeric FROM workspaces w WHERE w.id = workspace
    UNION ALL SELECT f.currency, round(f.factor, 60) / own.factor
        FROM workspaces w
        JOIN currency_factors own ON own.workspace_id = w.id AND own.currency = w.currency
        JOIN currency_factors f ON f.workspace_id = w.id AND f.currency <> w.currency
        WHERE w.id = workspace
$$;

-- The same as one object, and the chances of the stages, for a sum over many deals. A function that
-- gives one value is planned once for a connection, and its query need not know what is in it.
CREATE FUNCTION all_rates(workspace uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_object_agg(r.currency, r.rate) FROM rates_of(workspace) r
$$;
CREATE FUNCTION all_factors(workspace uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_object_agg(f.currency, f.factor) FROM factors_of(workspace) f
$$;
CREATE FUNCTION all_chances(workspace uuid) RETURNS jsonb LANGUAGE sql STABLE AS $$
    SELECT jsonb_object_agg(o.id, o.chance) FROM record_options o
    WHERE o.workspace_id = workspace AND o.list = 'stage'
$$;

-- What the open pages of a member follow, as in `023_records.sql`, with the settings above.
CREATE OR REPLACE FUNCTION people_mark(workspace uuid, reader uuid, reader_role text) RETURNS text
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
        coalesce((SELECT concat(s.creates_companies, s.won_makes_customer) FROM crm_settings s
            WHERE s.workspace_id = workspace), concat(true, true)),
        -- The other currencies, and the last day of which the bank gave rates.
        (SELECT string_agg(concat(c.currency, c.rate), ',' ORDER BY c.currency)
         FROM workspace_currencies c WHERE c.workspace_id = workspace),
        (SELECT max(b.day) FROM bank_rates b WHERE b.currency = 'EUR'),
        -- One of them that gets a rate changes what is worth how much, and is no change of the deal.
        (SELECT count(*) FROM deals d WHERE d.workspace_id = workspace
            AND d.closed IS NOT NULL AND d.rate IS NULL AND d.currency IS NOT NULL),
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

-- The run of an agent that each person has the lines about, over the pages and on the records. It is
-- the one that began last, so an older one never comes back, also when this one was taken back.
CREATE TABLE newest_runs (
    workspace_id uuid NOT NULL REFERENCES workspaces ON DELETE CASCADE,
    account_id uuid NOT NULL REFERENCES accounts,
    run uuid NOT NULL,
    -- Its first revision.
    began bigint NOT NULL,
    -- Whether its person kept what changed. Then no line says it any more, on any device.
    kept boolean NOT NULL DEFAULT false,
    PRIMARY KEY (workspace_id, account_id)
);
-- Keeping a run is no change of a record, and open pages still have to hear of it.
CREATE TRIGGER announce AFTER UPDATE ON newest_runs
    FOR EACH ROW WHEN (NEW.kept AND NOT OLD.kept) EXECUTE FUNCTION announce_records();

-- The runs that a line can still be about. The one over the pages stays until its person is done
-- with it, and those on the records only while the run is `recent`.
CREATE FUNCTION live_runs(workspace uuid) RETURNS TABLE (run uuid, account_id uuid, began bigint,
    agent text, at timestamptz, recent boolean) LANGUAGE sql STABLE AS $$
    SELECT n.run, n.account_id, n.began, last.agent, last.at,
        last.at > statement_timestamp() - interval '7 days'
    FROM newest_runs n CROSS JOIN LATERAL (SELECT c.agent, c.at FROM record_changes c
        WHERE c.workspace_id = workspace AND c.run = n.run ORDER BY c.revision DESC LIMIT 1) last
    WHERE n.workspace_id = workspace AND NOT n.kept
$$;

-- What finds a value among several of one field: the record that it links to, or its text.
CREATE FUNCTION value_key(entry jsonb) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
    RETURN lower(coalesce(entry->'after'->>'id', entry->'before'->>'id',
        entry->>'after', entry->>'before'));

-- What these runs did that somebody can still see: each field that they changed, with what was there
-- before the run and after it, and each record that they added, moved to the trash or brought back.
-- What says again what it said before the run is not in it, whoever saw to that. Neither is a field of
-- a record that somebody else moved to the trash since. `stands` is whether it still says what the run
-- made of it, and nobody said anything there since, also not the same.
--
-- `these` names the records, or is empty for all of them, and then `since` is ignored. No run in it
-- began before `since`. `rules` has the fields that are not alone, as `Rule` in `src/records/runs.rs`
-- says. `hidden` is a field that only came along with another one. `came` sorts by what the run did first:
-- the revision, the place in it and the one of the field.
CREATE FUNCTION run_values(workspace uuid, runs uuid[], these uuid[], since bigint, rules jsonb)
RETURNS TABLE (run uuid, kind text, record_id uuid, what text, field text, parts jsonb,
    came bigint[], at timestamptz, stands boolean, hidden boolean) LANGUAGE sql STABLE AS $$
    WITH rule AS MATERIALIZED (SELECT * FROM jsonb_to_recordset(rules)
            AS r (kind text, field text, many boolean, beside text, always boolean)),
        touched AS MATERIALIZED (
            SELECT c.run, c.revision, c.at, r.place, r.kind, r.record_id, r.what, r.fields
            FROM record_changes c JOIN changed_records r
                ON r.workspace_id = workspace AND r.revision = c.revision
            WHERE these IS NULL AND c.workspace_id = workspace AND c.run = ANY(runs)
                AND c.undoes IS NULL AND (NOT EXISTS (SELECT FROM record_changes u
                    WHERE u.workspace_id = workspace AND u.undoes = c.revision)
                    OR in_force(workspace, c.revision))
            UNION ALL
            SELECT c.run, c.revision, c.at, r.place, r.kind, r.record_id, r.what, r.fields
            FROM unnest(these) AS o (id) JOIN changed_records r
                ON r.workspace_id = workspace AND r.record_id = o.id AND r.revision >= since
            JOIN record_changes c ON c.workspace_id = workspace AND c.revision = r.revision
            WHERE c.run = ANY(runs) AND c.undoes IS NULL AND in_force(workspace, c.revision)),
        said AS (SELECT t.run, t.kind, t.record_id, e.entry->>'field' AS field,
                CASE WHEN r.many THEN value_key(e.entry) ELSE '' END AS key,
                (array_agg(nullif(e.entry->'before', 'null') ORDER BY t.revision))[1] AS before,
                (array_agg(nullif(e.entry->'after', 'null') ORDER BY t.revision DESC))[1] AS after,
                max(t.revision) AS revision, max(t.at) AS at,
                min(ARRAY[t.revision, t.place, e.place]) AS came
            FROM touched t CROSS JOIN LATERAL jsonb_array_elements(t.fields)
                WITH ORDINALITY AS e (entry, place)
            LEFT JOIN rule r ON r.kind = t.kind AND r.field = e.entry->>'field'
            WHERE t.what = 'edited' GROUP BY 1, 2, 3, 4, 5),
        -- Only what the moves of a run come to. One that it added and moved to the trash is nothing.
        moved AS (SELECT m.run, m.kind, m.record_id, m.revision, m.came, m.at, m.fields,
                CASE WHEN m.first = 'added' THEN 'added' WHEN m.last = 'deleted' THEN 'deleted'
                    ELSE 'restored' END AS what
            FROM (SELECT t.run, t.kind, t.record_id, max(t.revision) AS revision, max(t.at) AS at,
                    min(ARRAY[t.revision, t.place, 0]) AS came,
                    (array_agg(t.what ORDER BY t.revision))[1] AS first,
                    (array_agg(t.what ORDER BY t.revision DESC))[1] AS last,
                    (array_agg(t.fields ORDER BY t.revision DESC))[1] AS fields
                FROM touched t WHERE t.what <> 'edited' GROUP BY 1, 2, 3) m
            WHERE (m.first = 'deleted') = (m.last = 'deleted')),
        -- Everything about these records since, read once for each of them.
        later AS MATERIALIZED (SELECT r.record_id, r.kind, r.revision, r.what, r.fields,
                c.undoes IS NULL AND c.part_of IS NULL AND (NOT EXISTS (SELECT FROM record_changes u
                    WHERE u.workspace_id = workspace AND u.undoes = c.revision)
                    OR in_force(workspace, c.revision)) AS says
            FROM (SELECT t.record_id, min(t.revision) AS revision FROM touched t
                GROUP BY t.record_id) first
            JOIN changed_records r ON r.workspace_id = workspace AND r.record_id = first.record_id
                AND r.revision > first.revision
            JOIN record_changes c ON c.workspace_id = workspace AND c.revision = r.revision),
        -- Where each record went last, if anybody moved it since.
        went AS (SELECT DISTINCT ON (l.record_id) l.record_id, l.revision, l.what FROM later l
            WHERE l.what <> 'edited' ORDER BY l.record_id, l.revision DESC),
        newer AS (SELECT l.record_id, l.revision, l.says, e.entry->>'field' AS field,
                CASE WHEN r.many THEN value_key(e.entry) ELSE '' END AS key,
                nullif(e.entry->'after', 'null') AS after
            FROM later l CROSS JOIN LATERAL jsonb_array_elements(l.fields) AS e (entry)
            LEFT JOIN rule r ON r.kind = l.kind AND r.field = e.entry->>'field'),
        compared AS (SELECT DISTINCT ON (s.run, s.record_id, s.field, s.key) s.*,
                n.revision IS NULL OR n.after IS NOT DISTINCT FROM s.after
                    AND NOT bool_or(n.says) OVER (PARTITION BY s.run, s.record_id, s.field, s.key)
                    AS stands,
                CASE WHEN n.revision IS NULL THEN s.after ELSE n.after END AS now
            FROM said s LEFT JOIN newer n ON n.record_id = s.record_id AND n.field = s.field
                AND n.key = s.key AND n.revision > s.revision
            ORDER BY s.run, s.record_id, s.field, s.key, n.revision DESC),
        fields AS (SELECT c.run, c.kind, c.record_id, c.field, jsonb_agg(jsonb_build_object(
                    'field', c.field, 'before', c.before, 'after', c.after)
                    ORDER BY c.before IS NULL, c.key) AS parts,
                min(c.came) AS came, max(c.at) AS at, bool_or(c.stands) AS stands,
                bool_and(c.after IS NULL) AS emptied
            FROM compared c WHERE c.now IS DISTINCT FROM c.before
                AND c.after IS DISTINCT FROM c.before
                AND NOT EXISTS (SELECT FROM went w WHERE w.record_id = c.record_id
                    AND w.what = 'deleted' AND NOT EXISTS (SELECT FROM touched t
                        WHERE t.run = c.run AND t.record_id = c.record_id AND t.revision = w.revision))
            GROUP BY c.run, c.kind, c.record_id, c.field)
    SELECT f.run, f.kind, f.record_id, 'edited', f.field, f.parts, f.came, f.at, f.stands,
        EXISTS (SELECT FROM rule r JOIN fields o ON o.run = f.run AND o.record_id = f.record_id
            AND o.field = r.beside
            WHERE r.kind = f.kind AND r.field = f.field AND (r.always OR f.emptied))
    FROM fields f
    UNION ALL SELECT m.run, m.kind, m.record_id, m.what, NULL,
        -- What it came back without. Whoever takes that back finds it again.
        CASE WHEN m.what = 'restored' THEN m.fields END, m.came, m.at, true, false
    -- An undo that was undone leaves it where the run put it.
    FROM moved m WHERE NOT EXISTS (SELECT FROM went w WHERE w.record_id = m.record_id
            AND w.revision > m.revision AND (w.what = 'deleted') <> (m.what = 'deleted'))
        AND NOT EXISTS (SELECT FROM later l WHERE l.record_id = m.record_id
            AND l.revision > m.revision AND l.what <> 'edited' AND l.says)
$$;

-- For how many milliseconds an agent did nothing. Two servers can have different clocks.
CREATE FUNCTION quiet_for(at timestamptz) RETURNS bigint LANGUAGE sql STABLE
    RETURN greatest(0, extract(epoch FROM statement_timestamp() - at) * 1000)::bigint;

-- What is left of a run, record by record, in the order in which it changed them, up to `most` of them
-- after the one that `came` there. Each row has the same `did`: how much is left for each kind of
-- record, or nothing if none of it is. All of the run is worked out only once for both.
CREATE FUNCTION run_page(workspace uuid, wanted uuid, rules jsonb, after bigint[], most int)
RETURNS TABLE (did jsonb, kind text, record_id uuid, what text, said jsonb, came bigint[])
LANGUAGE sql STABLE AS $$
    WITH v AS MATERIALIZED (SELECT * FROM run_values(workspace, ARRAY[wanted], NULL, 0, rules) v
            WHERE NOT v.hidden),
        kinds AS (SELECT v.kind, count(*) FILTER (WHERE v.what = 'edited') AS said,
                count(DISTINCT v.record_id) FILTER (WHERE v.what = 'edited') AS records,
                count(*) FILTER (WHERE v.what = 'added') AS added,
                count(*) FILTER (WHERE v.what = 'deleted') AS deleted,
                count(*) FILTER (WHERE v.what = 'restored') AS restored
            FROM v GROUP BY v.kind),
        page AS (SELECT v.kind, v.record_id, min(v.came) AS came FROM v WHERE most > 0
            GROUP BY v.kind, v.record_id HAVING min(v.came) > after ORDER BY 3 LIMIT most)
    SELECT (SELECT jsonb_agg(jsonb_build_object('kind', k.kind, 'values', k.said,
            'records', k.records, 'added', k.added, 'deleted', k.deleted, 'restored', k.restored)
            ORDER BY k.kind) FROM kinds k),
        p.kind, p.record_id, one.what, one.said, p.came
    FROM (SELECT) always LEFT JOIN page p ON true
    LEFT JOIN LATERAL (SELECT max(v.what) FILTER (WHERE v.field IS NULL) AS what,
            coalesce(jsonb_agg(jsonb_build_object('field', v.field, 'at', moment(v.at),
                    'stands', v.stands, 'parts', v.parts) ORDER BY v.came)
                FILTER (WHERE v.field IS NOT NULL), '[]') AS said
        FROM v WHERE v.kind = p.kind AND v.record_id = p.record_id) one ON true
    ORDER BY p.came
$$;

-- What a page hears about runs beside the records that changed: which of them a line on a record can
-- be about, and what the newest one of the reader did, for the line over their pages. `known` is the
-- mark that the page has, and `since` the revision, or nothing if it has to read everything again.
--
-- Nothing if all is as the page knows it. To count a large run takes long, and colleagues change
-- something all the time. So `did` is missing if nothing since was about the run.
CREATE FUNCTION run_news(workspace uuid, reader uuid, known text, since bigint, rules jsonb)
RETURNS jsonb LANGUAGE plpgsql STABLE AS $$
DECLARE
    now text;
    own record;
    all_of_it jsonb;
    is_new boolean;
    is_touched boolean;
BEGIN
    SELECT coalesce(md5(string_agg(concat(l.run, l.recent), ',' ORDER BY l.run)), '') INTO now
    FROM live_runs(workspace) l WHERE l.recent OR l.account_id = reader;
    is_new := since IS NULL OR now IS DISTINCT FROM known;
    SELECT * INTO own FROM live_runs(workspace) l WHERE l.account_id = reader;
    -- An undo can also be one of an undo, and what was erased has no history that names the run.
    is_touched := own.run IS NOT NULL AND (is_new
        OR EXISTS (SELECT FROM record_changes c WHERE c.workspace_id = workspace
            AND c.revision > since AND (c.undoes IS NOT NULL OR c.run = own.run))
        OR EXISTS (SELECT FROM changed_records r WHERE r.workspace_id = workspace
            AND r.revision > since AND (r.what = 'erased' OR EXISTS (SELECT FROM changed_records o
                JOIN record_changes c ON c.workspace_id = workspace AND c.revision = o.revision
                WHERE o.workspace_id = workspace AND o.record_id = r.record_id
                    AND o.revision BETWEEN own.began AND r.revision AND c.run = own.run))));
    IF NOT is_new AND NOT is_touched AND NOT EXISTS (SELECT FROM record_changes c
            JOIN live_runs(workspace) l ON l.run = c.run
            WHERE c.workspace_id = workspace AND c.revision > since) THEN
        RETURN NULL;
    END IF;
    IF is_touched THEN
        SELECT p.did INTO all_of_it FROM run_page(workspace, own.run, rules, '{}', 0) p;
    END IF;
    RETURN jsonb_build_object('mark', now,
        'live', (SELECT coalesce(jsonb_agg(jsonb_build_object('run', l.run,
                'quiet', quiet_for(l.at))), '[]') FROM live_runs(workspace) l WHERE l.recent),
        'own', CASE WHEN own.run IS NOT NULL AND (all_of_it IS NOT NULL OR NOT is_touched)
            THEN jsonb_build_object('run', own.run, 'agent', own.agent, 'at', moment(own.at),
                'quiet', quiet_for(own.at), 'did', all_of_it) END);
END
$$;

-- A day as a field has it.
CREATE FUNCTION day(date) RETURNS text LANGUAGE sql STABLE PARALLEL SAFE
    RETURN to_char($1::timestamp, 'YYYY-MM-DD');

-- An amount as an exact text: without decimals, with two or with six. Three could mean thousands.
CREATE FUNCTION amount(numeric) RETURNS text LANGUAGE sql IMMUTABLE PARALLEL SAFE
    RETURN (CASE WHEN $1 = trunc($1) THEN trunc($1) WHEN $1 = trunc($1, 2) THEN trunc($1, 2)
        ELSE round($1, 6) END)::text;

-- The day on which a deal with an amount for each month ends, if it is won.
CREATE FUNCTION runs_until(closed date, monthly numeric, months smallint) RETURNS date
    LANGUAGE sql IMMUTABLE PARALLEL SAFE
    RETURN CASE WHEN monthly > 0 THEN (closed + make_interval(months => months))::date END;

-- For how many days something is so by now, as a calendar counts them.
CREATE FUNCTION days_since(since timestamptz, zone text) RETURNS integer LANGUAGE sql STABLE PARALLEL SAFE
    RETURN (statement_timestamp() AT TIME ZONE zone)::date - (since AT TIME ZONE zone)::date;

-- For how many days a deal was in each stage before this stay, by the stage. One that it was in more
-- often has them added up, and one where nobody knows a part of them is not there.
CREATE FUNCTION days_before(now deal_stays, zone text) RETURNS SETOF json
LANGUAGE sql STABLE ROWS 1 AS $$
    SELECT json_object_agg(b.stage, b.days) FROM (
        SELECT t.stage, sum(t.days) AS days FROM (
            SELECT s.number, s.stage,
                (lead(s.entered_at) OVER (ORDER BY s.number) AT TIME ZONE zone)::date
                    - (s.entered_at AT TIME ZONE zone)::date AS days
            FROM deal_stays s
            WHERE s.workspace_id = now.workspace_id AND s.deal_id = now.deal_id AND s.counts
                AND s.number <= now.number) t
        WHERE t.number < now.number GROUP BY t.stage HAVING count(*) = count(t.days)) b
$$;

-- What makes the row of a record gives a set, and stands behind FROM, so that PostgreSQL plans it as a
-- part of the query. A function that gives one value is started anew for each row, which took longer
-- than all it does. `Row` in `src/records/kind.rs` reads it and leaves out what is empty.
DROP FUNCTION contact_row;
DROP FUNCTION company_row;
DROP FUNCTION identities_row;
DROP FUNCTION phones_row;
DROP FUNCTION own_row;

CREATE FUNCTION phones_row(workspace uuid, record uuid) RETURNS SETOF json
LANGUAGE sql STABLE ROWS 1 AS $$
    SELECT json_agg(json_build_array(p.key, p.written)) FROM phones p
    WHERE p.workspace_id = workspace AND p.record_id = record
$$;

CREATE FUNCTION contact_row(c contacts) RETURNS SETOF json LANGUAGE sql STABLE ROWS 1 AS $$
    SELECT json_build_object('id', c.id, 'version', c.version,
        'trashed_at', moment(c.trashed_at), 'own', c.own, 'fields', json_build_object(
            'first_name', nullif(c.first_name, ''), 'last_name', nullif(c.last_name, ''),
            'emails', (SELECT json_agg(json_build_array(i.key, i.written)) FROM identities i
                WHERE i.workspace_id = c.workspace_id AND i.contact_id = c.id AND i.type = 'email'),
            'main_email', c.main_email,
            'phones', (SELECT * FROM phones_row(c.workspace_id, c.id)), 'main_phone', c.main_phone,
            'linkedin', c.linkedin, 'status', c.status, 'source', c.source, 'owner', c.owner,
            'location', c.location, 'created_at', moment(c.created_at), 'added_by', c.added_by,
            'added_with', c.added_with,
            'companies', (SELECT json_agg(json_build_array(l.company_id,
                    json_build_object('id', l.company_id, 'job_title', l.job_title)))
                FROM contact_companies l
                WHERE l.workspace_id = c.workspace_id AND l.contact_id = c.id),
            'main_company', c.main_company))
$$;

CREATE FUNCTION company_row(c companies) RETURNS SETOF json LANGUAGE sql STABLE ROWS 1 AS $$
    SELECT json_build_object('id', c.id, 'version', c.version,
        'trashed_at', moment(c.trashed_at), 'own', c.own, 'fields', json_build_object(
            'name', c.name, 'website', c.website,
            'domains', known.domains, 'emails', known.emails,
            'phones', (SELECT * FROM phones_row(c.workspace_id, c.id)), 'linkedin', c.linkedin,
            'status', c.status, 'industry', c.industry, 'source', c.source, 'owner', c.owner,
            'description', c.description, 'location', c.location, 'employees', c.employees,
            'created_at', moment(c.created_at), 'added_by', c.added_by, 'added_with', c.added_with))
    FROM (SELECT
            json_agg(json_build_array(i.key, i.written)) FILTER (WHERE i.type = 'domain') AS domains,
            json_agg(json_build_array(i.key, i.written)) FILTER (WHERE i.type = 'email') AS emails
        FROM identities i WHERE i.workspace_id = c.workspace_id AND i.company_id = c.id) known
$$;

CREATE FUNCTION deal_row(d deals) RETURNS SETOF json LANGUAGE sql STABLE ROWS 1 AS $$
    SELECT json_build_object('id', d.id, 'version', d.version,
        'trashed_at', moment(d.trashed_at), 'own', d.own, 'fields', json_build_object(
            'name', d.name,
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
