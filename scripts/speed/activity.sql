-- Add a long timeline to the large workspace. One company gathers 500 people and 100 deals.
-- There are other entries throughout the workspace, including 100,000 open tasks.
SET statement_timeout = 0;
CREATE TEMP TABLE subjects AS
    SELECT row_number() OVER (ORDER BY kind,id) AS n, id, kind FROM (
        (SELECT id, 'contact' AS kind FROM contacts WHERE workspace_id = :'workspace'
            AND trashed_at IS NULL ORDER BY id LIMIT 500)
        -- A reopened deal may already have a finished task. Only the entries
        -- below should count towards this company's 12,000.
        UNION ALL (SELECT id, 'deal' FROM deals d WHERE workspace_id = :'workspace'
            AND trashed_at IS NULL AND NOT EXISTS (SELECT FROM timeline t
                WHERE t.workspace_id = d.workspace_id AND t.deal_id = d.id)
            ORDER BY id LIMIT 100)
    ) s;
INSERT INTO contact_companies (workspace_id, contact_id, company_id)
    SELECT :'workspace', id, :'company' FROM subjects WHERE kind = 'contact';
-- A first company is also the main one. Otherwise the next edit of a
-- location changes two fields, which the history of the agent would show.
UPDATE contacts SET main_company = :'company' WHERE workspace_id = :'workspace'
    AND main_company IS NULL AND id IN (SELECT id FROM subjects WHERE kind = 'contact');
UPDATE deals SET company = :'company' WHERE workspace_id = :'workspace'
    AND id IN (SELECT id FROM subjects WHERE kind = 'deal');
SELECT 35000 - count(*) AS edits FROM changed_records WHERE workspace_id = :'workspace'
    AND (record_id IN (SELECT id FROM subjects) OR record_id = :'company') \gset

-- The first 12,000 point into this company. A third of them reach it twice.
SELECT now() AS origin \gset
-- A deal can already have made a reminder. Count those towards the two totals.
SELECT 300000 - count(*) FILTER (WHERE finished_at IS NOT NULL OR trashed_at IS NOT NULL)
        AS finished, 100000 - count(*) FILTER (WHERE finished_at IS NULL AND trashed_at IS NULL)
        AS todo FROM tasks WHERE workspace_id = :'workspace' \gset
SELECT :finished + :todo + 70000 AS size \gset
CREATE TEMP TABLE entries AS
    SELECT n, gen_random_uuid() AS id, CASE
        WHEN n <= 12000 THEN (ARRAY['task','note','file'])[1+n%3]
        WHEN n <= :size-62000 THEN 'task' WHEN n <= :size-16000 THEN 'note' ELSE 'file' END AS kind,
        :'origin'::timestamptz - CASE WHEN n <= 12000 THEN n * interval '3 seconds'
            ELSE (n::bigint*7919 % 63072000) * interval '1 second' END AS at,
        n > :finished+8000 AND n <= :size-62000 AS open,
        CASE WHEN n%17 <> 0 THEN current_date + (n*37%120-40) END AS due,
        (SELECT array_agg(account_id ORDER BY account_id) FROM memberships WHERE workspace_id=:'workspace')[1+n%10] AS owner
    FROM generate_series(1,:size) n;
INSERT INTO tasks (workspace_id,id,version,title,added_by,created_at,finished_at,finished_by,search,due,owner)
    SELECT :'workspace',id,1,title,coalesce(owner,:'person'),at - interval '1 day',
        CASE WHEN NOT open THEN at END,CASE WHEN NOT open THEN coalesce(owner,:'person') END,
        lower(title),CASE WHEN open THEN due ELSE at::date END,owner
    FROM entries, LATERAL (SELECT (ARRAY['Send the proposal','Call about dates','Check the contract',
        'Ask for feedback','Confirm the visit'])[1+n%5] || ' ' || n AS title) t WHERE kind = 'task';
INSERT INTO notes (workspace_id,id,version,title,added_by,created_at,text,excerpt,search)
    SELECT :'workspace',id,1,'Visit ' || n,coalesce(owner,:'person'),at,body,
        jsonb_build_array(left(body,160)),lower('Visit ' || n || ' ' || body)
    FROM entries, LATERAL (SELECT rtrim(repeat(
        (ARRAY['The team will review the contract. ','We agreed on the next steps. ',
            'Send a quote before the meeting. ','Call back next month. '])[1+n%4],
        CASE WHEN n%101=0 THEN 500 WHEN n%11=0 THEN 40 ELSE 1+n%10 END)) AS body) b
    WHERE kind = 'note';
INSERT INTO file_contents (workspace_id,id,size,media_type,sha256,sent_by,membership_id,used_at)
    SELECT :'workspace',id,0,'text/plain',sha256(''::bytea),:'person',gen_random_uuid(),at FROM entries WHERE kind = 'file';
