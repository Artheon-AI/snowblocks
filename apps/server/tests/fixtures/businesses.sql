-- On an empty disposable instance claimed by Alex, load this file followed
-- by team.sql. Tests exercising creation itself can skip directly to team.sql.
WITH businesses AS (
    INSERT INTO workspaces (name, created_by, creation_id, first_setup)
    SELECT business, a.id, operation, setup
    FROM accounts a CROSS JOIN (VALUES
        ('North', 'fixture-north', true),
        ('South', 'fixture-south', false)
    ) AS sample(business, operation, setup)
    WHERE a.username = 'alex'
    RETURNING id, created_by
)
INSERT INTO memberships (workspace_id, account_id, role)
SELECT id, created_by, 'owner' FROM businesses;
