-- A page that lists someone's agents looks again as soon as one is connected or gone. That it was
-- used says nothing, because it would do so every minute.
CREATE TRIGGER announce AFTER INSERT OR DELETE ON agents
    FOR EACH ROW EXECUTE FUNCTION announce('account_id');

-- The mark from before stays as it is, and this adds the reader's own agents to it. Nobody else is
-- told that they have one.
ALTER FUNCTION people_mark(uuid, uuid, text) RENAME TO people_mark_without_agents;
CREATE FUNCTION people_mark(workspace uuid, reader uuid, reader_role text) RETURNS text
LANGUAGE sql STABLE AS $$
    SELECT md5(concat_ws('/', people_mark_without_agents(workspace, reader, reader_role),
        (SELECT string_agg(g.id::text, ',' ORDER BY g.id) FROM agents g
         WHERE g.account_id = (SELECT r.account_id FROM memberships r WHERE r.id = reader))))
$$;
