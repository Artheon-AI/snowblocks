CREATE TABLE installation (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid()
);

INSERT INTO installation DEFAULT VALUES;
