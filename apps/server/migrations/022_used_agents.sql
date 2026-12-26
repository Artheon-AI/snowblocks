-- When an agent last had access with this registration. Missing if nobody ever allowed it. The
-- program keeps its ID for good, so after a disconnect it still comes with it, and the
-- registration has to be there. `accounts/limits.rs` says for how long.
ALTER TABLE agent_clients ADD COLUMN had_access_at timestamptz;
UPDATE agent_clients c SET had_access_at = clock_timestamp()
WHERE EXISTS (SELECT FROM agents g WHERE g.client_id = c.id);
