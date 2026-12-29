# Workspaces

People work in one or more separate workspaces. An instance administrator creates them, and each has exactly one Owner.

## Sub-features

- **Switch** between the workspaces a person belongs to.
- **Choose** one for the commands of a terminal.
- **Create**, only for an instance administrator.
- **Rename**, for the Owner and Admins. Everyone sees it at once.
- **Picture**, for the Owner and Admins to set. Without one there is the first letter of the name.
- **Time zone** and **currency**, which everyone sees and the Owner and Admins change.
- **Transfer ownership**, **leave** and **delete**.

## How to get to it

- Switch: **Tidewell, Switch workspace** in the heading, or **Switch workspace** in the account menu, or search.
- Create: **New workspace** in the same menu, in search, or in **Settings** under **Snowblocks instance**. Signed out, **Join or create a workspace**.
- Everything else: **Settings**, then **Workspace**. **Rename**, **Picture** and **Time zone** are at the top, the rest at the end. The currency is under **Settings**, then **CRM**.

## Commands and tools

| Command | Tool |
| --- | --- |
| `workspace list` | `workspace_list` |
| `workspace use` | None. It is a setting of the command line. An agent names the workspace in each call. |
| `workspace create` | `workspace_create` |
| `workspace rename` | `workspace_rename` |
| `workspace edit` | `workspace_edit` |
| `workspace picture` | None. It takes a file, and a tool only takes text. |
| `workspace transfer` | None. What an agent reads can mislead it, and its person could not take this back alone. |
| `workspace leave` | `workspace_leave` |
| `workspace delete` | None. What an agent reads can mislead it, and its person could not take this back alone. |

## Driving it

```sh
just snowblocks workspace list --as nora
just snowblocks workspace create Annex --as nora
just snowblocks workspace create Annex --as adam
just snowblocks workspace rename "Second Office" -w Annex --as adam
just snowblocks api openWorkspace --as oscar --workspace "Second Office"
just snowblocks workspace delete -w "Second Office" --as adam
just snowblocks workspace delete -w "Second Office" --confirm "Second Office" --as adam
just snowblocks workspace list --as adam
```

Nora has Tidewell as admin and Oatfield Bakery as viewer, and may not create one. Oscar is refused. The first delete says what goes and for whom, ends with `not_confirmed` and changes nothing. Its `next_command` has the ID of the workspace, so it never deletes another one that took the name. In the end Adam has only Tidewell.

```sh
just snowblocks workspace delete -w Tidewell --confirm Tidewell --as nora
just snowblocks workspace leave -w Tidewell --confirm Tidewell --as adam
just snowblocks workspace transfer nora -w Tidewell --confirm Tidewell --as adam
just snowblocks member list -w Tidewell --as nora
just snowblocks workspace transfer adam -w Tidewell --confirm Tidewell --as nora
just snowblocks workspace leave -w "Oatfield Bakery" --confirm "Oatfield Bakery" --as nora
just snowblocks workspace list --as nora
```

Nora may not delete it. Adam is refused with `owner_must_transfer`. After the transfer Nora is owner and Adam admin, and then the other way round. Nora has left the bakery, which stays so until the next `just fresh`.

In a terminal these commands ask for the name instead. A wrong one, or none, changes nothing.

```sh
just snowblocks workspace use Tidewell --as nora
just snowblocks block list --as nora
just snowblocks block list -w "Oatfield Bakery" --as nora
```

Run it after a `just fresh`, while Nora has both. The first list has the blocks of Tidewell, and `where` says `default`. The second has those of the bakery, with `option`. The choice is only Nora's. Without a choice she gets `unclear_workspace` and the names of both.

```sh
just snowblocks workspace picture --remove -w Tidewell --as mia
just snowblocks workspace picture --remove -w Tidewell --as nora
just snowblocks workspace picture apps/cli-dev/src/seed/pictures/tidewell.png -w Tidewell --as nora
just snowblocks workspace list --as mia
```

Tidewell starts with a picture and the bakery without one. Mia is refused with `forbidden`. After each of Nora's commands an open page of Mia shows the letter or the picture in **Switch workspace**, without a reload.

```sh
just snowblocks workspace edit --time-zone Europe/Prague --currency CZK -w Tidewell --as nora
just snowblocks workspace list --as mia
just snowblocks workspace edit --currency USD -w Tidewell --as mia
just snowblocks workspace edit --time-zone Mars -w Tidewell --as nora
just snowblocks workspace edit --time-zone UTC --currency EUR -w Tidewell --as nora
```

An open **Settings → Workspace** of Mia shows the new time zone and **Settings → CRM** the currency, without a reload. Mia is refused with `forbidden`, and the zone that nobody knows with `invalid_time_zone`. In a browser as `nora`, **Time zone** and **Workspace currency** open a list with a search. As `mia` they are plain text.

In browsers, sign in as `mia`, and as `adam` in another session. As Adam choose **Rename**, fill **Workspace name** and **Save**. Mia's heading changes without a reload. As Mia, **Settings** then **Workspace** has no **Rename**, and **Leave…** at the end. As Adam it has **Transfer…** and **Delete…**, which asks for the name of the workspace. Rename it back.

## Gotchas

- A workspace that is created in a browser has its time zone. One from a terminal has UTC.
- Someone whose chosen workspace is deleted, or who leaves it, gets `chosen_workspace_gone` until they choose again.
- After a rename, `-w` takes only the new name. Other sessions that still use the old one get exit code 2.
- After a transfer, a notice tells each of the two on every device about it until they confirm. It can cover what you look for.
