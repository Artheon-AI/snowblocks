-- The domain that an instance administrator chose, beside the address that the operator set.
-- docs/adr/0007-addresses.md says why both work at once.
ALTER TABLE installation ADD COLUMN domain text;

-- The server answers at the new one at once, also when the request that set it broke off.
CREATE TRIGGER announce AFTER UPDATE OF domain ON installation
    FOR EACH ROW EXECUTE FUNCTION announce('id');
