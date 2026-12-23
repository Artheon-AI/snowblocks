-- Another role changes what one person may see and do. Only their own readers wait
-- for notices about their account, so nobody else learns that it changed.
CREATE TRIGGER announce_role AFTER UPDATE OF role ON memberships
    FOR EACH ROW WHEN (OLD.role IS DISTINCT FROM NEW.role)
    EXECUTE FUNCTION announce('account_id');
