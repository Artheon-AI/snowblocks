# Old versions, security fixes and automatic updates

Checked 25 December 2026. Nothing was installed or attacked. Builds on [releases.md](releases.md), sections 4 and 5.

The question: after we fix a security problem, can someone still use it through an older version that keeps working? And should updates in self-hosted software be automatic or forced?

Marks: **[documented]** by the vendor or a standard, **[source]** read in code, **[inferred]** my judgement.

## Short answer

- **An attacker with an old or modified app gains nothing against a fixed server**, on one condition: the fix holds for every request, whatever level the sender claims **[inferred]**. An attacker needs no app at all and can send requests by hand.
- **The condition is where the worry is justified.** A server that keeps an insecure old way working for old apps keeps the hole open for everyone. [OWASP](https://api-security.owasp.org/editions/2023/en/0xa9-improper-inventory-management) lists old API versions left running as a top API risk **[documented]**.
- **The larger risk is a server nobody updates.** New apps keep working with it, so nobody notices. No rule about apps fixes that.
- **A hole in our own app** stays on machines that do not update. A floor moves honest stragglers, and only on servers that were updated themselves.
- **Updates:** keep the level design. Offer automatic server updates that act when there is a security fix, on by default for new installs once restoring is automatic and tested. Until then, notify.

## What the code does today

- The server says its API level and the oldest client level. CLI and desktop compare **on their own side** ([levels.rs](../../crates/local/src/levels.rs), [host.rs](../../apps/desktop/src/host.rs)) **[source]**.
- The server itself refuses only old **browser pages**, those with an `Origin` header ([request.rs](../../apps/server/src/platform/request.rs)) **[source]**. A CLI or script is never refused for its age. This is as [ADR 6](../../docs/adr/0006-command-line.md) says: levels stop no attacker.
- `levels.rs` advises keeping the old way working "for a while if you can". Security fixes need to be excluded from that advice **[inferred]**.

## Threats

| Case | What a version block or forced update does | What stops it | Real case |
| --- | --- | --- | --- |
| Hole in the server | Blocking apps: nothing. Updating the server: everything | Update the server. Meanwhile, keep it off the internet | Home Assistant [pushed a fix](https://home-assistant.io/blog/2023/03/08/supervisor-security-disclosure) for an authentication bypass through its self-updating Supervisor **[documented]** |
| Hole in our app | A floor makes old honest apps update before going on, on updated servers only | The app's updater, then the floor | [Nextcloud Desktop before 3.1.3](https://nvd.nist.gov/vuln/detail/CVE-2021-22879): a malicious server could run commands **[documented]** |
| Attacker with an old or modified app, fixed server | Nothing. The level is only a claim; [Vaultwarden](https://github.com/dani-garcia/vaultwarden/blob/main/src/api/core/mod.rs) reports a fixed version so that apps behave **[source]** | Server checks on every request. No insecure path kept for compatibility | [OWASP API9](https://api-security.owasp.org/editions/2023/en/0xa9-improper-inventory-management) **[documented]** |
| Downgrade or hijack of an updater | A floor does not help; the updater runs before it | Signatures, a signed version, never going down, expiring metadata ([TUF](https://theupdateframework.github.io/specification/latest/)) **[documented]** | Notepad++ update traffic was [redirected](https://notepad-plus-plus.org/news/hijacked-incident-info-update/); signed manifests followed **[documented]** |
| Old unpatched server on the internet | Nothing on the app side, unless apps refuse to connect | Automatic updates, or not being reachable | See below |
| Malicious server, new app | Nothing. It can claim any level | The app's own limits | The Nextcloud case above |
| Old honest server, new app | The app's floor locks its people out and leaves the hole | The server warns its own administrator and members | Zulip [nags](https://zulip.readthedocs.io/en/latest/overview/release-lifecycle.html) admins, then everyone **[documented]** |

**Unpatched servers, the common way in**

- GitLab password reset takeover: [5,379 exposed servers](https://www.securityweek.com/thousands-of-gitlab-instances-unpatched-against-critical-password-reset-bug/) after the patch, still [about 1,400](https://www.securityweek.com/1400-gitlab-servers-impacted-by-exploited-vulnerability/amp/) months later **[documented]** by Shadowserver.
- Confluence was [exploited before and after](https://www.cisa.gov/news-events/cybersecurity-advisories/aa23-289a) the patch; Exchange [ProxyShell](https://www.cisa.gov/news-events/cybersecurity-advisories/aa23-215a) likewise. n8n joined CISA's exploited list [months after its fix](https://www.theregister.com/2026/03/12/cisa_n8n_rce/) **[documented]**.
- LastPass was entered through an engineer's home Plex that was [never updated](https://securityaffairs.com/143129/hacking/lastpass-hack-unpatched-plex.html), years after the fix (press reports, with Plex's statement).
- Plex in 2025 [cut shared users off](https://forums.plex.tv/t/plex-media-server-security-update/928341) from affected servers until the owner updated **[documented]**. It can, because sign-in runs through Plex **[inferred]**.

**What protects an app from a bad server** **[source]**: the desktop app runs its own bundled page, allows a fixed list of operations, keeps each session for one installation at one address, follows no redirects and shows only its own error texts. The CLI strips terminal control characters ([text.rs](../../apps/cli/src/text.rs)).

**Where version rules on apps are used**

- To protect data: Bitwarden's server [refuses tokens](https://github.com/bitwarden/server/blob/main/src/Identity/IdentityServer/RequestValidators/ClientVersionValidator.cs) to apps too old for an account's newer encryption **[source]**.
- To retire unsafe apps: [Zulip](https://github.com/zulip/zulip/blob/main/version.py) minimums **[source]**, Mattermost's ["update required"](https://docs.mattermost.com/deployment-guide/desktop/desktop-troubleshooting), Nextcloud's [minimum desktop version](https://github.com/nextcloud/server/blob/master/config/config.sample.php) **[documented]**.
- By expiry: Signal Desktop builds stop after [60 days, 30 without automatic download](https://github.com/signalapp/Signal-Desktop/blob/main/ts/util/buildExpiration.std.ts) **[source]**. This suits one service that can count on the internet, not a self-hosted app **[inferred]**.

## Automatic server updates elsewhere

| Product | Server updates by default | Notes |
| --- | --- | --- |
| WordPress | [Minor releases on](https://make.wordpress.org/core/2020/11/02/introducing-auto-updates-interface-for-core-major-versions-in-wordpress-5-6/); majors too on new installs **[documented]** | Strongest case, below |
| Home Assistant | Supervisor [on](https://github.com/home-assistant/supervisor/blob/main/supervisor/validate.py), apps [off](https://github.com/home-assistant/supervisor/blob/main/supervisor/apps/validate.py) **[source]**; [Core and OS by hand](https://www.home-assistant.io/common-tasks/os/#updating-home-assistant) **[documented]** | Backup offered; OS boots the old slot on failure |
| ONCE (37signals) | [On, checked daily](https://dev.37signals.com/once-app-server/) **[documented]** | Backups are off until set up |
| Coolify | [On](https://github.com/coollabsio/coolify/blob/HEAD/database/migrations/2023_03_20_112814_create_instance_settings_table.php), at midnight **[source]** | [Backs up first](https://coolify.io/docs/core/instance-management/update) if a backup is configured; a failed backup stops the update |
| Tailscale | [On for new networks](https://tailscale.com/docs/features/client/update) since 2024; old ones unchanged **[documented]** | An agent, not a database |
| Synology | Recommends [installing important updates](https://kb.synology.com/en-global/DSM/help/DSM/AdminCenter/system_dsmupdate) | Factory default unverified |
| Debian, Ubuntu | [Security only](https://wiki.debian.org/UnattendedUpgrades); [on in Ubuntu](https://ubuntu.com/server/docs/how-to/software/automatic-updates/) **[documented]** | The distribution does the backports |
| Nextcloud AIO | [Opt in](https://github.com/nextcloud/all-in-one), tied to daily backups **[documented]** | Waits before new majors |
| Plex | [Option](https://support.plex.tv/articles/200289496-general/) to install during maintenance | Default unverified |
| Immich | [By hand](https://docs.immich.app/install/upgrading/); no downgrade **[documented]** | Read notes, back up |
| n8n | [By hand](https://docs.n8n.io/hosting/installation/updating/); an older image does not undo migrations **[documented]** | |
| GitLab, Mattermost, Zulip, Coder, Discourse, Jellyfin | By hand, as far as their docs show **[inferred]** | See backports below |
| Umbrel, YunoHost | Umbrel apps [never by themselves](https://umbrel.com/support/apps/how-to-update-an-app); YunoHost through an [optional package](https://git.yunohost.org/YunoHost-Apps/unattended_upgrades_ynh) | |

**WordPress: what automatic buys and costs**

- For: in 2023 a takeover bug in WooCommerce Payments was [fixed on affected sites automatically](https://developer.woocommerce.com/2023/03/23/critical-vulnerability-detected-in-woocommerce-payments-what-you-need-to-know/) **[documented]**.
- Against: 4.9.3 [broke automatic updating itself](https://wordpress.org/news/2018/02/wordpress-4-9-4-maintenance-release/), and many sites needed a hand. 6.9.2 broke some themes and [needed 6.9.3 eight hours later](https://make.wordpress.org/core/2026/03/25/wordpress-6-9-2-retrospective/) **[documented]**.
- Cost: the same retrospective counts backports to 22 branches as very time consuming. Versions 4.1 to 4.6 were [dropped](https://wordpress.org/news/2025/06/dropping-security-updates-for-wordpress-versions-4-1-through-4-6/) **[documented]**.

**Security-only updates need backports.** Who keeps several lines: [GitLab](https://docs.gitlab.com/policy/maintenance/) three monthly releases, [Mattermost](https://docs.mattermost.com/product-overview/release-policy.html) three plus a 12-month line, [Coder](https://coder.com/docs/install/releases) an extended line, [Discourse](https://meta.discourse.org/t/rfc-a-new-versioning-strategy-for-discourse/383536) all supported releases **[documented]**. [Zulip](https://zulip.readthedocs.io/en/latest/overview/release-lifecycle.html) fixes only the current major series. A team of one or two should promise **one line** **[inferred]**. So not "install only security patches", but "**act only when there is a security fix**, and install the newest release". No backports needed. A server that was current gets just the fix if the team releases it on top of the last release; a server far behind gets features too.

## Desktop apps elsewhere

| App | Default | Forced |
| --- | --- | --- |
| [Slack](https://slack.com/help/articles/1500001836081-Slack-support-lifecycle-for-operating-systems--app-versions--and-browsers) | | Unsupported versions are blocked **[documented]** |
| [Discord](https://support.discord.com/hc/da/community/posts/360057789311) | Updates at start | Users report it will not open until updated (user posts only) |
| [Linear](https://linear.app/docs/get-the-app) | Automatic; hidden switch and device management | No **[documented]** |
| [Signal](https://github.com/signalapp/Signal-Desktop/blob/main/ts/services/buildExpiration.dom.ts) | Automatic download | Builds expire **[source]** |
| [VS Code](https://code.visualstudio.com/docs/supporting/faq) | Automatic on macOS and Windows; can be off | No **[documented]** |
| [Obsidian](https://obsidian.md/help/updates) | Automatic; can be off | No **[documented]** |
| [Mattermost](https://docs.mattermost.com/deployment-guide/desktop/desktop-app-deployment.html) | Stores update; direct installs notify | Server can require a minimum **[documented]** |
| [Element](https://github.com/element-hq/element-web/blob/develop/apps/desktop/src/updater.ts) | Checks hourly | Not seen **[source]** |
| [1Password](https://www.1password.community/1password-at-home-31/why-does-1password-automatically-download-updates-even-though-unchecked-2597) | Automatic; can be off | No (community forum only) |
| [Bitwarden](https://bitwarden.com/help/desktop-app-feature-support/) | Automatic in some packages | Not for the app; server rule above **[documented]** |

Automatic and quiet is the norm **[inferred]**. Blocking belongs to hosted services and to servers that set a floor.

## Options

All ratings **[inferred]**.

| | Against the worry | Small company, nobody watching | Admin on a VPS | Server on a laptop | Team of one or two |
| --- | --- | --- | --- | --- | --- |
| **A** No limits | Worst: old paths live on | Silent breakage | Free, unsafe | Same | Carries every old path for ever |
| **B** Levels and floor, server by hand | Good for apps, nothing for unpatched servers | Stays vulnerable | Likes it | Fine | Cheap |
| **C** Same or latest version only | No gain against attackers | One update stops everyone | Forced to move at once | Annoying | Impossible as is: one app, [servers of different owners](../../docs/adr/0002-instance-connections.md) |
| **D** B, plus automatic when there is a fix, at night, with a switch | Best | Protected | Keeps the switch | Runs when awake | Needs tested restore and upgrades; no backports |
| **E** Every release automatically | Good | Protected, more surprises | Dislikes | Interrupts | Every bad release reaches everyone |

## A migration that fails at night

Today **[source]** ([migrate.rs](../../apps/server/src/platform/migrate.rs), [db.rs](../../apps/server/src/platform/db.rs)):

- Each migration file is its own transaction, and together they have 10 minutes. A failing file is undone; earlier ones stay.
- The new server cannot use the database. The old one refuses it as newer once any new file was applied. So going back needs a copy, and there is [no backup command yet](../../docs/restore.md).

By hand, someone sees this. At night, the company finds Snowblocks down in the morning. **Automatic is a responsible default only when all of this is true** **[inferred]**:

1. Before migrating: check disk space, stop writes, take a copy.
2. On failure or a failed health check: restore copy and old binary **before accepting requests**. Nothing was written, so sessions and passwords need no cleanup.
3. CI shows that restore with a migration made to fail, and upgrades seeded data from every release still in the field.
4. Releases are signed, their version too, and never go down. Tauri's [`requireSignedVersion`](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/updater/src/updater.rs) stops an old signed build posing as new **[source]**.
5. The signed list can withdraw a release, and unattended installs wait a day, except for a hole being exploited.
6. A failed release is not tried again, and the administrator is told what happened.
7. A release that needs a person is marked and never installed unattended.
8. Only installs made by `snowblocks setup` update themselves, never Docker or packages.
9. A few months of releases installed by the button without anyone having to step in.

## Recommendation

**D, reached through B.** Ship B first. Turn D on when the list above holds. **[inferred]**

**Rules for us**

- A security fix in the server applies to every level. The insecure old way is removed at once, even if old apps break. Then raise the floor so they say "Update" instead of failing oddly.
- A security fix in an app only: raise the API level and the oldest client level, so that the floor can tell them apart.
- Keep the windows for everything else: apps work with servers 6 months old, servers with apps 3 months old.
- Never describe the floor as protection against attackers.

**What people see**

| Who | Behaviour |
| --- | --- |
| Member, desktop | Downloads quietly, applies on restart. If the app stays open: "Restart to update" after 3 days, at once for a security fix. No expiry |
| Member, old app, updated server | "Update Snowblocks" with a button. Other servers keep working |
| Member, unpatched server | Nothing at first; after 14 days "The administrator has to update this server" |
| CLI | One line on stderr in a terminal. Too old: an error with the command. It never updates itself |
| Administrator, before D | A banner at once when the running version has a known hole, with **Update** (after the copy exists) or the command |
| Administrator, with D | At setup: "Update by itself at night when a security fix is out? [Y/n]". Afterwards "Updated last night: what was fixed", or "Update failed, still on the old version" |
| Existing installs | Never switched on silently. Asked once |

**Settings: one.** "Install security updates automatically": on or off. No channel, version pin or app switch at launch. The window is fixed at about 03:00 to 05:00 server time, spread at random; a sleeping laptop does it after waking. Other releases wait for the button. The known-hole list is the same daily signed file as in releases.md, with nothing sent; with the check switched off, say that neither works.

**What would change it**

- Restore cannot be made automatic, or files outside the database cannot be copied with it: stay with notify.
- CI cannot cover upgrades from old releases: stay with notify.
- Customers who must approve changes are the main users: default off.
- A serious hole is exploited and many servers stay old: consider refusing members, not administrators, after a deadline, as Plex did. Not now: it is a switch we would hold over other people's servers.
- A second maintenance line becomes affordable: automatic updates could take patches only.
- Desktop apps must be managed by a company's IT: add a way to turn their updater off.

## Contradictions and unverified

- [releases.md](releases.md) says a server updates automatically only if the owner turns it on. D changes that for new installs, with the question preselected.
- `levels.rs` advises keeping old ways working; this conflicts with security fixes until reworded.
- LastPass did not name Plex itself; the link comes from press reports and Plex's answer. Several sites refused automated reading, so some claims rest on search summaries: LastPass, Synology, Plex's setting, ONCE backups.
- Default "by hand" for GitLab, Mattermost, Zulip, Coder, Discourse and Jellyfin is inferred from upgrade instructions, not from a statement that nothing is automatic.
- Discord and 1Password behaviour rests on user forums. WhatsApp was not checked.
- Not found: measured rates of failed automatic updates for any product, or how much faster self-hosted servers get patched with them on.
- Not checked: whether Snowblocks keeps data outside PostgreSQL, whether the server can email administrators (without it, "nobody watching" sees only banners), and whether 10 minutes is enough for large migrations.
- Nothing here was tested by running an old app against a new server.
