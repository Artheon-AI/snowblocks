# Workspaces

People work in one or more separate workspaces. The instance administrator creates them, and each has exactly one Owner.

## Sub-features

- **Switch** between the workspaces a person belongs to.
- **Create**, only for the instance administrator.
- **Rename**, for the Owner and Admins. Everyone sees it at once.
- **Transfer ownership**, **leave** and **delete**.

## How to get to it

- Switch: **Tidewell, Switch workspace** in the heading, or **Switch workspace** in the account menu, or search.
- Create: **New workspace** in the same menu, in search, or in **Settings** under **Snowblocks instance**. Signed out, **Join or create a workspace**.
- Everything else: **Settings**, then **Workspace**. **Rename** is at the top, the rest at the end.

## Driving it

```sh
just snowblocks api listWorkspaces --as nora
just snowblocks api createWorkspace --as nora --name Annex --first-setup false
just snowblocks api createWorkspace --as adam --name Annex --first-setup false
just snowblocks api renameWorkspace --as adam --workspace Annex --name "Second Office"
just snowblocks api openWorkspace --as adam --workspace "Second Office"
just snowblocks api openWorkspace --as oscar --workspace "Second Office"
just snowblocks api deleteWorkspace --as adam --workspace "Second Office"
just snowblocks api listWorkspaces --as adam
```

Nora has Tidewell as admin and Oatfield Bakery as viewer, and may not create one. Oscar is refused. In the end Adam has only Tidewell.

```sh
just snowblocks api deleteWorkspace --as nora --workspace Tidewell
just snowblocks api leaveWorkspace --as adam --workspace Tidewell
just snowblocks api transferOwnership --as adam --workspace Tidewell --member nora
just snowblocks api listMembers --as nora --workspace Tidewell
just snowblocks api transferOwnership --as nora --workspace Tidewell --member adam
just snowblocks api leaveWorkspace --as nora --workspace "Oatfield Bakery"
just snowblocks api listWorkspaces --as nora
```

Nora may not delete it. Adam is refused with `owner_must_transfer`. After the transfer Nora is owner and Adam admin, and then the other way round. Nora has left the bakery, which stays so until the next `just fresh`.

In browsers, sign in as `mia`, and as `adam` in another session. As Adam choose **Rename**, fill **Workspace name** and **Save**. Mia's heading changes without a reload. As Mia, **Settings** then **Workspace** has no **Rename**, and **Leave…** at the end. As Adam it has **Transfer…** and **Delete…**, which asks for the name of the workspace. Rename it back.

## Gotchas

- `--first-setup` is required. It is `true` only for the workspace right after the first account.
- After a rename, `--workspace` takes only the new name. Other sessions that still use the old one get exit code 2.
- After a transfer, a notice tells each of the two on every device about it until they confirm. It can cover what you look for.
