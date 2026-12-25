-- Disposable instance after Alex creates North and South. All test users
-- share Alex's synthetic passphrase. No fixture endpoint in the server.
INSERT INTO accounts (username, name, email, instance_admin, password_hash)
SELECT person, person, person || '@example.test', person = 'operator', a.password_hash
FROM accounts a CROSS JOIN unnest(ARRAY['bea','cam','dev','operator','guest']) person
WHERE a.username = 'alex';

INSERT INTO memberships (workspace_id, account_id, role)
SELECT w.id, a.id, team.role
FROM (VALUES ('South','bea','viewer'), ('North','cam','editor'), ('North','dev','admin'))
    AS team(business, person, role)
JOIN accounts a ON a.username = team.person
JOIN workspaces w ON w.name = team.business;
