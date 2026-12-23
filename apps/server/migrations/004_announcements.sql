-- Tell the server when a waiting reader has something to look at. PostgreSQL delivers a notice
-- when the transaction commits, and drops it when it does not.
--
-- A notice names a workspace or an account and says nothing else. It is only a hint: every
-- reader is checked again and reads what is committed. Whoever waits hears both about their
-- workspace and about their own account. A new kind of change that readers follow needs a
-- trigger like these.
CREATE FUNCTION announce() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('snowblocks',
        CASE TG_OP WHEN 'DELETE' THEN to_jsonb(OLD) ELSE to_jsonb(NEW) END->>TG_ARGV[0]);
    RETURN NULL;
END
$$;

-- A session that ended concerns every workspace of its account.
CREATE TRIGGER announce AFTER DELETE ON sessions
    FOR EACH ROW EXECUTE FUNCTION announce('account_id');

-- Everyone hears of a block or a new name, and one person of their own layout. The others learn that its
-- position passed with the next change that is theirs, or when their wait is over.
CREATE TRIGGER announce AFTER INSERT ON changes
    FOR EACH ROW WHEN (NEW.arranged IS NULL) EXECUTE FUNCTION announce('workspace_id');
CREATE TRIGGER announce_own AFTER INSERT ON changes
    FOR EACH ROW WHEN (NEW.arranged IS NOT NULL) EXECUTE FUNCTION announce('account_id');

-- Who joins, leaves or gets another role: the team looks again, and so does that person in
-- their other workspaces. Only managers are told more, see `people_mark`.
CREATE TRIGGER announce_member AFTER INSERT ON memberships
    FOR EACH ROW EXECUTE FUNCTION announce('workspace_id');
CREATE TRIGGER announce_joining AFTER INSERT ON memberships
    FOR EACH ROW EXECUTE FUNCTION announce('account_id');
CREATE TRIGGER announce AFTER DELETE ON memberships
    FOR EACH ROW EXECUTE FUNCTION announce('workspace_id');
CREATE TRIGGER announce_leaving AFTER DELETE ON memberships
    FOR EACH ROW EXECUTE FUNCTION announce('account_id');
CREATE TRIGGER announce_role_to_team AFTER UPDATE OF role ON memberships
    FOR EACH ROW WHEN (OLD.role IS DISTINCT FROM NEW.role)
    EXECUTE FUNCTION announce('workspace_id');
CREATE TRIGGER announce_role AFTER UPDATE OF role ON memberships
    FOR EACH ROW WHEN (OLD.role IS DISTINCT FROM NEW.role)
    EXECUTE FUNCTION announce('account_id');

-- A new name also concerns members who have another workspace open, because it is in their
-- list. So this tells each of them, which `announce` cannot.
CREATE FUNCTION announce_name() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_notify('snowblocks', m.account_id::text)
        FROM memberships m WHERE m.workspace_id = NEW.id;
    RETURN NULL;
END
$$;
CREATE TRIGGER announce_name AFTER UPDATE OF name ON workspaces
    FOR EACH ROW WHEN (OLD.name IS DISTINCT FROM NEW.name) EXECUTE FUNCTION announce_name();

CREATE TRIGGER announce AFTER INSERT OR UPDATE ON invitations
    FOR EACH ROW EXECUTE FUNCTION announce('workspace_id');
