# Make a release

A tag makes a release. [release.yml](../.github/workflows/release.yml) builds everything, tries it on clean machines, signs it and publishes it. It asks one person for a yes on the way. Before the first release, do [what has to be there once](#what-has-to-be-there-once).

## Release a version

1. **Prepare it.** On a new branch from `main`, run `just prepare-release 0.2.0`. The very first one can be `0.1.0`, which the source says already. It gives the source the new number and joins the waiting sentences of [releases/next](../releases/next/README.md) into `releases/0.2.0.md`. Read them as someone who has never seen the code, and correct them there. Merge this as a pull request like any other.
2. **Rehearse it, if you changed how releases are made or how a Mac becomes a server.** On GitHub, open **Actions → Release → Run workflow** on `main`. That does everything except signing and publishing, with a key for tests.
3. **Tag it.**

   ```sh
   git switch main && git pull
   git tag v0.2.0 && git push origin v0.2.0
   ```

4. **Say yes.** Once the checks and builds have passed, GitHub asks a reviewer to allow the job **Sign the list**. Look at the notes, and that nobody else pushed the tag. From here on it finishes alone.
5. **Look at the result** as someone who installs it: `brew update && brew upgrade snowblocks` on a Mac, and the page of the release.

A version only goes up, and what is public never changes. If something is wrong with a release, make the next one.

## What happens after the tag

| Job | What it does | What stops it |
| --- | --- | --- |
| Say what this makes | Compares the tag with the source | Another number than in `Cargo.toml`, a commit that is not on `main`, no notes, no public key or the one for tests |
| Checks of a pull request | The same as before a merge | A failed check |
| Build, on three systems | The command line, the server, the desktop app and the images. Nothing comes from a cache | A missing license text, a program that needs a newer system or names a folder of the machine that built it |
| Join the files and list them | Writes `versions.json`, the script and the Compose file | A file that is missing or trusts another key |
| Sign the list | Signs `versions.json`. It runs none of our code and is the only job that can read the key | Nobody said yes |
| Try the files, on three systems | Installs and runs exactly these files on clean machines, with Docker Compose and with Homebrew. Only here a whole Mac becomes a server, with `sudo`, because GitHub throws it away | A failed check |
| Publish | Looks through all files again. Then the images, a draft with all files, the attestations, the release, the image `latest` and the tap, in this order | A file or signature that does not fit |

Signing comes before trying because the programs refuse a list that the real key did not sign. A signed list that nobody publishes is harmless: it names only files that we built from `main`.

## When it stops halfway

Look at which job failed. Until the step **Open the release to everybody and update the tap**, no one gets anything new by installing or updating. Only the images can be there already, under their version.

| What failed | What to do |
| --- | --- |
| The network, a download or GitHub itself, also when no Mac was free there | **Re-run failed jobs**. The files of the jobs that passed are used again |
| The first job, because the tag does not fit | Correct it on `main`. Then delete the tag with `git push origin --delete v0.2.0` and `git tag --delete v0.2.0`, and tag again |
| A check, a build or a try, because of a mistake of ours | The same. The number can stay, because nobody has seen it |
| **Publish**, before the release was open | **Re-run failed jobs**. It throws an unfinished draft away and makes it again |
| **Publish**, after the release was open | **Re-run failed jobs**. It leaves the release as it is and does the rest, such as the tap |
| It says that the release is public with other files | Somebody built this version twice. The public one stays. Release a higher version |

GitHub keeps the files of a run for 5 days. Later, choose **Re-run all jobs**, which builds them again. That is refused if the release is public already.

## When PostgreSQL or Caddy has a new version

[notice.yml](../.github/workflows/notice.yml) looks once a day. It fails when PostgreSQL 17 or Caddy has a newer version than [pins.ts](../scripts/release/pins.ts), and GitHub then sends an email to whoever last changed its schedule. It also says whether the base of our image has changed, which alone is no failure. `just check-newer` says the same on your machine. Read whether the new version closes a hole. If it does, change the version and the checksums in `pins.ts` and release soon, because nobody else updates these programs on the servers of the people who use Snowblocks.

It also fails when one of our Rust crates has a known hole, which `just deny-rust advisories` shows on your machine.

GitHub turns such a schedule off after 60 days without a change in the repository, and says so by email.

## What has to be there once

Only an owner of the repository can do this. Nothing here is done by a script, and none of it can be tried before it is there.

**1. The key.** Whoever has it can give every installed Snowblocks another program. Make it on your own machine, in a folder that is not synchronized:

```sh
brew install minisign
minisign -G -E -p minisign.pub -s snowblocks.key
```

`-E` makes the kind of key that our programs and the release understand. Without it, Minisign 2 makes a newer kind, and the release refuses it.

Choose a long password. Keep a copy of `snowblocks.key` and of the password where only the people who release can reach them, such as a password manager, and sign a file with what you read back from there before you trust it. Two separate places are safer than one. Without both, no installed Snowblocks can ever get an update again, and everyone has to install it anew. If a stranger gets them, everyone has to do that as well.

**2. The public half.** Put `minisign.pub` as it is into `releases/minisign.pub` with a pull request. Programs are built to trust only this key.

**3. Two environments**, under **Settings → Environments**. For both, allow only tags with the pattern `v*`, and no branches.

| Environment | Who allows it | Its secrets |
| --- | --- | --- |
| `release-key` | A required reviewer. Add everyone who may release | `SNOWBLOCKS_SIGNING_KEY`, the whole file `snowblocks.key`, and `SNOWBLOCKS_SIGNING_PASSWORD`, its password |
| `release` | Nobody, because signing was allowed already | `SNOWBLOCKS_TAP_KEY`, from step 4 |

Put the secrets there and not under the secrets of the repository, where every workflow could read them:

```sh
gh secret set SNOWBLOCKS_SIGNING_KEY --env release-key < snowblocks.key
gh secret set SNOWBLOCKS_SIGNING_PASSWORD --env release-key
```

Then remove `snowblocks.key` from the machine.

**4. The tap.** Create the public repository `Artheon-AI/homebrew-tap` with a README, so that it has a first commit. Give it a key that can write only there:

```sh
ssh-keygen -t ed25519 -N "" -C "Snowblocks release" -f tap-key
gh repo deploy-key add tap-key.pub --repo Artheon-AI/homebrew-tap --allow-write --title "Snowblocks release"
gh secret set SNOWBLOCKS_TAP_KEY --env release < tap-key
rm tap-key tap-key.pub
```

**5. Rules of the repository**, under **Settings**:

- A ruleset for tags `v*`, so that only those who may release create, move or delete one.
- **Releases → Enable release immutability**, so that nobody can exchange a file of a release.
- In the ruleset for `main`, make both checks **Released package on clean machines** required, beside the two that are.

**6. After the first release**, look at the package `snowblocks` of the organization on GitHub. It has to be public, or `docker compose` cannot get it. Try it with `docker pull ghcr.io/artheon-ai/snowblocks:latest` on a machine that is not signed in. Then put the ways to install into the README, and remove the sentences that say there is no release yet: `git grep -nE "no release|first release on|nothing to download" README.md docs`.

## Try it on your machine

```sh
just release-files     # everything, on a Mac with Docker
just test-release      # install and run it on clean machines
just test-homebrew     # install, update and remove it with the Homebrew of this Mac
just test-app-update   # let the desktop app replace itself with the next version (macOS)
just test-publish      # publish a small release to stand-ins, also with every step interrupted
```

`just test-homebrew` uses a tap that exists only on this Mac and removes what it installed. It refuses if you have Snowblocks from Homebrew, or if the app is open.
