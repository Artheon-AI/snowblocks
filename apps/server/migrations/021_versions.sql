-- What the server knows about a newer version of itself. docs/adr/0012-installing-and-updating.md
-- says when it looks.
ALTER TABLE installation
    -- Whether it looks once a day. An administrator can still look at any time.
    ADD COLUMN looks_daily boolean NOT NULL DEFAULT true,
    -- The first look is a day after this. Whoever just installed Snowblocks has the newest version,
    -- and time to turn this off.
    ADD COLUMN looked_at timestamptz NOT NULL DEFAULT clock_timestamp(),
    -- The newest version when it last found a list with our signature, and a sentence for each thing
    -- that is new in it. It can be the one that runs, or an older one after an update.
    ADD COLUMN newest_version text,
    ADD COLUMN newest_notes text[],
    ADD CHECK ((newest_version IS NULL) = (newest_notes IS NULL));

-- The last notice of each kind that someone dismissed, on all their devices.
CREATE TABLE dismissed_notices (
    account_id uuid NOT NULL REFERENCES accounts ON DELETE CASCADE,
    kind text NOT NULL CHECK (kind IN ('available', 'failed')),
    -- The version, or when the update began that failed.
    about text NOT NULL,
    PRIMARY KEY (account_id, kind)
);
