-- The app that a block stands for, by its ID in catalog/apps.json. It is set when the block is
-- added and never changes. A block from before has none. The database does not know the list,
-- because a block outlives the app in it.
ALTER TABLE blocks ADD COLUMN app text;
ALTER TABLE blocks ADD CONSTRAINT blocks_logo_check CHECK (glyph <> 'logo' OR app IS NOT NULL);

CREATE OR REPLACE FUNCTION block_record(b blocks) RETURNS jsonb LANGUAGE sql IMMUTABLE AS $$
    SELECT jsonb_build_object('block_id', b.id, 'version', b.version, 'name', b.name,
        'destination', b.destination, 'app', b.app, 'paint', b.paint, 'glyph', b.glyph)
$$;
