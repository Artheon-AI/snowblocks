# How `snowblocks setup` installs and runs a server

Checked 25 December 2026. Marks: **[documented]** official docs, **[source]** read in source, scripts or release files, **[inferred]** my reasoning or recommendation. Section "Tried" says what was run. `snowblocks setup` does not exist yet.

Starting points, not re-examined: a server is open to others from the start over HTTPS, a personal machine stays local and the app offers no tunnel, setup ends in a one-time link for the first account, backup is out of scope.

## Recommendation [inferred]

1. **Native install.** Setup downloads a version-matched server package with its own PostgreSQL and Caddy, and runs them as system services. No Docker, no distro packages.
2. **One question:** where will people open it. A public IP, a Tailscale name, your own proxy, or only this machine.
3. **Updates** take a local database dump right before migrating, and go back automatically only if nobody could have written since.
4. **Docker Compose later**, as a second documented way. Evidence that many self-hosters will want it is strong (section 3).

## 1. PostgreSQL

Snowblocks connects only through a private Unix socket, as user and database `snowblocks` ([db.rs](../../apps/server/src/platform/db.rs)) [source]. It uses a PostgreSQL 17 time limit and falls back on 16 ([turn.rs](../../apps/server/src/platform/turn.rs)) [source]. PostgreSQL 17 gets fixes until November 2029, and minor releases only replace binaries ([versioning](https://www.postgresql.org/support/versioning/)) [documented].

### The four ways

| Way | Works today | Who patches | Main problem |
| --- | --- | --- | --- |
| a. Our own private PostgreSQL | yes, as development does | we do, by releasing | we own packaging and security releases |
| b. Distro or Homebrew package | yes | the system, if set to | versions differ per system, setup edits shared state |
| c. Docker Compose | yes, with a shared socket volume [inferred] | we pin, the user pulls | needs Docker; poor on a Mac |
| d. External database by URL | **no**: socket only, TLS off [source] | the provider | code change; not a zero-config default |

### Prebuilt binaries

| Source | Platforms | Has `pg_dump` and `pg_upgrade` | Notes |
| --- | --- | --- | --- |
| [theseus-rs/postgresql-binaries](https://github.com/theseus-rs/postgresql-binaries) | Linux glibc and musl, macOS, Windows; arm64 and x86-64 [documented] | yes [source] | 17.12 out [12 Nov](https://github.com/theseus-rs/postgresql-binaries/releases/tag/17.12.0). One main maintainer, "not a vendor support contract" ([policy](https://github.com/theseus-rs/postgresql-binaries/blob/main/docs/support-policy.md)) |
| [zonky](https://github.com/zonkyio/embedded-postgres-binaries) | Linux, Alpine, macOS, Windows | **no**: only `initdb`, `pg_ctl`, `postgres` ([jar](https://repo1.maven.org/maven2/io/zonky/test/postgres/embedded-postgres-binaries-linux-amd64/17.12.0/), listed) [source] | "intended for testing purposes" [documented]; macOS builds repacked from EDB ([script](https://github.com/zonkyio/embedded-postgres-binaries/blob/master/scripts/repack-postgres.sh)) [source] |
| [postgresql_embedded](https://github.com/theseus-rs/postgresql-embedded) (Rust crate) | uses theseus | as theseus | downloads or bundles, checks SHA-256, password sign-in by default [source]. We need neither: drive `initdb` and run `postgres` as a service [inferred] |
| Build our own from source | what we build | yes | full control, full burden [inferred] |

About theseus, which I would use:

- **Old Linux fails.** GNU builds need glibc 2.36 ([policy](https://github.com/theseus-rs/postgresql-binaries/blob/main/docs/support-policy.md)) [documented]. That means Debian 12+ or Ubuntu 24.04+, not Ubuntu 22.04, Debian 11 or RHEL 9 [inferred].
- **macOS is signed ad hoc only** ([bundle-runtime.sh](https://github.com/theseus-rs/postgresql-binaries/blob/main/scripts/bundle-runtime.sh)) [source]. Apple notarisation needs Developer ID and hardened runtime for every executable ([Apple](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution)) [documented]. Re-sign in our release pipeline [inferred].
- **Size:** Linux x86-64 40 MB download, 114 MB unpacked. macOS arm64 90 MB and 264 MB, of which 152 MB is LLVM, which we could strip [source: archives listed].
- Licence: [PostgreSQL Licence](https://opensource.org/licenses/postgresql). Releases carry checksums, provenance and SBOMs [source]. Pin by SHA-256 and mirror them in our releases [inferred].
- **Major upgrades** are ours: ship old and new binaries in one release and run [pg_upgrade or dump and restore](https://www.postgresql.org/docs/17/upgrading.html) [inferred]. `--locale=C`, as development uses, avoids indexes breaking when the system's sorting rules change [inferred].

### Distro and Homebrew

- Default versions: Debian 12 has [15](https://api.ftp-master.debian.org/madison?package=postgresql-15+postgresql-17&text=on), Debian 13 has 17, Ubuntu 24.04 has [16](https://packages.ubuntu.com/noble/postgresql), Ubuntu 26.04 has [18](https://packages.ubuntu.com/resolute/postgresql) [documented]. For 17 everywhere, setup would add the [PGDG repository](https://wiki.postgresql.org/wiki/Apt).
- Homebrew's [postgresql@17](https://formulae.brew.sh/formula/postgresql@17) is keg-only [documented]. `brew services` starts at login unless run with `sudo`, then as root ([manual](https://docs.brew.sh/Manpage)) [documented], and PostgreSQL will not run as root. Homebrew has [stopped building Intel bottles](https://docs.brew.sh/Support-Tiers) [documented].

### Who does what

| Product | Install | Database, and what they say about production |
| --- | --- | --- |
| [GitLab package](https://docs.gitlab.com/omnibus/settings/database/) | native package | **bundled, the normal production setup**; upgrades it across majors; external allowed [documented] |
| [Coder](https://coder.com/docs/admin/setup) | script, packages | built-in, downloaded from Maven, unless a URL is set. New installs get 18; **old ones stay on end-of-life 13** [documented]. Its [production section](https://coder.com/docs/install) points to Kubernetes and an external database |
| [Paperclip](https://github.com/paperclipai/paperclip#readme) | `npx` | embedded by default; "For production, point it at your own Postgres" [documented] |
| [Immich](https://docs.immich.app/install/requirements) | Compose | own container; external is [not officially recommended](https://docs.immich.app/administration/postgres-standalone) [documented] |
| [Coolify](https://coolify.io/docs/get-started/installation), [Dokploy](https://docs.dokploy.com/docs/core/installation) | script that installs Docker | PostgreSQL in a container they manage [source] |
| [n8n](https://get.n8n.io) | one-line Compose script, others | the one-liner is "meant to try n8n locally"; production needs PostgreSQL and TLS [source] |
| [Multica](https://github.com/multica-ai/multica/blob/main/SELF_HOSTING.md), [Supabase](https://supabase.com/docs/guides/self-hosting), [Plausible](https://github.com/plausible/community-edition), [Twenty](https://github.com/twentyhq/twenty/blob/main/packages/twenty-docker/scripts/install.sh) | Compose | database in the stack [documented] |
| [Outline](https://docs.getoutline.com/s/hosting/) | Docker recommended | you set `DATABASE_URL` [documented] |
| [Windmill](https://www.windmill.dev/docs/advanced/self_host) | Compose, Helm | included for small setups; external advised for large cloud ones [documented] |
| [Mattermost](https://docs.mattermost.com/deployment-guide/server/deploy-linux.html) | APT package or archive | native; [Docker on macOS "for testing and development purposes only"](https://docs.mattermost.com/deployment-guide/server/deploy-containers.html) [documented] |
| [OpenClaw](https://docs.openclaw.ai/install), [Hermes](https://github.com/NousResearch/hermes-agent/blob/main/scripts/install.sh) | native scripts | PostgreSQL is not required to install them [inferred] |

**Is a built-in PostgreSQL production-ready?** It depends on what the vendor takes over. GitLab upgrades and dumps it, and ships it as normal. Coder and Paperclip offer it as the easy start and send serious users elsewhere. Coder shows why: an update does not move an old built-in database off 13. It is the same PostgreSQL; what is missing is someone doing upgrades, copies and tuning [inferred]. Call ours production-ready only if setup and `server update` do minor upgrades, have a major-upgrade path, and dump before migrating.

## 2. The native layout [inferred unless marked]

| | Linux server | Mac server (mini) | Laptop (desktop app) |
| --- | --- | --- | --- |
| Services | systemd system units: database, server, Caddy | three **LaunchDaemons** | two LaunchAgents, or `systemd --user` |
| Runs as | users `snowblocks`, `snowblocks-db`, `snowblocks-caddy` | hidden service account | the person |
| Programs, root-owned | `/opt/snowblocks/versions/<v>/` | `/Library/Application Support/Snowblocks/versions/<v>/` | the app's support folder, owned by the person |
| Data | `/var/lib/snowblocks/{postgres,caddy,pre-update}` | `.../Snowblocks/data/` | `.../Snowblocks/data/` |
| Settings | `/etc/snowblocks/` | `.../Snowblocks/etc/` | same folder |
| Socket | `/run/snowblocks/` mode 0750, peer sign-in with a user map | a private folder under `/var/run` | a short private path |
| Network | Caddy on 80/443, server on loopback | same | loopback only, no Caddy |
| Root | once, for setup and updates | once, `sudo` | never |

**Two things the server needs first:**

- It tries the database **once**. If PostgreSQL is not up yet it stays unusable until restarted ([db.rs](../../apps/server/src/platform/db.rs) `Database::start`) [source]. launchd has no start ordering, so the server must retry, or exit so it is restarted.
- The first-account secret today is a code in a file that works for 10 minutes ([setup.rs](../../apps/server/src/accounts/setup.rs)) [source]. The one-time link has to be built.

**systemd hardening** ([options](https://www.freedesktop.org/software/systemd/man/latest/systemd.exec.html), not tested): `NoNewPrivileges`, `ProtectSystem=strict`, `ProtectHome`, `PrivateTmp`, `PrivateDevices`, `StateDirectory`, `RuntimeDirectory`, `UMask=0077`, `SystemCallFilter=@system-service`, empty capabilities. PostgreSQL: `RestrictAddressFamilies=AF_UNIX`, `listen_addresses=''`. Server: `IPAddressDeny=any` with `IPAddressAllow=localhost`. Caddy: only `CAP_NET_BIND_SERVICE`.

**Caddy: bundle it.** We need 2.11.1 or newer ([README](https://github.com/Artheon-AI/snowblocks/blob/a31701df/README.md#open-an-instance-from-a-phone)). Debian 12 and 13 ship [2.6.2](https://api.ftp-master.debian.org/madison?package=caddy&text=on) (only Debian 13 backports has 2.11), as do Ubuntu [24.04](https://packages.ubuntu.com/noble/caddy) and [26.04](https://packages.ubuntu.com/resolute/caddy) [documented]. It is about 18 MB compressed ([releases](https://github.com/caddyserver/caddy/releases/latest)) and Apache-2.0. We then ship its security fixes. Keep its certificate folder across reinstalls ([rate limits](https://letsencrypt.org/docs/rate-limits/)).

**Mac mini without anyone logging in:**

- LaunchDaemons start at boot, LaunchAgents at login ([Apple](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPSystemStartup/Chapters/CreatingLaunchdJobs.html)) [documented]. Daemons need no [local network permission](https://developer.apple.com/documentation/technotes/tn3179-understanding-local-network-privacy) [documented].
- With FileVault on, the disk stays locked after a restart. Apple silicon on macOS 26+ can be [unlocked over SSH](https://support.apple.com/guide/security/managing-filevault-sec8447f5049/web) [documented]; otherwise someone has to be there. [Automatic login is unavailable](https://support.apple.com/en-us/102316) with FileVault on [documented].
- Setup should check sleep and restart after power loss, and offer `pmset -a sleep 0 autorestart 1` (`man pmset`) [documented].

**Disk and RAM:** not measured. Suggest refusing under 1 GB RAM or 5 GB free disk, and warning under 2 GB [inferred]. For scale, Coolify asks [2 GB and 10 GB](https://coolify.io/docs/get-started/installation), Immich [6 GB](https://docs.immich.app/install/requirements) [documented].

**Root:** the installer script puts only the CLI in the user's folder. `setup` asks for `sudo` after showing its plan. Root services and the updater run only root-owned files, never a user-writable CLI or a Homebrew file.

**Uninstall:** `snowblocks server uninstall` removes services, programs, users and only the Tailscale entry that setup made. It **keeps data** unless `--delete-data` with `--confirm <name>`.

## 3. Native, Compose, or both

| Evidence for Compose | Evidence for native |
| --- | --- |
| 97% run containers; 72% prefer them, 4% prefer bare metal ([selfh.st 2026](https://selfh.st/survey/2026-results/), 6,221 answers) [documented] | That survey is mostly personal homelabs (5,243 personal, 17 enterprise only), not small companies |
| Most products above ship Compose | Docker Desktop [starts at sign-in, off by default](https://docs.docker.com/desktop/settings-and-maintenance/settings/), so a restarted Mac mini serves nothing until login [inferred] |
| Familiar updates: [`docker compose pull && up -d`](https://docs.immich.app/install/upgrading) | Docker Desktop needs a [paid plan](https://docs.docker.com/subscription/desktop-license/) from 250 employees or $10M revenue; [OrbStack](https://docs.orbstack.dev/licensing) needs one for business use [documented] |
| Isolation, and fits NAS and Proxmox hosts | Immich [strongly discourages](https://docs.immich.app/install/requirements) non-Linux; Mattermost calls Mac Docker testing only [documented] |
| | On a VPS, published Docker ports [bypass ufw](https://docs.docker.com/engine/network/packet-filtering-firewalls/) [documented] |
| | The desktop app cannot ask a founder to install Docker [inferred] |

The laptop needs the native path anyway, so **native first** costs one installer, Compose first costs two. Compose needs images we do not build yet, and its own traps: a new major of the official PostgreSQL image [cannot read the old data](https://github.com/windmill-labs/windmill/blob/main/docker-compose.yml) [source]. The survey's macOS share is 6% and Linux 83%, so the Linux answer matters most [documented].

## 4. Reach

How others handle "no public IP": [Dokploy](https://dokploy.com/install.sh) also prints the private address for the same network, over plain `http://` [source]; [Coder](https://github.com/coder/coder/blob/main/cli/server.go) opens a tunnel of its own [source]; [Paperclip](https://github.com/paperclipai/paperclip/blob/master/doc/DEPLOYMENT-MODES.md) asks loopback, LAN or tailnet [documented]; [OpenClaw](https://docs.openclaw.ai/gateway/tailscale) offers `tailscale serve` [documented]; [n8n](https://get.n8n.io) stays on localhost [source].

| Situation | Offer | Setup does |
| --- | --- | --- |
| Public VPS | `https://<ip>` | bundled Caddy, [IP certificate](../../docs/adr/0007-addresses.md) |
| Home behind a router, ports forwarded | same | the certificate arriving is the outside test |
| Behind NAT, Tailscale present | `https://<machine>.<tailnet>.ts.net` | `tailscale serve --bg <port>`, no Caddy |
| Behind NAT, no Tailscale | install it, a proxy, or local | say so, never fall back to HTTP |
| LAN only | not supported as such | a trusted certificate needs a public name or an own authority on every device [inferred] |
| Existing proxy, or [Cloudflare tunnel](https://developers.cloudflare.com/tunnel/) with own domain | the URL they give | loopback only, print the proxy snippet |
| Cloudflare quick tunnel | not offered | [for testing, no SSE](https://developers.cloudflare.com/tunnel/get-started/quick-tunnels/) |
| Laptop | this machine only | no question asked |

**Tailscale fits well.** Serve keeps the Host header and sets `X-Forwarded-For` ([serve.go](https://github.com/tailscale/tailscale/blob/main/ipn/ipnlocal/serve.go)) [source], which is what Snowblocks needs. Caveats:

- MagicDNS and HTTPS certificates must be on; the machine name goes into a [public certificate log](https://tailscale.com/docs/how-to/set-up-https-certificates) [documented].
- **On a Mac, neither the App Store nor the Standalone app runs before login.** Only the command-line `tailscaled` does, which Tailscale recommends for experienced administrators ([variants](https://tailscale.com/docs/concepts/macos-variants)) [documented]. So a restarted Mac mini can have Snowblocks running and unreachable.
- Keys expire after [180 days by default](https://tailscale.com/docs/features/access-control/key-expiry). Tell the person to turn expiry off for the server [documented].
- Every phone and laptop needs Tailscale. The free plan is [for non-commercial use](https://tailscale.com/pricing) [documented].
- If 443 already serves something, use `--https=8443` and never replace a route [inferred].

**Detect, then ask once** [inferred]:

1. Detect, changing nothing: OS, architecture, glibc, existing install, who holds 80/443, `tailscale status --json` (`DNSName`, `CertDomains`), public addresses on the interfaces. Cloud machines often hide the public IP, so ask an outside service only after saying which. Coolify and Dokploy ask `ifconfig.io` silently [source].
2. Ask: "Where will people open this Snowblocks?" with the found choice preselected.
3. Show the plan and ask to go on.

## 5. Setup experience

| Example | Worth copying |
| --- | --- |
| [Tailscale `up`](https://tailscale.com/kb/1241/tailscale-up) | prints a link, waits, says "Success" [source] |
| [Coolify](https://cdn.coollabs.io/coolify/install.sh) | one command, admin can be preset by environment; registration closes after [10 minutes](https://coolify.io/docs/get-started/installation) |
| [n8n one-liner](https://get.n8n.io) | a re-run leaves an install untouched; `--upgrade`, `--no-start`; pins versions; `main` on the last line so a cut download runs nothing [source] |
| [Dokploy](https://dokploy.com/install.sh) | checks root and ports before changing anything, and names the fix [source] |
| [ONCE](https://github.com/basecamp/once) | installs a service, then opens a terminal dashboard; `ONCE_INTERACTIVE=false` for scripts [documented] |

**Steps** [inferred]: detect, one question, confirm, download and verify, `initdb`, install services, wait for `/api/readiness`, wait for the certificate, print the link, wait and say "Account created".

**Flags:** `--address public|tailscale|local|<https URL>`, `--yes`, `--json`, `--version`, `--from <file>` for offline. No password flag. Without a terminal, never prompt: fail and name the missing flag ([clig.dev](https://clig.dev/)).

**Failure and re-run:**

- Each step is safe to repeat. A re-run shows the state, repairs services, and gives a new link if unclaimed. It never runs `initdb` over existing data and never updates.
- Build into a temporary folder and rename. Keep a log and print its path.
- Never retry certificates in a loop: Let's Encrypt allows [5 failed checks an hour](https://letsencrypt.org/docs/rate-limits/) [documented]. Name the likely cause, such as the provider's firewall. Never fall back to public HTTP.
- Never stop another program on 80/443. Offer the own-proxy shape.

**Claiming the first account:** `https://<address>/setup#t=<128-bit>`. The fragment is not sent on fetch, the page does nothing until a button posts it, single use, 30 minutes. A new link needs shell access. Once an administrator exists, setup is closed. This matters because certificate logs tell scanners about new servers within minutes ([example](https://www.feistyduck.com/newsletter/issue_89_certificate_transparency_data_is_used_to_compromise_wordpress_before_installation), secondary).

## 6. Updates

| Product | Update | Safety and going back |
| --- | --- | --- |
| [GitLab package](https://docs.gitlab.com/update/package/) | package manager | dumps the database first by default; [rollback needs that copy](https://docs.gitlab.com/update/package/downgrade/) [documented] |
| [Coolify](https://coolify.io/docs/core/instance-management/update) | button or daily automatic | copy first only if backups are configured; [downgrade leaves the schema](https://coolify.io/docs/core/instance-management/downgrade) [documented] |
| [Immich](https://docs.immich.app/install/upgrading) | pull and restart | downgrade not supported [documented] |
| [OpenClaw](https://docs.openclaw.ai/cli/update/repair-and-recovery) | `openclaw update` | restores automatically **only if nothing was written since**; large PostgreSQL stores have no data rollback [documented] |
| [ONCE](https://github.com/basecamp/once/blob/main/internal/background/runner.go) | background service updates itself and apps | copies are a separate option [source] |

**Rollback reality:** migrations only go forward, and an older server refuses a newer database ([migrate.rs](../../apps/server/src/platform/migrate.rs)) [source]. Going back means restoring a copy, and after use that means the [restore steps](../../docs/restore.md) and lost work.

**Proportionate safety** [inferred]:

1. Check free space. Download and verify the new version beside the old one.
2. Stop the server. PostgreSQL stays up.
3. `pg_dump -Fc` with the new binaries to `pre-update/`, readable only by root (it holds password hashes and sessions). Check it with `pg_restore --list`.
4. Migrate and check readiness **out of the proxy's reach**: a new `--migrate` command, or the existing `--ephemeral` port ([main.rs](../../apps/server/src/main.rs)) [source].
5. If that fails, restore into a fresh database, keep the old version, start it. Nothing can be lost.
6. If it works, switch and start. From now on never restore automatically.
7. Keep the last two dumps for 14 days. This is **not a backup**: same disk, no schedule, no screen. Say so.

**Who replaces the server:** not the server itself. `sudo snowblocks server update` does it. A later button writes a request that a small root job picks up (a systemd path unit; on macOS `QueueDirectories`, since `man launchd.plist` discourages `WatchPaths`). It accepts no address, version or command from the app, and installs only signed releases. No unattended updates unless the owner turns them on. Bundled PostgreSQL and Caddy fixes arrive **only through our releases**, so we need a fast patch release process.

## 7. Whole options

| Option | What it is | For | Against |
| --- | --- | --- | --- |
| **A. Native, bundled** | own PostgreSQL and Caddy, system services | one way on VPS, Mac and laptop; no prerequisites; exact versions | we ship two other projects' security fixes; glibc 2.36+; most work |
| B. Native, system packages | distro or Homebrew PostgreSQL, Caddy repository | smaller; the system patches | many combinations; Caddy too old in distros; touches shared services; bad for the desktop app |
| C. Compose only | three containers, CLI drives them | least build work on Linux; familiar | Docker required; weak on Mac; useless for the laptop, which needs A or B anyway |
| D. A and Compose at once | both supported | serves both crowds | two install, update and test paths before any users |

**Choose A.** Publish a Compose file when users ask, without setup managing it. Add an external database URL when a real user needs it.

### Strongest evidence against A

- Self-hosters mostly expect containers (section 3).
- Coder's and Paperclip's built-in databases are the easy start, not their production advice, and Coder left installs on 13.
- We would depend on a mostly one-person binary project for the part that holds all data, unless we build it ourselves.
- Every PostgreSQL or Caddy security fix waits for our release.

## Open decisions

1. Is Debian 12 / Ubuntu 24.04 an acceptable floor, or do we build PostgreSQL ourselves?
2. Does "open to others" include a tailnet-only server? A Mac mini behind NAT has no public IP.
3. For Mac minis on Tailscale: document the app's limit, require `tailscaled`, or accept automatic login without FileVault?
4. Is the pre-update dump allowed now, separate from any backup feature?
5. Do we promise "production-ready" for the bundled database, with the major-upgrade duty that brings?

## Tried on 25 December

With the theseus builds of PostgreSQL 17.12 for arm64:

- **They start** on macOS 27 and on clean Debian 12 and 13 and Ubuntu 24.04 and 26.04 containers. `pg_dump` works on each.
- **They do not start** on Ubuntu 22.04 and Rocky Linux 9: `GLIBC_2.36 not found`.
- **Snowblocks runs on it** on macOS over the private socket. Migrations ran, and a dump restored into a second database held the same installation. The server used about 20 MB of memory and PostgreSQL about 110 MB, with shared memory counted more than once.
- **Peer sign-in needs a user map** in `pg_ident.conf` when the system user is not called `snowblocks`.
- **The wrong start order is a real fault.** With PostgreSQL one second late, the server stayed at `needs_attention` until it was restarted.

On a rented x86-64 server with Debian 13, removed after the trial:

- **It runs as system services.** PostgreSQL, Snowblocks and Caddy each had a unit, and PostgreSQL and Snowblocks a system user of their own. Another system user was refused at the socket. The released server needs glibc 2.34, so PostgreSQL decides the oldest system.
- **Caddy got trusted certificates** for the bare IP address, with the `shortlived` profile that lasts under seven days, and for a hostname, both within seconds.
- **A restart of the machine leaves Snowblocks broken.** Everything started by itself. PostgreSQL took a quarter of a second longer than Snowblocks, although its unit was ordered first, and Snowblocks stayed at `needs_attention` until it was restarted by hand.

Not tried: Tailscale, launchd, Docker Compose, a new domain on a running server and updates.

## Not verified

- Not run: the Compose socket volume, hardening, launchd layout, Serve with Snowblocks, or the update steps.
- Memory use, and unpacked size of the whole install.
- That ad-hoc or re-signed binaries downloaded by our own program run without Gatekeeper prompts on macOS 26 and 27.
- That a non-root Caddy can take ports 80 and 443 on macOS.
- musl and arm64 Linux archives, and PostgreSQL 18 with Snowblocks.
- No study of what small companies, as opposed to homelab users, prefer.
- Vendor claims about "production" are from the linked pages only; silence on a page is not approval.

Contradiction to settle: the [README](https://github.com/Artheon-AI/snowblocks/blob/a31701df/README.md#open-an-instance-from-a-phone) says any phone-trusted HTTPS proxy works, including a private network, while "a server is open from the start at a public IP" leaves no place for a machine without one.
