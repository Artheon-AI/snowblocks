-- Tell the server when a waiting reader has something to look at. PostgreSQL
-- delivers the notice when the transaction commits and drops it when it does
-- not, whoever made the change and whether or not they stayed for the answer.
--
-- A notice names a workspace or an account and says nothing else. It is only a
-- hint: every reader checks its session and membership again and reads what is
-- committed. A new kind of change that readers follow needs a trigger like these.
CREATE FUNCTION announce() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('snowblocks',
        CASE TG_OP WHEN 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END->>TG_ARGV[0]);
    RETURN NULL;
END
$$;

CREATE TRIGGER announce AFTER INSERT ON changes
    FOR EACH ROW EXECUTE FUNCTION announce('workspace_id');
-- Access that ended. A session's end concerns every workspace of its account.
CREATE TRIGGER announce AFTER DELETE ON memberships
    FOR EACH ROW EXECUTE FUNCTION announce('workspace_id');
CREATE TRIGGER announce AFTER DELETE ON sessions
    FOR EACH ROW EXECUTE FUNCTION announce('account_id');
