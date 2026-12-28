# Versions and updates

An administrator of the instance hears once of each newer version, and updates from the app or a terminal. Everybody else only sees that Snowblocks is away for a moment, and carries on afterwards.

## Sub-features

- **Looking:** once a day, unless an administrator turned it off, or right now. It asks GitHub and says nothing about the instance. What we did not sign is not used.
- **Hearing of it:** one notice for each version and administrator, and one for an update that did not work. Dismissed on one device, it is gone on all of them.
- **Settings:** the version that runs, a newer one with **What’s new** and **Update**, how the last update ended, and **Check once a day**.
- **Updating:** asks once, and then the service on the machine does it. If it does not work, the old version is back and the administrators read why.
- **Docker Compose:** two commands to copy in place of the button.
- **Meanwhile:** the web app, the desktop app and the command line say that Snowblocks is being updated and connect again. What somebody is typing stays, and a change that got no answer is sent again.
- **Agents:** the agent of an administrator can see the version and look for a newer one. It cannot start an update. A call during one says so and that nothing was done.
- **Nobody else:** a member sees neither the version nor the button, and the API refuses them.

## How to get to it

- **Settings**, **Snowblocks instance**, **Version**, as an administrator of the instance.
- The notice at the bottom right after a newer version was found.
- `just snowblocks version show --as felix` and the others, as an administrator.
- On the machine of a server also `snowblocks server update`. See [Look after a server](look-after-a-server.md).
- The desktop app and the command line get their own newer versions, which is on the pages [Connecting the desktop app](desktop-connection.md) and [Command line](command-line.md).

## Commands and tools

| Command | Tool |
| --- | --- |
| `version show` | `version_show` |
| `version check` | `version_check` |
| `version daily` | None. It decides whether the server connects to GitHub by itself, which is for a person to say. |
| `version update` | None. It interrupts everyone who uses Snowblocks, also the agent that asks for it, so a person has to start it. |

## Driving it

A checkout updates with Git, so its instance has nobody to ask and looks nowhere. It shows the version and refuses the rest:

```sh
just snowblocks version show --as felix
just snowblocks version check --as felix
just snowblocks version daily off --as felix
just snowblocks version update --yes --as felix
just snowblocks version show --as nora
```

`show` says that nobody updates it. `check` and `update` end with `no_updater`, and Nora, who administers nothing here, gets `forbidden`.

To see all of it in the app and in a terminal, two journeys put made-up releases and a made-up update service beside a real server:

```sh
just journey updating-browser
just journey version-commands
```

Set `SNOWBLOCKS_PICTURES` to a folder, and the first one leaves a picture of each state there, on a computer and on a phone. In it two devices of one administrator, a member with a half-filled form and somebody at the sign-in go through an update that works, and through one that does not.

With the real packages, on a server that people reach over the internet, with Docker Compose and on this machine from the desktop app:

```sh
just test-release debian-12 docker
just test-machine-desktop
```

`debian-12` opens the address all the time while an administrator updates, and accepts only the app and our own page that says that Snowblocks does not answer. The session from before has to work in the new version, and everybody finds the same blocks and contacts.

A newer PostgreSQL can bring another version of ICU, which gives names their order. The server then builds the indexes again at its start and says so once in `snowblocks server logs`. `just test-database another_version_of_icu` tries that.

## Gotchas

- The page of a browser belongs to the old version, so it loads anew after an update, but not while a window, a form or the settings are open in it. The desktop app never does.
- The text of **What’s new** in the settings is a link to the release. `version show` prints the sentences.
- With the daily look turned off no notice tells of a newer version. The settings still show one that is known.
- During an update every other operation answers `503` with `updating`. A moment later nothing answers, or a proxy says 502. Neither means that something was refused. `version update` waits through all of it, and answers `still_updating` if the update has not ended, or `no_result` if nobody heard how it ended.
- Another proxy than our Caddy shows its own error page to somebody who opens the address at that moment.
