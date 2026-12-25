-- The blocks a member took off their own rail, as a list of IDs. A block that is in neither
-- part of a layout is still new to it, and stands at the end of the rail. So whoever had a
-- layout before has nothing off, and no page has to hear of this.
ALTER TABLE layouts ADD COLUMN off jsonb NOT NULL DEFAULT '[]';