INSERT INTO files (workspace_id,id,version,name,content_id,added_by,created_at,search)
    SELECT :'workspace',id,1,'Visit.txt',id,:'person',at,'visit.txt' FROM entries WHERE kind = 'file';
INSERT INTO record_counts (workspace_id,kind,count)
    SELECT :'workspace',kind,count(*) FROM entries GROUP BY kind
    ON CONFLICT (workspace_id,kind) DO UPDATE SET count = record_counts.count + excluded.count;

CREATE TEMP TABLE others AS
    SELECT row_number() OVER (ORDER BY id) AS n, id FROM contacts WHERE workspace_id = :'workspace'
        AND trashed_at IS NULL AND id NOT IN (SELECT id FROM subjects);
SELECT count(*) AS others FROM others \gset
CREATE TEMP TABLE pipeline AS
    SELECT row_number() OVER (ORDER BY id) AS n, id FROM deals
    WHERE workspace_id = :'workspace' AND closed IS NULL AND trashed_at IS NULL
    ORDER BY id LIMIT 4000;
CREATE TEMP TABLE links AS
    SELECT e.*, CASE WHEN s.kind = 'contact' THEN s.id END AS contact,
        CASE WHEN s.kind = 'deal' THEN s.id END AS deal, NULL::uuid AS company
        FROM entries e JOIN subjects s ON s.n = 1 + e.n%600 WHERE e.n <= 12000
    UNION ALL SELECT e.*,s.id,NULL,NULL FROM entries e JOIN subjects s ON s.n = 1 + (e.n+1)%500 WHERE e.n <= 4000
    UNION ALL SELECT e.*,o.id,NULL,NULL FROM entries e JOIN others o ON o.n = 1 + e.n%:others WHERE e.n > 12000
    -- Some tasks concern three people. Keep over half a million timeline pointers.
    UNION ALL SELECT e.*,o.id,NULL,NULL FROM entries e CROSS JOIN generate_series(1,2) i
        JOIN others o ON true WHERE e.n > 12000 AND e.n <= 85000 AND o.n = 1 + (e.n+i)%:others
    UNION ALL SELECT e.*,NULL,d.id,NULL FROM entries e JOIN pipeline d ON d.n=1+e.n%4000
        WHERE open AND e.n%7<>0
    UNION ALL SELECT e.*,NULL,NULL,:'busy' FROM entries e WHERE open
        AND e.n <= :finished+8000+12000;
INSERT INTO entry_about (workspace_id,task_id,note_id,file_id,contact_id,deal_id,company_id,place,due,open,task_created_at)
    SELECT :'workspace',CASE WHEN kind='task' THEN id END,CASE WHEN kind='note' THEN id END,
        CASE WHEN kind='file' THEN id END,contact,deal,company,
        row_number() OVER (PARTITION BY id ORDER BY contact,deal)-1,
        CASE WHEN kind='task' THEN CASE WHEN open THEN due ELSE at::date END END,
        CASE WHEN kind='task' THEN open END,CASE WHEN kind='task' THEN at - interval '1 day' END
    FROM links;
INSERT INTO timeline (workspace_id,kind,entry_id,contact_id,deal_id,about,mentioned,happened_at)
    SELECT :'workspace',kind,id,contact,deal,true,false,at FROM links WHERE NOT open;

-- Interleave edits of this company with changes elsewhere. The counts include its original changes.
SELECT revision AS base FROM record_revisions WHERE workspace_id = :'workspace' \gset
CREATE TEMP TABLE edits AS
    SELECT row_number() OVER (ORDER BY slot) AS n, id, kind FROM (
        SELECT i::float/:edits AS slot, s.id, s.kind FROM generate_series(1,:edits) g(i)
            JOIN subjects s ON s.n = 1+i%600
        UNION ALL SELECT (i-0.5)/510000, o.id,'contact' FROM generate_series(1,510000) g(i)
            JOIN others o ON o.n = 1+i%:others
    ) e;
INSERT INTO record_changes (workspace_id,revision,operation_id,request,account_id,source,at)
    SELECT :'workspace',:base+n,'speed-'||n,'',:'person','browser',:'origin'::timestamptz-(:size+:edits+510000-n)*interval '0.1 seconds'
    FROM generate_series(1,:size+:edits+510000) n;
INSERT INTO changed_records (workspace_id,revision,place,kind,record_id,version,what)
    SELECT :'workspace',:base+n,0,kind,id,1,'added' FROM entries;
INSERT INTO changed_records (workspace_id,revision,place,kind,record_id,version,what,fields)
    SELECT :'workspace',:base+:size+n,0,kind,id,1+row_number() OVER (PARTITION BY id ORDER BY n),
        'edited','[{"field":"location","before":"Bridge","after":"Hill"}]'::jsonb FROM edits;
UPDATE record_revisions SET revision = :base+:size+:edits+510000 WHERE workspace_id = :'workspace';
