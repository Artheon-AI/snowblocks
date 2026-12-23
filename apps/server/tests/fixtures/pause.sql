CREATE FUNCTION pause_migration() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_sleep(60);
    RETURN NEW;
END $$;
CREATE TRIGGER pause_after_ddl BEFORE INSERT ON schema_migrations
FOR EACH ROW EXECUTE FUNCTION pause_migration();
