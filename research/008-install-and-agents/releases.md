# Downloads, releases, updates and versions

Checked 25 December 2026. macOS and Linux. Nothing was installed, built, signed or signed in to.

Marks: **[documented]** by the vendor, **[source]** read in code or a script, **[inferred]** my judgement.

## Recommendation

1. **One store for files: GitHub Releases**, immutable and attested. Every channel points there.
2. **Launch with four ways in:** an install script (CLI), an own Homebrew tap (CLI formula, desktop cask), a signed and notarized `.dmg`, and `snowblocks setup` for the server.
3. **The temporary domain appears only in text that people read.** No program stores it.
4. **Keep the bundled desktop client and the API levels.** Promise: apps and CLIs work with servers released in the last 6 months, servers accept apps and CLIs released in the last 3.
5. **Updates are offered, not forced.** Desktop downloads by itself and applies on restart. CLI and server update when asked.
6. **Own release workflow in GitHub Actions**, SemVer `0.y.z`, one change note file per pull request.

## 1. Install channels

What others offer. "First" is what the README or install page leads with.

| Product | First | Also | Source |
| --- | --- | --- | --- |
| uv | script | PyPI, pipx, brew core | [README](https://github.com/astral-sh/uv#installation) |
| Claude Code | script | brew cask, winget, apt, dnf, apk, npm | [setup](https://code.claude.com/docs/en/setup) |
| Codex | script | npm, brew cask, release files | [README](https://github.com/openai/codex) |
| opencode | script | npm, own tap, core formula, pacman, AUR, Nix; desktop as files or cask | [README](https://github.com/anomalyco/opencode) |
| Tailscale | download page | script that adds apt or dnf repositories **[source]**, brew formula and cask, Docker | [script](https://tailscale.com/install.sh), [cask](https://formulae.brew.sh/cask/tailscale-app) |
| Ollama | script | `.dmg`, Docker, brew formula and cask | [README](https://github.com/ollama/ollama#download) |
| Zed | download | package managers, brew cask | [README](https://github.com/zed-industries/zed), [cask](https://formulae.brew.sh/cask/zed) |
| Bun, Deno | script | brew; Bun npm and Docker; Deno choco, winget, scoop | [Bun](https://github.com/oven-sh/bun#install), [Deno](https://github.com/denoland/deno#installation) |
| Coder | script | release files, brew core | [README](https://github.com/coder/coder), [formula](https://formulae.brew.sh/formula/coder) |
| Supabase CLI | script | npm, own tap (current), core formula (later), scoop, deb and rpm files | [README](https://github.com/supabase/cli) |
| OpenClaw | desktop apps, then script | npm, Docker, Nix, Podman; brew cask and core formula | [install](https://docs.openclaw.ai/install), [cask](https://formulae.brew.sh/cask/openclaw), [formula](https://formulae.brew.sh/formula/openclaw-cli) |
| T3 Code | desktop download | brew cask, winget, AUR, Nix; then a script for the `t3` server | [README](https://github.com/pingdotgg/t3code#install), [download](https://t3.codes/download) |

**Homebrew** **[documented]**

- Third-party taps need trust since 6.0. `brew install user/tap/name` trusts just that item ([Tap Trust](https://docs.brew.sh/Tap-Trust)). The tap is a repository named `homebrew-<name>` ([Taps](https://docs.brew.sh/Taps)).
- Official `homebrew/core` and `homebrew/cask` want notability: for your own project at least 90 forks, 90 watchers or 225 stars, and a repository usually older than 30 days ([policy](https://docs.brew.sh/Package-Acceptance-Policy)). Core formulae need an open licence, a stable tag, a build from source and no self-update ([formulae](https://docs.brew.sh/Acceptable-Formulae)). Official casks must pass Gatekeeper ([casks](https://docs.brew.sh/Acceptable-Casks)).

**Minimal launch set** **[inferred]**

| Ship | Why |
| --- | --- |
| Script installing the CLI | Works on every Linux server and Mac, no root, what agents expect |
| Tap: formula `snowblocks`, cask `snowblocks-app` | Cheap, independent of our domain. Two names, as `ollama`/`ollama-app` and `tailscale`/`tailscale-app` |
| `.dmg` for Apple silicon | Intel Macs are [Homebrew Tier 3](https://brew.sh/2026/09/13/homebrew-7.0.0/) since September |
| Server package, fetched by `snowblocks setup` | Already decided. Same installer code as the desktop app's "On this machine" |

| Leave out for now | Why | Add when |
| --- | --- | --- |
| Official Homebrew | Thresholds above | The repository qualifies |
| apt and rpm repositories | Hosting, a signing key, and the repository address stays in every user's system | The final domain exists and admins ask |
| Docker image | The server reaches PostgreSQL only through a Unix socket **[source]**, and it would be a second install and update path | See "against" below |
| npm | A wrapper per platform. Useful for agent sandboxes that allow only package registries ([Claude cloud](https://code.claude.com/docs/en/cloud-environments)) | Agents fail on the script |
| AUR, Nix, winget | Community packages; no Windows build | Someone offers; Windows exists |
| Linux desktop | Compiles, bundling and journeys untested | AppImage and `.deb`, soon after |

**Should the script or the brew formula also install the desktop app? No.** A server has no screen. [Ollama's script](https://ollama.com/install.sh) does install the Mac app, T3's only the CLI **[source]**, and in brew the products above mostly split formula from cask. The other direction (the desktop app offers the CLI on request) is fine.

**README and download page.** T3 lists desktop, phone, then terminal. opencode shows desktop then terminal ([page](https://opencode.ai/download)). Ours should ask what the reader wants, in this order **[inferred]**:

1. **Join your team:** open its address in a browser. Nothing to install. Or get the desktop app.
2. **Try it on this Mac:** desktop app, "On this machine".
3. **Run it for a team on a server:** one command.
4. **Terminal and agents:** the CLI.

## 2. The install script

A good one, with who does it:

- One `main` function called on the last line, so a cut download runs nothing. POSIX `sh`, detects OS and CPU, says what is unsupported and where to go instead.
- Downloads from the release **tag**, checks SHA-256. uv writes the hashes into the versioned script ([script](https://astral.sh/uv/install.sh)); T3 fetches `SHA256SUMS` ([script](https://t3.codes/install.sh)) **[source]**. Both catch damage, neither catches a taken-over GitHub account.
- No `sudo`; refuse it, as [Claude's script](https://claude.ai/install.sh) does **[source]**. Unpack to `~/.local/share/snowblocks/versions/<v>/`, link `~/.local/bin/snowblocks`.
- Do not edit shell files. Print the PATH line **[inferred]**. (uv edits them, with [an opt-out](https://docs.astral.sh/uv/getting-started/installation/).)
- Running again upgrades. `SNOWBLOCKS_VERSION` pins, as [Ollama](https://docs.ollama.com/linux) and T3 do. Never goes down silently.
- Leaves a receipt, so `update` knows it may replace this copy. Warns about a second copy (Codex's [script](https://chatgpt.com/codex/install.sh) does **[source]**).
- No questions without a terminal. `snowblocks uninstall` removes program and link and says where data stays.

**Hosting** **[inferred]**: the domain answers `/install.sh` with a redirect to `github.com/<owner>/<repo>/releases/latest/download/install.sh` ([latest asset links](https://docs.github.com/en/repositories/releasing-projects-on-github/linking-to-releases)). A Worker with [static redirects](https://developers.cloudflare.com/workers/static-assets/redirects/) on a [custom domain](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/) is enough. Serving the script from the Worker instead would make a second copy to keep true and to defend.

**Surviving the domain change**

| Thing | Points at |
| --- | --- |
| Desktop updater, CLI `update`, server update check | GitHub release assets only. Add our final domain as a second address later |
| Homebrew tap | GitHub |
| Text printed by programs ("update with …") | `snowblocks update` or `brew upgrade`, never a domain |
| README, website | The domain. Edit when it changes |

- Keep the old domain redirecting: if it lapses, its next owner can serve a script to readers of old posts **[inferred]**. GitHub redirects a renamed or transferred repository until the old name is reused ([rename](https://docs.github.com/en/repositories/creating-and-managing-repositories/renaming-a-repository), [transfer](https://docs.github.com/en/repositories/creating-and-managing-repositories/transferring-a-repository)), so settle its location before the first release.
- Tauri tries the next update address only after a non-2xx answer ([updater](https://v2.tauri.app/plugin/updater/)). A dead host or a wrong 200 is not a safe first entry.

## 3. Release pipeline

- **cargo-dist** is maintained ([0.34.0 in November](https://github.com/axodotdev/cargo-dist/releases)) and gives the build matrix, shell installer, brew formula and attestations. But its macOS signing lacks the hardened runtime ([#1534](https://github.com/axodotdev/cargo-dist/issues/1534), open), it does not build the Tauri app, and uv runs its generated workflow [by hand now](https://github.com/astral-sh/uv/blob/main/.github/workflows/release.yml).
- **Own workflow** does exactly our steps. The price: we write and keep the installer and formula.

**Recommend own workflow** **[inferred]**: a tag starts build, sign, notarize, sign the update manifest, create a **draft** with every file, attest, publish, then update the tap.

**macOS**

- Developer ID and notarization need the [Developer Program](https://developer.apple.com/programs/whats-included/), 99 USD a year **[documented]**. A free account [cannot notarize](https://v2.tauri.app/distribute/sign/macos/).
- [Organization enrollment](https://developer.apple.com/help/account/membership/program-enrollment/) needs a legal entity, a D-U-N-S number and a company website on its domain. As an individual, your legal name is what users see. Start early.
- Notarization needs the [hardened runtime](https://developer.apple.com/documentation/security/notarizing-macos-software-before-distribution). Bare binaries get a ticket that [cannot be stapled](https://developer.apple.com/documentation/security/customizing-the-notarization-workflow), so Gatekeeper looks it up online **[documented]**.

**Before the account exists:** CLI and server by script work, because curl sets no quarantine flag and Gatekeeper is not asked ([Apple DTS](https://developer.apple.com/forums/thread/706442)); Apple silicon still needs an ad-hoc signature. A formula in our tap should work too **[inferred]**. Do not publish the desktop app yet: people would have to allow it under [Privacy & Security](https://support.apple.com/en-us/102445).

**Linux:** static musl for CLI and server, x86_64 and arm64 ([targets](https://doc.rust-lang.org/rustc/platform-support.html)). Codex ships [musl builds](https://github.com/openai/codex/releases/latest). Build the desktop on the oldest system to support, such as Ubuntu 22.04 ([Tauri](https://v2.tauri.app/distribute/debian/)). Measure musl's allocator under load **[inferred]**.

**Signing**

| What | How |
| --- | --- |
| Desktop updates | Tauri's own key (minisign format **[source]**). Lose it and installed apps [can never update](https://v2.tauri.app/plugin/updater/). Turn on `requireSignedVersion`, off by default, so a manifest cannot pass an old build as new ([source](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/updater/src/config.rs)) |
| CLI and server updates | A signed manifest, public key compiled in. Same minisign format |
| People who want proof | [Artifact attestations](https://docs.github.com/en/actions/concepts/security/artifact-attestations) (SLSA build level 2) and [immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases): tag and files cannot change. No separate cosign step |

Keep keys offline too, and in a CI environment that needs a person's approval. The desktop update manifest is `latest.json` on the latest GitHub release.

**Channels and versions**

- A beta is a GitHub prerelease. "Latest" [skips drafts and prereleases](https://docs.github.com/en/rest/releases/releases), so updaters never see it. A beta channel can wait.
- **SemVer `0.y.z`:** `y` for features or breaks, `z` for fixes. In 0.x [anything may change](https://semver.org/). The levels carry compatibility, not the number. 1.0 when the support promise is one you would keep for a year.
- CalVer (Home Assistant, OpenClaw `2026.12.20`) shows age, which suits a time window, but says nothing about breaking. Either is valid for Tauri if it parses as SemVer.
- **Change notes:** a small file per pull request with one sentence for users, joined at release, as [Changesets](https://github.com/changesets/changesets) or [knope](https://github.com/knope-dev/knope) do. Agents write these well and do not conflict. [git-cliff](https://github.com/orhun/git-cliff) and [release-please](https://github.com/googleapis/release-please) read commit messages, ours are plain sentences **[source]**.

## 4. Updates

| Product | Noticed and applied | Source |
| --- | --- | --- |
| Immich | Server asks its own version service, **on by default** **[source]**; admin updates containers. No downgrade | [upgrading](https://docs.immich.app/install/upgrading/), [config](https://github.com/immich-app/immich/blob/main/server/src/dtos/config.dto.ts) |
| Home Assistant | Update entry in the UI; a separate supervisor updates Core and rolls back on failure | [supervisor](https://developers.home-assistant.io/docs/supervisor/), [updates](https://www.home-assistant.io/integrations/update/) |
| Zulip | Admin runs an upgrade command; desktop and mobile update themselves | [upgrade](https://zulip.readthedocs.io/en/latest/production/upgrade.html), [lifecycle](https://zulip.readthedocs.io/en/latest/overview/release-lifecycle.html) |
| Mattermost | Desktop from `.dmg`/MSI notifies; stores update | [deployment](https://docs.mattermost.com/deployment-guide/desktop/desktop-app-deployment.html) |
| Nextcloud | Server check on by default, sends version, PHP version, install and update time, channel; web updater or command | [config](https://github.com/nextcloud/server/blob/master/config/config.sample.php) |
| Coder | Daily check against GitHub releases tells the owner **[source]** | [checker](https://github.com/coder/coder/blob/main/coderd/updatecheck/updatecheck.go) |
| Jellyfin | Schema changes: a backup is the only way back | [12.0](https://jellyfin.org/posts/jellyfin-release-12.0/) |
| Plex | Advisory to update; in 2025 others could not connect to affected servers until then | [advisory](https://forums.plex.tv/t/plex-media-server-security-update/928341) |
| Tailscale | Optional auto-update, on by default for new tailnets; security updates flagged | [update](https://tailscale.com/docs/features/client/update) |
| GitLab | Package upgrade; optional version check | [settings](https://docs.gitlab.com/administration/settings/usage_statistics/) |
| Bitwarden | Admin updates the server to keep up with self-updating clients | [support](https://bitwarden.com/help/bitwarden-software-release-support/) |
| Obsidian | Desktop checks, applies on restart; now and then a new installer | [updates](https://obsidian.md/help/updates) |
| Zed, VS Code Remote | The client puts a matching server on the remote machine | [Zed](https://zed.dev/docs/remote-development), [VS Code](https://code.visualstudio.com/docs/remote/faq) |
| Slack | Unsupported desktop version must update before it can be used | [lifecycle](https://slack.com/help/articles/1500001836081-Slack-support-lifecycle-for-operating-systems--app-versions--and-browsers) |
| T3 Code | One button updates servers and desktop; a server can refuse when a rollback could damage its database | [updating](https://github.com/pingdotgg/t3code/blob/main/docs/user/updating.md) |

**Per part** **[inferred]**

| Part | Noticed | Offered | Applied |
| --- | --- | --- | --- |
| Desktop (cask marked `auto_updates`) | On start and daily | "Restart to update", downloaded already | On restart. Never interrupts |
| CLI from script | At most daily, one line on stderr, only in a terminal | `snowblocks update` | On command |
| CLI from brew | Same | Prints `brew upgrade snowblocks` | By brew. Self-update off |
| Server | Daily check | Administrators: Settings, or `snowblocks server update` | On command. Automatic only if the owner turns it on |
| Browser | Level header | "Reload" | Reload |

Self-update only what your own installer made, as [uv](https://docs.astral.sh/uv/getting-started/installation/) and [Deno](https://docs.deno.com/runtime/getting_started/installation/) do. On Linux, Tauri installs `.deb` updates through `pkexec` ([source](https://github.com/tauri-apps/plugins-workspace/blob/v2/plugins/updater/src/updater.rs)).

**How a server replaces itself**

1. The button writes a request with **no version or address** in it (already decided).
2. A separate root-owned oneshot unit does the work (launchd job on a Mac). A child of the server would be killed at restart: systemd's default [kills the whole control group](https://www.freedesktop.org/software/systemd/man/latest/systemd.kill.html). Tailscale uses `systemd-run` for this ([source](https://github.com/tailscale/tailscale/blob/main/feature/clientupdate/clientupdate.go)).
3. Read the signed manifest, refuse anything older, download beside the current version, verify.
4. **Snapshot the database**, switch the link, restart, ask health for the new build.
5. On failure switch back. After a migration this needs the snapshot too: an older server refuses the migrated database ([source](../../apps/server/src/platform/migrate.rs)).

Backup is out of scope here, but **the in-app button should not ship before a pre-update snapshot exists.** Until then, offer the command and say to copy the database first.

**Phoning home:** fetch one static signed file from GitHub daily. Send no ID, no version, no counts. On by default with a switch in Settings and in the docs, which say that GitHub sees the address. The price: no install statistics. OpenClaw, by contrast, records version, platform and rough location ([README](https://github.com/openclaw/openclaw)).

## 5. When versions differ

| Product | Old client | Old server | Window |
| --- | --- | --- | --- |
| [Zulip](https://zulip.readthedocs.io/en/latest/overview/release-lifecycle.html) | Server warns or blocks insecure apps ([minimums](https://github.com/zulip/zulip/blob/main/version.py)) | Banner for admins, later everyone | Server keeps 12 months of apps; apps keep 18 months of servers |
| [Mattermost](https://docs.mattermost.com/product-overview/mattermost-desktop-releases.html) | Admin sets a minimum; "update required" screen | Listed server versions per app | About 3 months, long-term line 9 |
| [Bitwarden](https://bitwarden.com/help/bitwarden-software-release-support/) | Unsupported | Unsupported | 2 releases each way ("major" is the monthly number) |
| [Immich](https://docs.immich.app/install/upgrading/) | App works with current and previous major server | Server wants a matching app major | One major |
| [Nextcloud](https://github.com/nextcloud/server/blob/master/config/config.sample.php) | Server denies desktop below a minimum | | |
| [Slack](https://slack.com/help/articles/1500001836081-Slack-support-lifecycle-for-operating-systems--app-versions--and-browsers) | Blocked until updated | (one service) | 12 to 18 months |
| [Coder](https://github.com/coder/coder/blob/main/cli/root.go) | Warns, names the matching install command **[source]** | Same | |

A newer client can also break an older server: official Bitwarden clients did so to Vaultwarden ([community thread](https://github.com/dani-garcia/vaultwarden/discussions/7218)).

### Bundled client, or load it from the server?

Loaded from the server: [Mattermost](https://developers.mattermost.com/contribute/more-info/desktop/architecture/external-views), [Zulip](https://zulip.readthedocs.io/en/latest/overview/release-lifecycle.html), [Home Assistant](https://developers.home-assistant.io/docs/api/native-app-integration/webview/). Bundled: [Element Desktop](https://github.com/element-hq/element-web/blob/develop/apps/desktop/README.md), [Nextcloud Talk Desktop](https://github.com/nextcloud/talk-desktop#readme), Obsidian.

| | Bundled (today) | Thin shell |
| --- | --- | --- |
| UI and server match | No. Every feature must cope with older servers | Always |
| What a server can run in the app | Nothing. The host forwards an allowlist and holds sessions in the keychain **[source]** | Its own code. With app commands granted, a bad server reaches them; Tauri [cannot tell an iframe from the window](https://v2.tauri.app/security/capabilities/) on Linux |
| Offline or server down | App opens, switcher works | A native fallback page is needed |
| Several servers | One switcher, list kept private ([ADR 2](../../docs/adr/0002-instance-connections.md)) | Switcher must be native, one web view per server |
| Sign-in and effort | Browser, then keychain. Keep levels | Cookie in the web view. Rewrite host, switcher and sign-in |

**Keep bundled** **[inferred]**. Owners of other servers are outside the app's trust, and the work is done. Reconsider if "needs a newer server" becomes common. A shell with no app commands is safe like a browser, but is then little more than one.

### Is the level design still the usual one?

Yes. It is close to Zulip's [feature level](https://github.com/zulip/zulip/blob/main/version.py) (now 533), here with a floor on both sides. Gaps to close:

- A security fix only in a client needs a level raise even though the API did not change. Say so in `levels.rs`.
- Health hides the product version, rightly. So a client cannot warn about a server with a known hole: the **server** must, from the signed manifest.
- A time window needs a table of release, level and date, checked in CI.
- The app updates itself to the newest, whatever its servers run. Raising `OLDEST_SERVER` is therefore the sharpest tool: it locks people out of servers they cannot update.
- The page learns of a missing feature only when it is used **[source]**. Fine for a few, weak for many.

**Is six months sensible?** As a promise about old **servers**, yes: their admins are the ones who are slow. For old **clients** 3 months is enough, since the app updates itself and the browser gets its page from the server. Zulip is lopsided the same way. Always include at least the previous release.

| Window | For | Against |
| --- | --- | --- |
| No promise before 1.0 | Free to change | One server update can strand people |
| **6 months old servers, 3 months old clients** | Matches who can act | Old paths to carry and test |
| 6 and 6 (earlier proposal) | One number | More to carry for little gain |

### Policy

| Situation | Member | Agent or CLI | Instance administrator |
| --- | --- | --- | --- |
| Both in range | Nothing | Nothing | Nothing |
| New desktop or CLI release | "Restart to update" | One stderr line in a terminal only | |
| New server release | Nothing | Nothing | "Update available" in Settings |
| Server lacks one feature | "Needs a newer server at `host`" | Named error, the rest works | Same, plus the update |
| App or CLI too old | "Update Snowblocks" with button | Error with the exact command | Same |
| Open browser page too old | "Reload" | | Same |
| Server too old | "The administrator of `host` has to update it". Other servers work | Same, named error | Same |
| Server has a known hole | Nothing at first; a banner after 14 days | Nothing in JSON output | Banner at once with the update button |
| Client has a known hole | Release raises the floor: "Update Snowblocks" | Same | Release note says why |
| Server is updating | "Updating, reconnecting" | "Unavailable, try again" | Progress, then success or why it went back |

Forced floors protect honest people only. The server's own checks stop attackers.

**Must be in the first release**, because installed copies cannot learn it later: the updater key, addresses and `requireSignedVersion`; the CLI's update key; "too old" screens that lead to a download; the install receipt; the final repository address, app identifier and Apple team.

## 6. Testing it in CI

Unit tests already fake levels ([levels.rs](../../crates/local/src/levels.rs), desktop `for_client`) **[source]**. From the second release add, using published release files **[inferred]**:

1. **Old CLI, new server** and **new CLI, old server**: sign in, list, add, rename. Each step expects success or one named error. Test the oldest in the window and the latest release, not every one.
2. **Old web build, new server:** serve it through `SNOWBLOCKS_WEB_DIR` and run that release's journeys. This stands in for the old desktop UI.
3. **API diff:** compare `openapi.json` with the released one, for example with [oasdiff](https://github.com/oasdiff/oasdiff). A change without a raised `API_LEVEL` fails; a breaking one needs `OLDEST_CLIENT` raised.
4. **Window:** fail if `OLDEST_SERVER` or `OLDEST_CLIENT` excludes a release inside the promise, unless it is marked as a security exception.
5. **Upgrade:** old server seeds, new one migrates that database, old one then refuses it.
6. **Update itself:** before publishing, install the previous release, point its updater at the draft's files, update, check the version. A broken updater cannot fix itself.

## Strongest case against

- **No Docker.** Self-hosters expect it; Immich calls Compose [the recommended way](https://docs.immich.app/install/docker-compose). Without it some will not try, and will make their own images.
- **Bundled client.** Mattermost, Zulip and Home Assistant avoid most version skew by serving the UI. We carry skew by choice, with a tiny team.
- **Six months** of old servers is long for a product whose API will move fast before 1.0.

## Contradictions and not verified

- Claude Code's [README](https://github.com/anthropics/claude-code) calls npm install deprecated, its [setup page](https://code.claude.com/docs/en/setup) still documents it. Immich's upgrade page says a server needs a matching app major, its [v4 guide](https://immich.app/blog/v4-migration) says v3 apps work with v4.
- Homebrew planned to [disable casks failing Gatekeeper](https://brew.sh/2026/06/11/homebrew-6.0.0/) in September 2026. I did not confirm that it happened.
- Not tested: any build, signature, notarization, install, update or musl binary. How long Apple enrollment takes.
- Not checked: Linear's desktop updates; how Jellyfin and Plex apply updates; whether the temporary domain is one that can be kept after the change.
