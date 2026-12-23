# Accounts belong to instances, access belongs to workspaces

An agency can run several businesses on one instance and give each person one account there. Each workspace grants access through a separate membership, so ending an engagement can remove access to one business while preserving the person's other work. Each instance manages its own accounts without depending on a central identity service.

## Consequences

- A person signs in to the same account from different clients. Matching email addresses on separate instances convey no relationship or access.
- A client can list workspaces from independent instances together. Signing out of one instance leaves sessions on the others intact.
- A workspace operation always has a specific destination. Switching workspaces cannot redirect a pending edit or an agent's work.
- Search can offer other accessible workspaces by name. Business records, recent items and previews stay within the current workspace.
- Workspaces on one instance share an operator. Businesses that require independent control of their infrastructure need separate instances.
