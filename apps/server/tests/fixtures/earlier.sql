-- What the versions before the first release left behind, as far as a start looks at it.
CREATE TABLE schema_migrations (version integer PRIMARY KEY, script text NOT NULL);
INSERT INTO schema_migrations VALUES (1, 'CREATE TABLE installation');
CREATE TABLE installation (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
INSERT INTO installation DEFAULT VALUES;
