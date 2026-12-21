-- An installation before the single-row constraint. Pause after the next
-- migration's DDL so the test can interrupt PostgreSQL before commit.
CREATE TABLE schema_migrations (version integer PRIMARY KEY, script text NOT NULL);
CREATE TABLE installation (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
INSERT INTO installation VALUES ('4a55d667-2648-4295-a0c9-c87edd1b7680');
CREATE FUNCTION pause_migration() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_sleep(60);
    RETURN NEW;
END $$;
CREATE TRIGGER pause_after_ddl BEFORE INSERT ON schema_migrations
FOR EACH ROW WHEN (NEW.version = 2) EXECUTE FUNCTION pause_migration();
