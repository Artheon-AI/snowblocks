-- An installation before the single-row constraint.
CREATE TABLE schema_migrations (version integer PRIMARY KEY, script text NOT NULL);
CREATE TABLE installation (id uuid PRIMARY KEY DEFAULT gen_random_uuid());
INSERT INTO installation VALUES ('4a55d667-2648-4295-a0c9-c87edd1b7680');
