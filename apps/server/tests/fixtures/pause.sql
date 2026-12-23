-- A first start stops right before its third migration is saved. The table is the one that
-- SQLx makes itself, here before the server comes.
CREATE TABLE _sqlx_migrations (
    version bigint PRIMARY KEY,
    description text NOT NULL,
    installed_on timestamptz NOT NULL DEFAULT now(),
    success boolean NOT NULL,
    checksum bytea NOT NULL,
    execution_time bigint NOT NULL
);
CREATE FUNCTION pause_migration() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM pg_sleep(60);
    RETURN NEW;
END $$;
CREATE TRIGGER pause_migration BEFORE INSERT ON _sqlx_migrations
FOR EACH ROW WHEN (NEW.version = 3) EXECUTE FUNCTION pause_migration();
