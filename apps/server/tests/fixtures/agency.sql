-- Load after team.sql. Cam works for both businesses through two memberships.
INSERT INTO memberships (workspace_id, account_id, role)
SELECT w.id, a.id, 'editor' FROM workspaces w, accounts a
WHERE w.name = 'South' AND a.username = 'cam';
