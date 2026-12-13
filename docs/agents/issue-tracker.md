# Issue tracker

Use Artheon’s **Issues** database in Notion. Find **Snowblocks** in the company’s **Projects** database and read **Project management for agents** before changing issues.

- Find tickets by Issue ID or URL and verify the Project is Snowblocks.
- Create each ticket with the Issue template. Set Project to Snowblocks and Owner to the named person or whoever requested the work. Use the existing Status, Parent issue and Blocked by fields.
- Keep local drafts in `.scratch/<feature>/spec.md`. Publish shared specs as Snowblocks subpages and link them from the relevant issues.

## Wayfinding operations

Use one parent issue for the map and one sub-issue per question. Put `wayfinder:map` or `wayfinder:<type>` in the body. Take the first open question in map order whose blockers are closed and which nobody has started. Claim it by setting Owner and moving it to In progress. Record the answer in Progress, mark it Done and link it from the map.
