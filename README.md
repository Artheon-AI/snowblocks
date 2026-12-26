# Snowblocks

Snowblocks is a workspace for solo founders, small teams and go-to-market (GTM) engineers. Today it puts the apps your team already uses in one place. Each app is a block that everyone in the workspace finds beside the others, in the browser, on a phone, in the desktop app or from the command line.

It runs on your own machine or on a server of your own. Built-in apps, automation and AI are planned, and not here yet.

There is no release yet, so nothing can be downloaded today. Until the first one, [start from a checkout](#getting-started-macos-and-linux).

## Join a team

Open the invitation link that somebody sent you and create your account. A browser is all you need, also on a phone.

On a Mac with Apple silicon and macOS 15 or newer you can also use the desktop app. Until it has a certificate from Apple, another program that runs as you could get its sign-ins.

```sh
brew install --cask artheon-ai/tap/snowblocks-app
```

Apple has not checked this app, so macOS stops it the first time. Allow it once:

1. Open Snowblocks and choose **Done**.
2. Open **System Settings → Privacy & Security** and scroll down to **Security**.
3. Choose **Open Anyway** beside Snowblocks and confirm it.

Then paste your invitation link into the app.

## Try it on this Mac

On a Mac with Apple silicon and macOS 15 or newer, this sets up Snowblocks for you alone. It asks for your password, because it installs services. It ends with a link for your account, and nobody else can open it:

```sh
brew install artheon-ai/tap/snowblocks
snowblocks setup --connect local
```

`snowblocks server uninstall` removes it again and says what happens to your data. From a checkout, `just fresh` starts it with two example companies and installs nothing.

## Run it for a team

On a server with Debian 12, Ubuntu 24.04 or newer, or on a Mac that stays where it is, one command installs everything and ends with a link for the first account. You need no domain.

```sh
curl -fsSL https://github.com/Artheon-AI/snowblocks/releases/latest/download/install.sh | sh
```

[Set up a server](docs/server.md) says what it does and what it asks. If you run your other services with Docker, [use Docker Compose](docs/compose.md).

## Use it from a terminal or an agent

`snowblocks` does in a terminal what people do in the app. People read text, and an agent or a script gets JSON. Install it on a Mac with the first line. On Linux, use the script above. It goes on to set up a server, so press Ctrl-C at its first question if you only want the command:

```sh
brew install artheon-ai/tap/snowblocks
snowblocks login https://crm.example.com
snowblocks --help
```

It asks you to allow the sign-in in your browser. [Sign in from a terminal](docs/accounts.md#sign-in-from-a-terminal) explains it, also for agents.

## Getting started (macOS and Linux)

The portable suite needs no database, native desktop SDKs, release credentials or agent accounts. To run an instance, install PostgreSQL server tools locally. Snowblocks manages its own development database.

### First-time setup

Install Git, Bash, `curl`, and a C compiler and linker (`cc`). On macOS, use `xcode-select --install` for the Command Line Tools. On Debian or Ubuntu, install `build-essential git curl ca-certificates libssl-dev pkg-config`. Install [rustup](https://rustup.rs/) to get the compiler, rustfmt and Clippy specified in [rust-toolchain.toml](rust-toolchain.toml).

For a clean shell, install [Mise](https://mise.jdx.dev/). Review [mise.toml](mise.toml) before trusting this checkout. From the repository root, install the pinned tools, including Just, and activate them in the current shell.

```sh
mise trust mise.toml
mise install
eval "$(mise env -s bash)"    # use -s zsh for Zsh
just setup
just verify
```

The `eval` line works for one terminal. Repeat it in each new one, also before `just setup-code`.

You can also put compatible tools on `PATH` and run `SNOWBLOCKS_SKIP_MISE=1 just setup`. Use the pinned versions or newer patches in the same Rust and Cargo utility minor versions, and the same major version for Bun, Just and Node.

`just setup` checks prerequisites, resolves the full Cargo workspace with the committed lockfile, installs frozen Bun dependencies and creates `.env` from [.env.example](.env.example), with [free ports](#run-several-checkouts-side-by-side) in a Git worktree. It preserves existing settings on repeat runs and leaves Mise trust and shell configuration to you.

Use the workspace TypeScript from `node_modules/typescript/lib` in your editor. In VS Code, open a TypeScript file, run **TypeScript: Select TypeScript Version** and choose **Use Workspace Version**.

#### Additional desktop prerequisites

On macOS the Command Line Tools above suffice. For Tauri on Debian or Ubuntu, also install the native libraries.

```sh
sudo apt-get update && sudo apt-get install -y \
  wget file libxdo-dev libssl-dev libayatana-appindicator3-dev \
  libdbus-1-dev librsvg2-dev libwebkit2gtk-4.1-dev libgtk-3-dev pkg-config
```

For other Linux distributions, see [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

### Local PostgreSQL

Install the server tools as a normal development prerequisite. On macOS use `brew install postgresql@17`. On Debian or Ubuntu use `sudo apt-get install postgresql`. The client library alone lacks `initdb` and `pg_ctl`. The launcher looks for a complete set of server tools in Homebrew PostgreSQL 17, `pg_config --bindir`, `PATH` and versioned directories under `/usr/lib/postgresql`. Existing clusters require the major version in `.data/postgres/PG_VERSION`. To select one version explicitly, run e.g. `SNOWBLOCKS_PG_BIN=/usr/lib/postgresql/16/bin just dev` with the installed version number. Run Snowblocks as a non-root user.

`just dev` and `just server` start PostgreSQL for this checkout, create the `snowblocks` database on first use and stop PostgreSQL when Rust exits. No system service, password or database administration is needed. The cluster lives under `.data/postgres` and accepts connections only on a private Unix socket. Use one running server per checkout. Keep the same PostgreSQL major version for that data directory. After an unclean supervisor exit, `just stop` ends whatever still runs in this checkout, also PostgreSQL. After a crash of the machine, `.data/postgres/postmaster.pid` can name a process that is another program by now, and then the database counts as running. `ps -p` with the number in its first line says which program that is. If it is not `postgres`, or there is none, delete the file.

To start with an empty database, stop `just dev` and run `just reset-db`. It asks once, then deletes every account and workspace in `.data/postgres`. It is only for development. It refuses while the database is running, and when the data may belong to a real instance: when `SNOWBLOCKS_DATABASE_SOCKET` or `SNOWBLOCKS_PUBLIC_ORIGIN` is set, or this database was ever started with a public address.

For an independently managed local cluster, set `SNOWBLOCKS_DATABASE_SOCKET` to its absolute socket directory. The Rust binary uses that directory, port 5432, role and database `snowblocks`. Use a dedicated database per installation and grant the role schema creation and migration privileges. Running the binary directly without a socket leaves setup unavailable.

### Start with example companies

```sh
just fresh
```

This deletes the development database of this checkout, starts the server and the web client and fills them with two small companies, all without a question. It prints **Snowblocks dev is ready** when it is done, and runs until **Ctrl-C** or until `just stop` in any terminal of the checkout. `just dev` starts the same instance again later with its data.

Tidewell is a marketing agency with an Owner (`adam`), an Admin (`nora`), an Editor (`felix`) and a Viewer (`mia`). Oatfield Bakery belongs to `oscar`, and Nora is a Viewer there. Everyone has the same password, which is in [people.rs](apps/cli-dev/src/seed/people.rs). It is public, so use it nowhere else. The people, workspaces, blocks and folders are the same each time, and only the IDs differ. `just snowblocks dev people` lists who works where after the seed. It does not follow later changes.

To start over in the background, run `just stop` first. `just snowblocks dev doctor --wait 120` then returns as soon as the new instance is ready. Without `--wait` it says at once whether one runs, belongs to this checkout, runs the current code and is seeded, and what to run next. It changes nothing.

The data comes from [apps/cli-dev/src/seed.rs](apps/cli-dev/src/seed.rs), through the API like everyone else's. A new feature adds a file of its own beside [blocks.rs](apps/cli-dev/src/seed/blocks.rs). `just snowblocks dev seed` fills an instance that is still empty. On one that is seeded it changes nothing, and with other data it points to `just fresh`. Both commands refuse what may be a real instance, as `just reset-db` does.

### Run the server and browser client together

Start both the standalone Rust server and the shared Vite web client on loopback:

```sh
just dev
```

By default, `just dev` serves the browser client at `http://127.0.0.1:5173` and the Rust server at `http://127.0.0.1:3001`. A Git worktree has [ports of its own](#run-several-checkouts-side-by-side). The command prints both addresses and process IDs, and stops both cleanly on **Ctrl-C**. The supervisor also handles `SIGTERM` and `SIGHUP`.

To test a server-only outage and recovery while the browser stays open, stop only the printed Rust server PID (`kill <server_pid>`). `just dev` keeps Vite running so you can reload the browser to see that the instance is unavailable, restart the server with `just server` in another terminal, and click **Retry** to recover.

### Claim a new instance

Open the web client at the address printed by `just dev`. On the server, run `just setup-code` in another terminal in the same checkout. For an independently managed database, use the same `SNOWBLOCKS_DATABASE_SOCKET` as the running server.

Open the printed file path privately. Enter its code in the browser or the desktop app, choose a username and a password, enter your email address, and select **Create account**. Nothing is ever sent to that address. It is another name to sign in with. Delete the file after use. A code expires after 30 minutes. Running the command again replaces any unused code. Once an administrator exists, the command cannot reopen registration.

This first account is an administrator, and the next page asks for the name of your workspace. Return in the same browser profile on the same host to resume setup. The session lasts 30 days. Browsers share cookies across all ports of a host, so each instance names its session cookie after its installation ID, and one browser stays signed in to several of them. A browser still sends the cookies of all of them to each one. Use separate browser profiles for instances that should not trust each other. Any browser works that keeps cookies. If an administrator was already created, sign in with that account. The browser remembers the public installation ID at this origin when storage is available and asks before using a replacement. This check cannot prevent the browser from sending cookies to the host.

### Take the first steps

Someone who is not signed in can sign in at the instance address, or choose **Join or create a workspace**. Only an instance administrator can create another workspace, there or with **New workspace** in the workspace menu. `/join` and `/create` lead to both directly, and stay in place through sign-in.

Whoever creates a workspace lands on **Get started**, with three steps: add the apps you use, connect your agent and invite a teammate. An administrator of an instance at an IP address also finds one that is optional: [use your own domain](#use-your-own-domain). Each says what it gives your team, and opens the ordinary form or shows the command. What is done follows from what is there: a block that everyone has, an agent of yours that is connected, and another member or an invitation that still works. So nothing is asked for twice after an interruption, and what someone undoes is open again.

The Owner has Get started at the top of the rail until they choose **Skip setup** or, once these steps are done, **Finish setup**. The browser or app remembers that for one person in one workspace, so another device may offer it once more. The Owner and Admins bring the page back with **Show Get started** in **Help**, or find it in search.

An instance at a loopback address works only on that machine, and the window that makes an invitation says so. A team needs a machine that is always on, at an HTTPS address everyone can open. See [Open an instance from a phone](#open-an-instance-from-a-phone).

### Sign in and manage sessions

Open the instance address in a browser and sign in. Use the username or email address and the password for that instance. Upper and lower case make no difference in either name. Change your password or address under **Settings → You**. A new password logs you out everywhere else. If you forgot it, select **Forgot your password?**. [Look after accounts](docs/accounts.md) explains what an administrator can do and what to do if someone got in. Under **You → Active sessions**, check the device and local sign-in time. Select **Log out** beside one session to end it on the server. To switch accounts, log out **This device** first. Without a workspace, the same is under **Account** at the bottom of the page. Tabs on this origin share that session. An ended session requires signing in again. If the server is unreachable, restore the connection and select **Retry**.

The local server accepts JSON requests to `POST /api/sign-in`, `POST /api/sessions` and `POST /api/sessions/revoke`. Use the same origin for the browser and API. Send the intended instance and account IDs for authenticated operations. The session list contains public IDs, never the cookie secret. Browser and device labels are estimates from the client. The `username` of a sign-in can be an email address. The server limits each account to six failed or pending checks in a rolling minute, whichever name was used. Successful checks release their slots. After 60 failed or pending checks across the instance, every sign-in waits four seconds before its password is checked. If too many wait, the answer is `429` with `busy`, and nothing was checked. Sign-in also removes up to 64 expired sessions. PostgreSQL keeps these counts, so a restart does not forget them.

### Invite someone

The Owner and Admins choose **Invite a teammate** in Get started or in **Settings → Workspace**. One window asks for a role, makes the link and copies it. The Owner can invite Admins, Editors and Viewers. Admins can invite Editors and Viewers, and cannot touch an invitation to become an Admin.

Whoever has a link can use it, once and within seven days, so send it only to the person it is for. Opening it changes nothing. It shows the workspace, the role and who sent it, and that person then joins with their account or creates one. This is the only way to get an account after the first setup. Someone who is a member already keeps their role, and the link stays good for someone else.

The link is shown when it is made and never again. Settings lists everyone who was invited. There, **New link** replaces one that got lost, and **Revoke** ends it. An invitation also stops working when whoever made it leaves the workspace or may no longer give that role. A workspace can have 50 open invitations.

A link uses the domain of the instance, or else its address. If that is a loopback address, only this machine can open it, and the window says so. See [Open an instance from a phone](#open-an-instance-from-a-phone). In the desktop app, paste the link under **It already runs somewhere** on the first screen, or under **Join a workspace** in the workspace menu or in search. If it is for another instance, the page names the address and nothing is sent there or anywhere else until you choose to go there. The app then compares the installation ID before it sends the secret. Someone without an account creates one there.

The secret is in the part of the link that a browser does not send, so it reaches no proxy, log or link preview by being opened. The instance stores only a digest of it. [invitations.rs](apps/server/src/workspaces/invitations.rs) records what happens when several things happen to one invitation at once.

### Add your apps

The plus at the end of the rail lists the apps that Snowblocks knows. Tick those you use, and one button adds all of them. An app that is not in the list needs a name and an HTTP or HTTPS address, and gets an icon or first letter and a colour.

The Owner and Admins can add blocks for the whole workspace. Everyone in the workspace sees the block and its full address. Choosing a block shows where it leads. Only its **Open** button goes there, in a new tab or, from the desktop app, in your browser. A block grants no access to the app it opens.

Every member can add blocks only for themselves, whatever their role. Nobody else in the workspace is told of a personal block, also not the Owner, and only its member can edit or remove it. It is not secret from whoever runs the instance: [an operator with access to the database can read it](docs/adr/0009-personal-blocks.md).

The Owner and Admins can later **share** a personal block of theirs with everyone. It then belongs to the workspace for good. It stays where it is on their own rail and joins the end of every other one. Nobody learns what it was called before.

Adding is safe to repeat. If a reply is lost, the window stays open and **Try again** repeats the same operation, which finds the block already saved. [003_blocks.sql](apps/server/migrations/003_blocks.sql) records how changes are ordered.

### Transfer, leave or delete a workspace

Everyone finds this at the end of **Settings → Workspace**. A workspace always has exactly one Owner, which PostgreSQL enforces as well.

The Owner can **transfer ownership** to any other member. In one step that member becomes the Owner and the former Owner an Admin. Only the new Owner can give it back. They are told so on each device they already used for this workspace, until they confirm it. Open invitations for Admins from the former Owner stop working until the new Owner replaces them.

Everyone but the Owner can **leave**. They lose access at once, their own rail and personal blocks are deleted, and coming back takes a new invitation. Blocks they added for everyone stay. The Owner transfers ownership first, or deletes the workspace.

The Owner can **delete** the workspace after typing its name. Its blocks, everyone's rails, memberships and invitations are deleted for good. Accounts, other workspaces and the apps that blocks open stay as they are. Old links behave as if the workspace had never existed. A [copy of the database](docs/restore.md) made earlier still has the workspace.

Repeating any of the three after a lost reply does nothing twice, even for someone who has no access any more. [ownership.rs](apps/server/src/workspaces/ownership.rs) records how that works and what happens when several of them, a removal or a role change meet.

### Edit or remove a block

The Owner and Admins find **Edit** and **Remove** on the page of each block of the workspace, and any member on those of their personal ones. The Owner and Admins also find all blocks of the workspace in **Settings → Workspace → Blocks**, where they add, edit and remove them. A block keeps its link and its place when it is renamed. If two people change different fields, both changes are saved. If they change the same field, the second person sees the saved value beside their own and chooses which to keep. What they typed also stays when the block is removed, their role changes or the connection drops while the form is open. A change whose answer never arrived is shown as unconfirmed until the instance settles it, and trying again never makes it twice. Later changes to that block wait behind it and are saved once it is settled, and so does removing the block.

The Owner and Admins rename the workspace in **Settings → Workspace**. Everyone sees the new name at once, and a rename that fails or competes with another one is handled like that of a block.

Removing a block takes it away from everyone in the workspace. The app it opened and its data stay as they are. An old link to the block says it is unavailable. [external.rs](apps/server/src/blocks/external.rs) records how conflicts are found, and [changes.rs](apps/server/src/blocks/changes.rs) how a client learns about a removal.

### See changes as they happen

What someone adds, edits or removes appears on everyone's open pages without a reload, usually within a second. So does a new role, a workspace someone joined, the end of someone's access or session, a new Owner, or a workspace that was deleted. Those who manage the team also see who joined and what became of each invitation. When the connection drops, the page keeps what it had, says that it may be out of date and keeps trying, so it is current again a second or two after the instance can be reached. When many people return at once, a request waits up to two seconds for its turn before the instance says that it is busy. An instance that answers with errors is asked less and less often. Pages nobody is looking at stop asking and catch up when they are shown again.

There is no work offline. What someone changes during an interruption stays on the open page until they try again, and closing the page discards it.

A page reads the list of blocks with its position, and then asks for the changes after that position. After an interruption it goes on from the last change it has. However long that took, it reads the whole list again only when the instance cannot go on from there, because more than 200 changes that concern this person were made since or its history is another one. PostgreSQL wakes the waiting requests as soon as a change commits, see [004_announcements.sql](apps/server/migrations/004_announcements.sql). Each one then checks the session and the membership again before it answers. A waiting request holds no database connection.

A page also notices when the instance went back to an earlier copy of its database, even if other changes were made since. It drops what is gone, says that the workspace was restored and leaves unsaved work to the person. [Go back to a copy of the database](docs/restore.md) says what has to be reset by hand. [Shared data](docs/shared-data.md) says what a new block has to do for all of this.

### Set up a server

`snowblocks setup` makes a machine with Debian 12, Ubuntu 24.04 or newer a server that others open over the internet, without a domain. A Mac that stays where it is works too, and [Tailscale](docs/server.md#through-tailscale) can take the place of a public address. It installs Snowblocks, a PostgreSQL and a Caddy as services and ends with a link for the first account. `snowblocks server` looks after it later: whether it runs, its logs, a lost password, [updating](docs/server.md#update-it) and removing it. [Set up a server](docs/server.md) explains all of it, also for whoever has a proxy already. Whoever uses Docker can [run Snowblocks with Docker Compose](docs/compose.md) beside their other services. There is no release to download yet, so today both run only in `just test-release`. What follows is for an instance from a checkout.

### Open an instance from a phone

By default an instance answers only on the machine that runs it. A loopback address, including any `localhost` name, cannot be shared with a phone or a teammate. To reach it from elsewhere, put your own HTTPS reverse proxy in front. Snowblocks keeps listening on loopback, opens no other port and announces itself nowhere.

Build the client, then set the address people will open. Put both values in `.env` to keep them.

```sh
just web-build
SNOWBLOCKS_WEB_DIR=apps/web/dist SNOWBLOCKS_PUBLIC_ORIGIN=https://203.0.113.24 just server
```

- `SNOWBLOCKS_WEB_DIR` serves the production client and the API from the same address. Restart after a rebuild if you change the directory.
- `SNOWBLOCKS_PUBLIC_ORIGIN` is one exact origin, written as the browser shows it: `https`, then the public IPv4 address of the server, or a lowercase host name with a port only if it is not 443. Paths and wildcards are refused.

A server needs no domain. [Caddy](https://caddyserver.com) 2.11.1 or newer gets a certificate for its public IP address and renews it, as long as ports 80 and 443 are open. This is the whole Caddyfile, with your address in place of `203.0.113.24`:

```caddyfile
{
	default_sni 203.0.113.24
	on_demand_tls {
		ask http://127.0.0.1:3001/api/address/certificate
	}
}

203.0.113.24 {
	tls {
		issuer acme {
			profile shortlived
		}
	}
	reverse_proxy 127.0.0.1:3001
}

https:// {
	tls {
		on_demand
	}
	reverse_proxy 127.0.0.1:3001
}
```

The last part is for [your own domain](#use-your-own-domain). Caddy asks Snowblocks first, which agrees only to its own addresses, so nobody can order certificates with names they made up.

With any proxy, point it at `http://127.0.0.1:3001` and check these:

- **Certificate.** The phone must already trust it. Never install a root certificate on a phone for this.
- **Host header.** Pass it through unchanged. Snowblocks ignores `X-Forwarded-Host` and answers `421` at any other name.
- **Waiting requests.** To show other people's changes live, the app keeps a request open for up to 8 seconds. Allow at least 15 before giving up. The proxy may buffer responses.
- **Reach.** Whoever knows a public address can open its sign-in page. Never leave an unclaimed instance there. Create the first account as soon as it is open. If only your own devices need it, a private network or VPN also works.

| Proxy | Host header | Waiting requests |
| --- | --- | --- |
| [Caddy](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy) `reverse_proxy 127.0.0.1:3001` | Kept | Nothing to change |
| [nginx](https://nginx.org/en/docs/http/ngx_http_proxy_module.html) `proxy_pass http://127.0.0.1:3001;` | Add `proxy_set_header Host $http_host;` and `proxy_set_header X-Forwarded-For $remote_addr;`, by which Snowblocks knows that a request came through the proxy | Nothing to change. `proxy_read_timeout` is 60 seconds |

Each address has its own session in the browser. Give two instances different names. Ports on one name share cookies. At the HTTPS address a cookie belongs to the exact host and is sent only over HTTPS. At `http://127.0.0.1:3001` it has another name and stays on this machine.

If the phone cannot connect:

| What it shows | What to check |
| --- | --- |
| The browser cannot open the page, or **Could not reach this address** | The connection of the phone, the proxy, open ports 80 and 443, and that the machine is awake |
| **HTTP 502** or a proxy error page | `just server` is running on the port the proxy uses |
| **Snowblocks isn't set up for this address** | The address matches `SNOWBLOCKS_PUBLIC_ORIGIN` or the domain in the settings exactly, and the proxy keeps the Host header |
| The page opens but sign-in is refused or cannot be confirmed | The address starts with `https://`, and the proxy keeps the Host header |

#### Use your own domain

An instance administrator adds a domain under **Settings → Snowblocks instance → Address**. Get started and the globe beside Help lead there. The page names one record to add at your domain provider. Once it is there, choose **Use this domain**. Your browser then finds out whether the domain leads to this instance, and **Continue at** opens the same page there. You sign in once more, because each address has its own session. In a terminal it is `snowblocks address use crm.example.com`.

The IP address keeps working. New links to join or to set a password lead to the domain. Links from before keep the address that they have, so those to a domain that you change or remove stop working. [ADR 7](docs/adr/0007-addresses.md) says why it works like this.

Everyone can copy the address from the globe, or from the account menu on a phone. A name in `SNOWBLOCKS_PUBLIC_ORIGIN` is a domain already. The page then offers no other one, and one that was added before does not count.

#### Rehearse it privately

`just remote-trial` starts two disposable instances with synthetic workspaces behind a throwaway HTTPS proxy on this machine. It prints the addresses and one-off credentials. The browser warns about the certificate, which nothing trusts. Ctrl-C deletes everything. For an Android emulator, run `adb reverse tcp:PORT tcp:PORT` with the printed port and open the same address there.

To use a real phone, choose an HTTPS name on your private network and start one disposable instance for it:

```sh
just remote-trial --origin https://snowblocks.example.com
```

Forward that name to the printed loopback address. With [Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve), for example, that is `tailscale serve --bg PORT` for `https://MACHINE.TAILNET.ts.net`, reachable only from your own tailnet. Its certificate puts the machine name in a [public ledger](https://tailscale.com/docs/how-to/set-up-https-certificates). Leave Funnel off, because it is public. Check what the machine already serves first with `tailscale serve status`, and remove only the entry you added afterwards.

On the phone:

1. Open the address and sign in with the printed credentials. Switch between North and East.
2. Close the browser and reopen the address. The session is still there.
3. Switch to another app for a minute and come back. Then lock and unlock the phone.
4. Leave the private network. Snowblocks says that what you see may be out of date. Rejoin, and it catches up by itself.
5. Stop the trial with Ctrl-C and select **Retry**. The proxy answers without Snowblocks.

### Recover administrator access

If there is another administrator, they can [make a link for a new password](docs/accounts.md#someone-forgot-their-password), and you need nothing here.

On a server that `snowblocks setup` made, run [`snowblocks server recover`](docs/server.md#an-administrator-lost-the-password). What follows is for an instance from a checkout.

With the instance running, use `just recover-admin` on its host in the same checkout. Check the target first if you set `SNOWBLOCKS_DATABASE_SOCKET`. Access to that private PostgreSQL socket gives operator authority. Enter the username or email address of the administrator and a new password twice at the hidden password prompts. Use 15–256 characters, and no common password, repeated pattern or the name you entered.

The reset replaces the password and ends every session for that administrator in one transaction. Other accounts and installations keep their credentials and sessions. Recovery creates no accounts or workspace memberships. Sign in again with the new password.

### Run the standalone server and CLI health check

Start only the Rust server on loopback:

```sh
just server
```

By default it listens on `http://127.0.0.1:3001` and logs the bound address (`base_url=http://127.0.0.1:3001`). Press **Ctrl-C** (or send `SIGTERM`) to stop it.

In another terminal, call `GET /api/health` through the shared generated TypeScript client:

```sh
just check-health
```

While the server is running, this prints `{"baseUrl":"http://127.0.0.1:3001","status":"ok"}`. If the server is stopped, hangs, returns an HTTP error, or another service answers with an invalid payload, it reports the failure and exits non-zero.

### Use the command line

`snowblocks` does in a terminal what people do in the app: they list and change blocks, invite a teammate, or look after workspaces, accounts and agents. A person reads text, and an agent or a script gets JSON. It signs in [with a link and a code](docs/accounts.md#sign-in-from-a-terminal), also through SSH, and works at [several instances](docs/accounts.md#work-at-several-instances). It cannot be downloaded yet. [ADR 6](docs/adr/0006-command-line.md) says why it works like this.

In a checkout, `just snowblocks` has the same commands for the instance that runs there. It adds `--as`, which acts as a [seeded person](#start-with-example-companies) or anyone who signed in with `api signIn`, and `dev`, which seeds and checks the instance.

```sh
just snowblocks --help
just snowblocks dev people
just snowblocks block list -w Tidewell --as nora
just snowblocks invite create editor --as adam
just snowblocks api getReadiness
```

A failure has a stable name in `error`, says in `next` what to do, and in `repeat` which command sends exactly the same again if nobody knows what became of it. Secrets are left out of it. `where` names the instance and the workspace of each answer, and why it was these. Only `api` prints the answer of the instance as it came, and says on standard error where it acted if the command did not name it.

What someone can do is in one table, written by hand, in [crates/actions](crates/actions/src/lib.rs), so that the server can do it for an agent as well. How it looks in a terminal is in [apps/cli](apps/cli/src/terminal.rs). [ADR 10](docs/adr/0010-one-table-of-actions.md) says how to add an action. Those under `api` come from the description of the API. What a client knows by itself is filled in there, such as a new operation ID or the current version, and can be given to repeat a request or to send an old version. That goes by the name of a field, in [meaning.rs](crates/actions/src/meaning.rs), so a new operation with the same fields needs nothing. Passwords, codes and the secrets of links are only read from standard input, because others can read a command while it runs.

`just snowblocks` adds each call as a line to `.data/snowblocks/record.jsonl`, without passwords, sessions, codes and the secrets of links. `just reset-db` keeps this file. `just test-snowblocks` runs both programs against disposable instances.

### Connect an agent

An agent such as Claude Code or Codex works in Snowblocks as you, once you allow it in your browser. Handing over or deleting a workspace stays with you. It needs only the address of the instance with `/mcp` at the end. **Settings → You → Agents** has the command for it, and lists the agents you connected. In a checkout the address is the one that `just dev` prints:

```sh
claude mcp add --scope user --transport http snowblocks http://127.0.0.1:5173/mcp
claude mcp login snowblocks
```

It works with blocks, workspaces, members, invitations, your account and the list of your agents. [Let an agent work for you](docs/accounts.md#let-an-agent-work-for-you) says what it may do and what ends that, and [ADR 11](docs/adr/0011-agents.md) why it works like this. The code is in [agents](apps/server/src/agents.rs), and its tools are the actions in [crates/actions](crates/actions/src/lib.rs).

### When the app or the command line does not fit the server

The server, the desktop app and the command line can be updated at different times. So a server says in `GET /api/health` its `api_level` and the `oldest_client_level` that it accepts. A server that says neither counts as level 0. The app and the command line compare that with their own level before they send anything about a person, also while they are connected. A browser gets its page from the server. A page that stays open while the server is updated says its own level with every private request.

| Situation | What happens |
| --- | --- |
| Both fit | It works, and nothing is said. |
| The server does not know one thing yet | Only that says that it needs a newer server. |
| The app or the command line is too old | It stops. The app gets its newest version and offers to restart, and the command line names the command that updates it. |
| A page in a browser is too old | The server tells it nothing more about the workspace. The page asks for a reload, and what is on it stays until then. A page from before pages said a level only shows that it is out of date. |
| The server is too old | It stops and says that an administrator has to update it. |

The numbers and rules are in `crates/local/src/levels.rs`, one set for all of them. Its comments say when to raise which number. After the first release, a new operation or field that a client sends goes into the list `ADDED` there, with the level it came with.

### How the app and the command line get newer versions

- **The desktop app** looks for a newer version after it starts and then once a day. It downloads it in the background and uses it at the next start. You stay signed in. A copy from Homebrew does the same.
- **The command line** changes when you run `snowblocks update`. If Homebrew installed it, it names `brew upgrade snowblocks` instead. In a terminal it says at most once a day that there is a newer version. It never does so in JSON, in a pipe or for an agent.

Both ask GitHub, where the releases are, and say nothing about you or your version. GitHub sees your address. They take only what has our signature, and an update that fails leaves the old version working. `SNOWBLOCKS_UPDATES=off` stops the looking. [ADR 12](docs/adr/0012-installing-and-updating.md#the-app-and-the-command-line-update-themselves) says why it works like this.

### Readiness and migration recovery

`GET /api/health` confirms only process reachability, names the source code that the server was built from, and says two [levels](#when-the-app-or-the-command-line-does-not-fit-the-server). `GET /api/readiness` returns `200` with a public `instance_id` and one of `setup_required`, `claimed`, `session_ended`, `signed_in` or `resume_setup`. A valid session returns its own account details. Only an administrator receives `resume_setup`. An expired or revoked cookie yields `session_ended` until the browser discards or replaces it. While the server waits for its database or brings it up to date it returns `503` with `starting`, and the browser checks again by itself. That is so at the start, for as long as it takes, and whenever PostgreSQL goes away later. A database that no waiting makes usable returns `503` with only `needs_attention`. So `200` means ready, and `snowblocks status` says the same in words. The ID follows the database when changing ports. It grants no access. Each response has an `x-request-id` for matching the request to this process's logs.

PostgreSQL may start after Snowblocks, and it may go away and come back. Nobody has to restart anything. The log says once why the server waits at the start, and later when PostgreSQL went away and when it is back. If it stays at `starting`, check that PostgreSQL runs, `SNOWBLOCKS_DATABASE_SOCKET`, and that the user and the database exist. If it needs attention, the log says why. Do what it says, restart the server and select **Retry**. After a database restart the running server verifies the installation ID and migration history before accepting a new connection. Startup applies each pending SQL file in a transaction of its own, together with the row that says so. A file that fails or is cut off is undone. When only the connection ended, the server goes on with it once PostgreSQL is back, and otherwise the next start does.

A database that this version cannot use stays exactly as it is, and the log says why and what to do. That is one from before the first release, one that a newer version has used, one made with other migrations, or one that holds something else. A development database from before the first release needs `just reset-db`.

To extend the schema, add the next numbered SQL file under `apps/server/migrations`. Nothing else has to name it. Never change a file that was applied anywhere, not even a comment, because SQLx compares its bytes. Then run `just prepare-queries`, see [Write through a turn](docs/shared-data.md#write-through-a-turn).

`just test-instance` runs the API checks against disposable clusters. It restarts one instance on another port, reuses its old address for a new installation, interrupts a migration, refuses databases of other versions, races claims, checks isolated sessions, races administrator recovery with sign-in, checks that role changes and removals apply to one workspace from the next request, races transfers, departures and deletions with each other and with removals, interrupts the server in the middle of each, races invitations with each other and with whatever can end them, interrupts the server while someone joins, and checks that every list of blocks matches its position while writes overlap, abort, conflict or repeat, also after a removal. The reset helper only accepts its own temporary instances. `just test-instance-browser` also drives the production web build in Chromium on `127.0.0.1` and `localhost` with independent databases, including keyboard retry and concurrent setup from two independent touch profiles at phone widths, manages a team in **Settings → Workspace** from desktop and phone widths, invites people who join with a new or an existing account, sets new passwords with links that were handed over, makes and removes administrators, transfers ownership, leaves and deletes workspaces with other windows open, adds and opens blocks through lost replies and overlapping changes, follows [one rename](#follow-one-rename) to another client, edits and removes them through conflicts, late replies, missed changes and lost access, and runs the [checks of shared data](docs/shared-data.md#prove-it). `just test-instance-webkit` repeats the cookies of a session, reopening, reconnecting and a restored database in WebKit, the engine of the desktop app on macOS. `just test-runner` interrupts the runner of these checks and proves that no database is left behind. Run it after a change to how they start or stop. All these commands manage their test data and ignore the normal database socket.

### Launch the thin Tauri desktop app

With the standalone Rust server running (`just dev` or `just server`), open the Tauri desktop host in another terminal:

```sh
just desktop
```

`just desktop` builds the shared production web bundle (`apps/web/dist`), embeds it in `snowblocks-desktop` and opens it on the instance set by your `.env`. Pass the same variables as for `just dev` or `just server` to target another port, e.g. `SNOWBLOCKS_PORT=3101 just desktop`. Without `SNOWBLOCKS_HOST`, `SNOWBLOCKS_PORT` or `SNOWBLOCKS_API_URL`, the app asks where Snowblocks should run, then for the address, an invitation or a setup link, and remembers the instance. **On this machine** sets up a real server with services of your own user, so use the suite below to try that. An instance on this machine may use HTTP. Any other address needs HTTPS.

Create the first account, sign in, join or set a new password in the app. No browser opens. The native host sends the password to that instance and saves it nowhere. The app has its own session, listed as "Snowblocks desktop on Mac" or "Snowblocks desktop on Linux" under **You → Active sessions**. Sign it out there or in the app. That session can’t allow a terminal or an agent, and it can’t change the address or password of the account. Do that in a browser.

- The app keeps its session in the macOS Keychain or the Linux Secret Service, under the installation ID and address. Without protected storage it refuses to sign in. The webview never receives the credential.
- The webview has no network access. The native host sends API requests only to the instances you connected and asks for the installation ID before attaching the session for it. A different installation at the same address receives nothing.
- Links to other sites open in the system browser. The host accepts only ordinary web addresses, whatever was saved, and the page says so if the browser did not start.
- Closing the window stops only the app. The server and browser client keep running. The window, tabs and theme return on the next launch.

#### Several instances

One app can connect to several independent instances, for example one for each business. **Connections** in the workspace menu lists them. The menu and search show the workspaces of all of them, with the address wherever two have the same name.

- Each connection has its own account, session, tabs, recent places and unfinished changes. No instance learns of another one, and a browser never lists them.
- The app reads only who you are and which workspaces you have from an instance that is not on screen, about once a minute. If one cannot be reached, the others work as before.
- **Log out** ends the session of one instance and keeps the connection. **Forget** also removes the connection and everything this device keeps of it. It works without the instance, and then says that you may still be signed in there.
- **New address** is for an instance that moved. The app checks that the same installation answers there and asks you to sign in again. The session for the old address is never sent to the new one.
- If another installation answers at a known address, the app says so and sends nothing private, also when that happens while a page is open. Use the new one, which starts with nothing, or give the old one its new address.
- An invitation for an instance the app knows opens in that connection, wherever the link says it is. For any other instance the app names the address and asks first.

The host keeps the list in `connections.json` in the app's settings folder, with only addresses, installation IDs and which one was used last. The connection of an earlier version moves there on the first start, with its session.

The app can also get a session through the browser. No screen uses that today. It is there for sign-in on another website. It follows [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252) with PKCE. `GET /api/client-authorization` names the approval page. `POST /api/client-authorization/approve` issues a code to a signed-in browser. `POST /api/client-authorization/exchange` trades it for a session and rejects browser requests. A code works once, for one minute, for the client and port that asked.

#### Snowblocks on this machine

On a Mac with Apple silicon the app can set up Snowblocks for whoever uses it. It downloads the release of its own version, checks it and starts it as services of that person, in `~/Library/Application Support/ai.artheon.snowblocks.own`. It needs no password, goes on when the app is closed and starts at login. **Settings → Snowblocks instance → On this machine** turns that off, stops it or removes it. Nobody else can open it.

`just test-machine-desktop` tries all of that with the real server, under another name and in a home of its own. It needs macOS on Apple silicon, and builds the release files first.

### Run the repeatable native desktop check

```sh
just desktop-check
```

`just desktop-check` verifies native prerequisites for macOS or Linux, builds `apps/web/dist`, checks formatting, runs Clippy and `snowblocks-desktop` tests, and compiles the native `snowblocks-desktop` binary.

### Try desktop sign-in on synthetic data (macOS)

```sh
just test-desktop
just desktop-trial
```

`just test-desktop` signs the native host in through Chromium against disposable instances and the real Keychain. It covers declining, cancelling, a lost reply, relaunch, a different instance and revocation. It also runs the app's interface against that host to create the first account, join with a pasted invitation, sign in and set a new password without a browser, and looks for the passwords in every log, file and address. It goes on to connect to the instance a link is for, to open a block, with a browser that works and one that does not, to keep an open form while the instance is not ready, and to rename a block in the app's own form as in [Follow one rename](#follow-one-rename). Last, it connects one app to several instances, with a proxy at each address that records every request: two workspaces with the same name, an edit whose server stops while another instance is in use, a redirect, an instance that moved, a fresh installation at a known address, signing out, forgetting with and without the instance, and a second run of the app beside the first. Then, while one instance is on screen, someone is removed from the other and invited again with an edit on its way, and another installation takes the address of the one on screen. `node apps/web/test/desktop.mts --several` runs only that part once everything is built, and `--entering` only the one about getting in. `just test-runner-desktop` interrupts these checks and the trial, with a stand-in for the app, and proves that nothing stays behind. Run it after a change to how they start or stop. It needs the desktop prerequisites, PostgreSQL and Playwright Chromium.

`just desktop-trial` opens the real app in a separate profile on the same synthetic team as the automated checks. It prints the build, the address, synthetic credentials, a local sample app to use as a block, and a command that makes the browser fail. It opens links to other sites in a disposable Chromium window. Install that browser first with `bun run --cwd apps/web playwright install chromium`. Pass `--system-browser` to use your default browser instead, then sign out there afterwards. Close the app and press Enter to relaunch it. Type `r` and Enter to restart the server at the same address. `--light` shows only this app in light. `--headless` hides the disposable browser. `--several` starts a second instance, and lets you stop the first server and put a fresh installation at the second address. Ctrl-C deletes that profile's Keychain items, settings and webview data and the test instance. Your usual app data stays untouched.

`SNOWBLOCKS_DESKTOP_PROFILE` (1 to 32 lowercase letters or digits) gives any launch its own settings, Keychain service and webview storage. On macOS this needs version 14 or later. The interface colours need the WebKit of Safari 18 or later. `SNOWBLOCKS_DESKTOP_BROWSER` names a program that receives browser links, and applies only with a profile.

### Follow one rename

```sh
just test-rename
```

One person renames a block, a second sees it in a browser after a reload and again after the server restarts, and a third who works elsewhere is refused with the exact IDs. The other workspace stays as it was. The command then changes the expected address, hides the blocks and changes who may enter the workspace, and passes only if the journey fails each time and blames the right request. It needs PostgreSQL and Playwright Chromium, starts everything it uses on free ports and removes it afterwards, also after Ctrl-C. `just test-instance-browser` includes it.

The line starting with `{"check":"rename"` is the report, for scripts to read. The exit status is zero only if every run did what it should.

- `outcome` is `passed` or `failed`.
- `build` has the Git revision, whether the checkout was modified, and a digest of the server and web client that ran, and of the native host on the desktop.
- `clients` says how each client reached the instance: `browser`, `desktop` or `script`.
- `requests` lists each request with its step, client (`owner`, `member` or `outsider`), operation, status, error code and `request_id`. Request IDs start again when the server restarts, so `server` counts its runs.
- `failed` has the step, the kind of error, the line in [rename.mts](apps/web/test/rename.mts) the request that failed and what the server logged about it.

The report leaves out names, addresses, record IDs, tokens and cookies.

### Run several checkouts side by side

`just setup` writes the ports of a checkout to its `.env`. The main checkout gets 3001 for the server and 5173 for the web client. Every Git worktree gets two free ports of its own, which no other checkout of the repository has in its settings. Each checkout also has its own database, so all of them can run at once. A `.env` that exists is never changed. A second clone is a main checkout too, so give it other ports by hand.

```sh
git worktree add ../snowblocks-try
cd ../snowblocks-try
just setup
just fresh
```

All commands in a checkout read its `.env`, also `just desktop`, `just check-health` and `just setup-code`. If another program has taken a port, `just dev` names it and the setting to change. It never switches to another port silently. Use decimal ports from 1 to 65535. A variable set for one command counts more than `.env`.

```sh
SNOWBLOCKS_PORT=3301 SNOWBLOCKS_WEB_PORT=5301 just dev
SNOWBLOCKS_PORT=3301 just check-health
SNOWBLOCKS_PORT=3301 just desktop
```

`just server` starts only the Rust server and uses the web port to set the allowed browser origins.

Use `SNOWBLOCKS_HOST=127.0.0.1` for the server and both clients. The server, browser and command-line check also support `::1`. The desktop host rejects IPv6 literals.

The browser sends requests to its own origin. Vite proxies `/api` to the loopback server. The desktop app and `just snowblocks` can override the address with `SNOWBLOCKS_API_URL`, an HTTP(S) URL on a supported loopback address or `localhost` without credentials, query or fragment. For `just dev` this URL must match the server it starts. The client retries even when the browser reports no internet connection.

Allowed browser and Tauri origins default to `http://127.0.0.1:$SNOWBLOCKS_WEB_PORT`, `http://localhost:$SNOWBLOCKS_WEB_PORT`, `tauri://localhost`, and `http://tauri.localhost`, and can be overridden with `SNOWBLOCKS_ALLOWED_ORIGINS`.

### Build the production web client

```sh
just web-build
```

This builds `apps/web/dist`, the shared SPA bundle used by the desktop host. The build compares the generated route tree with the committed copy. Run `just dev` to regenerate the tree after a route change.

### Regenerate the OpenAPI schema and TypeScript client

```sh
just generate-api
```

This exports [packages/api-client/openapi.json](packages/api-client/openapi.json) from the Rust API definitions and derives [packages/api-client/src/generated/openapi.d.ts](packages/api-client/src/generated/openapi.d.ts). Running `just generate-api` a second time leaves a clean checkout unchanged.

### Verification and focused checks

Run the complete portable verification suite (the same command used by developers, agents, and CI; requires no Tauri SDK, private services, or model credentials):

```sh
just verify
```

`just verify` validates prerequisites, locked Bun and Cargo dependencies, workspace lint inheritance across all Cargo manifests, GitHub Actions workflow safety and action pinning, the rules for the server's SQL, API contract freshness (without modifying tracked files), `rustfmt`, strict Clippy and Cargo lints (`missing_lints_inheritance`, `unused_dependencies`, tuned `clippy::pedantic`, `unsafe_code = "forbid"`, production panic/unwrap/debug/async checks), `cargo-deny`, Rust builds, `cargo nextest`, Rust doctests, Oxfmt, strict TypeScript (`noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, including `scripts/`), type-aware Oxlint (including React Hook and promise checks), Vitest, and the production Vite web build. On any failure, it prints the failing step, nonzero exit status, and local reproduction command.

Fast edit-time and targeted checks remain directly runnable:

```sh
just lint              # fast edit-time Clippy (warnings visible) + fast Oxlint
just fmt               # format Rust and frontend files
just typecheck         # strict TypeScript across api-client, web, and scripts
just test              # focused portable Rust (nextest + doctests), typecheck, and Vitest
just affected          # while building, only the checks that a change affects
just test-all          # every suite before a hand-off, side by side, or only those you name
just test-queue        # checkouts take turns with PostgreSQL, with stand-ins for the suites
just test-instance     # live API, PostgreSQL and migration recovery
just test-instance-browser  # same journey in the browser, requires Chromium
just test-snowblocks   # the command line: operations by name, short commands, refusals, lost answers, the record and the seed
just test-rename       # one rename across clients and a restart, requires Chromium
just test-shared-data  # clients agree and businesses stay apart, requires Chromium
just test-pace         # how long changes take, on demand, requires Chromium
just test-runner       # the checks clean up after themselves, on demand
just test-converge     # only the random edits, SNOWBLOCKS_SEEDS=100-200 for others
just test-instance-webkit   # coming back and recovery, requires Playwright WebKit
just test-release      # the released packages on clean machines, requires Docker
just test-homebrew     # the command line and the desktop app with the Homebrew of this Mac, on demand
just test-updates      # the command line replaces itself, and who hears of a newer version
just test-app-update   # the desktop app that was built replaces itself at its next start (macOS)
just test-publish      # publish a small release to stand-ins, also with every step interrupted
just check-notes       # the sentences for users in the notes of the next release
just test-remote       # phone journey through an HTTPS proxy, requires Chromium
just test-remote-webkit     # same journey in WebKit
just test-browser      # Vitest Browser Mode in headless Chromium (after `bun run --cwd apps/web playwright install --only-shell chromium`)
just check-api         # check OpenAPI and generated TypeScript types without editing files
just check-sql         # check outer joins and who writes the history in the server's SQL
just prepare-queries   # save what SQLx knows about each query, after changing a query or a migration
just check-queries     # prove that the saved queries are current, requires PostgreSQL
just test-database     # race writes against access that ends, requires PostgreSQL
just check-ci          # check workflow triggers, permissions, action pins and cache writes
just deny-rust         # cargo-deny advisories, licenses, bans, and sources
just test-desktop      # live desktop sign-in with the macOS Keychain and Chromium
just test-machine-desktop # set up, stop, start and remove a server on this machine from the desktop app (macOS)
just desktop-check     # native Tauri desktop build, Clippy, and tests (requires desktop SDK)

# Direct ecosystem commands:
cargo clippy --all-targets
cargo nextest run --no-pager
cargo test --doc
bun run lint
bun run lint:type-aware
bun run --cwd packages/api-client test
bun run --cwd apps/web test
bun run --cwd apps/web build
```

#### Engineering and dependency policy

- **Rust lints**: Shared defaults live in `[workspace.lints]` in [Cargo.toml](Cargo.toml) (`unsafe_code = "forbid"`, `clippy::all` + tuned `clippy::pedantic`, targeted restriction/async lints, and Cargo `missing_lints_inheritance` + `unused_dependencies`). Every workspace member inherits them with `[lints] workspace = true`. Test targets allow `unwrap`/`expect`/`panic`/`dbg`/`print` via [clippy.toml](clippy.toml); narrow production or helper exceptions use `#[expect(..., reason = "...")]`.
- **Dependencies**: [.cargo/config.toml](.cargo/config.toml) sets `registry.global-min-publish-age = "3 days"` for ordinary new Cargo resolutions, and [deny.toml](deny.toml) rejects known advisories, yanked crates, wildcard versions, and unapproved licenses or sources. Document any narrow exception (including urgent security fixes) with a reason and review date (`YYYY-MM-DD`).
- **Frontend**: [tsconfig.base.json](tsconfig.base.json) enables `strict`, `noUncheckedIndexedAccess`, and `exactOptionalPropertyTypes` using the pinned workspace TypeScript. [.oxfmtrc.json](.oxfmtrc.json) and [.oxlintrc.json](.oxlintrc.json) enforce formatting, React Hook rules, and type-aware promise safety across `apps/web`, `packages/*`, and `scripts/`.

### Build the files of a release

```sh
just release-files
```

This builds what a release would publish into `target/release-files/out`, for Linux on x86-64 and ARM and for a Mac with Apple silicon. It needs Docker, and a Mac for all three. On Linux it builds the package for that processor. Nothing is published or sent anywhere.

- **`snowblocks-VERSION-SYSTEM.tar.gz`**: the command line. On Linux it is one file that needs nothing of the system.
- **`snowblocks-server-VERSION-SYSTEM.tar.gz`**: the server, the web app, the command line, PostgreSQL and Caddy. It needs glibc 2.36, as in Debian 12 and Ubuntu 24.04, or macOS 15.
- **`versions.json`** and its signature **`versions.json.minisig`**: the checksum of every file. Programs take a file only if it is in a list signed with the key they have built in, and never go back to an older version. See [crates/release](crates/release/src/lib.rs).
- **`snowblocks-app-VERSION-macos-arm64.tar.gz`**: the desktop app for a Mac. Only a Mac can build it. Apple has not checked it.
- **`install.sh`**: installs the command line for the user who runs it, without administrator rights.
- **`compose.yaml`**: runs the server with Docker Compose. The images it uses for x86-64 and ARM are in `target/release-files/images`, each as a file for `docker load`. They have the same server and web app as the package.

[pins.ts](scripts/release/pins.ts) fixes the versions of PostgreSQL and Caddy by checksum. The build stops when something in a package has no license text, needs a newer system or names a folder of your computer.

Without `SNOWBLOCKS_RELEASE_KEY`, programs trust a [key for tests](scripts/release/sign.ts) that everybody has, so these files must never be published. `just check-publishable` says so. `just test-release` installs and runs the packages on clean Debian and Ubuntu servers in containers, sets up a server there and restarts it, does the same with Docker Compose in a Docker of its own, and installs the command line on a Mac in a folder of its own. Name a machine to try only that one, such as `just test-release debian-12`.

[Make a release](docs/release.md) says how a tag becomes a release and what to do when that stops halfway.

### Continuous integration (GitHub Actions)

Everything except a release runs on standard GitHub-hosted runners with read-only permissions (`contents: read`), no secrets and no deployment environments. All third-party actions are pinned to full commit SHAs. `just check-ci` checks this for every workflow:

- **PR verification** ([.github/workflows/ci.yml](.github/workflows/ci.yml)):
  - Skips ordinary branch pushes and draft PR updates (draft runs consume zero hosted runner time, and a skipped draft run never satisfies verification).
  - Triggers on `opened`, `reopened`, `ready_for_review`, and `synchronize` for non-draft PRs, canceling superseded runs for the same PR (`cancel-in-progress: true`).
  - These jobs run side by side on Ubuntu, and all must pass before a merge.
  - **`verify-linux`**: runs `just verify` on a clean runner without desktop SDKs, and asks for [a sentence for users](releases/next/README.md) if the change reaches them.
  - **`journeys-linux`**: runs `just check-queries`, `just test-database`, `just test-snowblocks`, `just test-remote`, `just test-browser` and the key browser journeys: signing in, inviting and joining, live changes, keeping companies apart and coming back after a restart. All journeys run with `just test-all` before a pull request is ready.
  - **`release-linux`**: runs `just test-release` on x86-64 and on ARM.
- **Desktop check** ([.github/workflows/desktop.yml](.github/workflows/desktop.yml)): runs `just desktop-check` on `macos-latest` after a merge to `main` that changes the desktop app or something it is built from. A pull request does not wait for it.
- **Trusted dependency cache refresh** ([.github/workflows/cache-refresh.yml](.github/workflows/cache-refresh.yml)):
  - Runs only on pushes to `main` when Rust/Cargo, toolchain, or Mise inputs change, avoiding full CI reruns on every merge.
  - Warms Cargo registry/git dependencies (`cargo fetch --locked` via `Swatinem/rust-cache` with `cache-targets: "false"` and `cache-bin: "false"` — never `target/` build trees) and Mise tools on `ubuntu-latest` and `macos-latest`. PR jobs restore from this trusted `main` cache read-only (`save-if: "false"`, `cache_save: false`).
- **Release** ([.github/workflows/release.yml](.github/workflows/release.yml)): builds, tries, signs and publishes a version when somebody pushes its tag. Started by hand, it rehearses that without publishing. It is the only workflow with secrets, one job each, in environments that no pull request reaches. See [Make a release](docs/release.md).
- **New versions** ([.github/workflows/notice.yml](.github/workflows/notice.yml)): fails once a day while PostgreSQL 17 or Caddy has a newer version than our packages, or one of our crates has a known hole.

To reproduce the Linux checks locally, install the PostgreSQL tools and run the portable suite and the browser suites. This runs every journey, and [ci.yml](.github/workflows/ci.yml) names the key ones. On Linux, add `--with-deps` to the install command if the browser system libraries are missing.

```sh
just verify
just check-queries
just test-database
just test-snowblocks
bun run --cwd apps/web playwright install --only-shell chromium
just test-instance-browser
just test-remote
just test-browser
```

For desktop changes, also run `just desktop-check` with the native prerequisites installed.

## Repository layout

Snowblocks uses a virtual Cargo workspace ([Cargo.toml](Cargo.toml), Rust 2024, resolver 3) and a Bun workspace ([package.json](package.json)) in one repository:

- `apps/server` — standalone Rust HTTP server (`snowblocks-server`) and OpenAPI exporter (`export-openapi`). Each feature has a folder in `apps/server/src` with its routes in `http.rs`. `platform` holds what every feature needs and uses none of them.
- `apps/cli` — the commands of `snowblocks` as a library, and the program for people and their agents. It takes the operations from `packages/api-client/openapi.json`.
- `apps/cli-dev` — our program with the same commands, for development (`snowblocks-dev`). Only this one uses `apps/server`.
- `apps/web` — shared React 19 + Vite browser SPA (TanStack Router file routes, TanStack Query, Tailwind CSS v4, shadcn/ui with Base UI, Lucide).
- `apps/desktop` — thin Tauri desktop host (`snowblocks-desktop`) bundling `apps/web/dist`. Portable checks verify its manifest and lockfile without compiling the native target.
- `packages/api-client` — OpenAPI contract and shared typed TypeScript client (`@snowblocks/api-client`).
- `crates/actions` — what a person or their agent can do in Snowblocks, each action described once for the command line and the server.
- `crates/local` — shared Rust listener settings, loopback validation and tracing configuration.
- `crates/release` — gets the files of a release and refuses what we did not sign.
- `crates/setup` — sets up a server, looks after it and removes it: what to look at first, the steps, and what differs between systems.
- `blocks/<name>/core` and `blocks/<name>/web` *(added with each native block)* — each future native block keeps its Rust crate (`core`) and React/TypeScript package (`web`) together as sibling packages, independent of sibling block implementations. Add Cargo and Bun workspace members when the first matching package is created.

## Research

[Market landscape](research/001-market-landscape/README.md) compares how existing products handle work across apps, agents and machines. [All studies](research/README.md)

## License

Snowblocks is licensed under the GNU Affero General Public License, version 3 only (`AGPL-3.0-only`). You can use, modify and redistribute Snowblocks under its terms; if you run a modified version for users over a network, you must make its corresponding source available under the same license. See [LICENSE](LICENSE) for the full text. Any separate third-party material remains under its own license and notices.

```text
Snowblocks — AI workspace for solo founders, small teams and GTM engineers
Copyright (C) 2026 Artheon
SPDX-License-Identifier: AGPL-3.0-only

This program is free software: you can redistribute it and/or modify
it under the terms of the GNU Affero General Public License as published
by the Free Software Foundation, version 3 of the License.

This program is distributed in the hope that it will be useful,
but WITHOUT ANY WARRANTY; without even the implied warranty of
MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
GNU Affero General Public License for more details.

You should have received a copy of the GNU Affero General Public License
along with this program.  If not, see <https://www.gnu.org/licenses/>.
```
