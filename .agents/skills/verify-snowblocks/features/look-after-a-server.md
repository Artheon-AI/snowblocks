# Look after a server

Whoever [set up a server](setup-a-server.md) sees whether it runs, starts and stops it, reads its logs, lets an administrator in again who lost the password, updates it, and removes it.

## Sub-features

- **Status:** names the first thing that is wrong, and the command that helps. Anybody on the machine may ask.
- **Lost password:** only for administrators, and only on the machine. Everybody else gets a link from an administrator.
- **Updating:** says each step, how long nobody could use Snowblocks and how it ended. If something fails before the new version is open, the old one is back with all data. Two at the same time are one.
- **Removing:** the data stays unless somebody asks for it to go and types the address. What others put beside it stays and is named.

## How to get to it

- `snowblocks server status` and the others, on the machine that has the server.
- For people: [Look after it](../../../../docs/server.md#look-after-it), [Update it](../../../../docs/server.md#update-it) and [Remove it](../../../../docs/server.md#remove-it).

**Never try it on your own computer or on a rented one.** The containers of the suite are there for that.

## Commands and tools

| Command | Tool |
| --- | --- |
| `server status` | None. Only an administrator of the machine does it, and a tool never acts on the machine. |
| `server start` | None. Only an administrator of the machine does it, and a tool never acts on the machine. |
| `server stop` | None. Only an administrator of the machine does it, and a tool never acts on the machine. |
| `server restart` | None. Only an administrator of the machine does it, and a tool never acts on the machine. |
| `server logs` | None. Only an administrator of the machine does it, and a tool never acts on the machine. |
| `server autostart` | None. Only an administrator of the machine does it, and a tool never acts on the machine. |
| `server setup-code` | None. It lets someone create the first account, and only people decide who signs in. |
| `server recover` | None. It gives a way to sign in, and only people decide who has one. |
| `server go-on-without-files` | None. Only the operator can choose a replacement folder on this machine. |
| `server uninstall` | None. Only an administrator of the machine does it, and a tool never acts on the machine. |
| `server update` | None. Only an administrator of the machine does it, and a tool never acts on the machine. |

## Driving it

Our own program refuses each of them with `only_released`:

```sh
just snowblocks server status
just snowblocks server start
just snowblocks server stop
just snowblocks server restart
just snowblocks server logs database --lines 200
just snowblocks server autostart off
just snowblocks server setup-code
just snowblocks server recover ines -
just snowblocks server update
just snowblocks server uninstall
```

The suite uses the released program after each setup, as a script on some systems and as somebody who types on the others:

```sh
just test-release debian-12 debian-13
```

In a disposable installation [check the folder](../../../../docs/restore.md#if-the-folder-of-files-is-wrong). With the original safely set aside, try a missing folder, an empty folder and a copy from a different instance. Expect `missing`, `empty` and `foreign` under `files` in the JSON from `snowblocks server status`. Check the logs. The server stays ready and records still work. Run `snowblocks server go-on-without-files` and cancel once. Check the counts before confirming. An old file whose contents are gone says **This file is missing**. Upload again without restarting. Repeating the command should change nothing.

The release test stops, breaks and removes each service and follows what `status` advises, restarts the machine with `autostart off` and `on`, reads all logs for passwords, links and sessions, and compares the other accounts before and after `recover`. Before setup it puts another PostgreSQL, another Caddy and files with similar names on the machine. After `uninstall` the whole system has to look as it did then, and the neighbours answer without having been restarted.

`just test-release mac` does the same on a Mac, where a start of the machine is a new login: it ends the services, and launchd starts whatever is in their folder.

Updates are tried from the version of this checkout to a made-up 0.2.0 with a change of the database, for which `just test-release` builds a second server. The accounts, blocks and layouts of a team are compared before and after.

```sh
just test-release debian-13 debian-12 ubuntu-26.04 mac
```

- `debian-13` updates, asks twice at once, puts hostile things into the folder for requests, refuses what is changed, not signed or older, gets the old version back from one that does not start or cannot change the database, and lets old copies go.
- `ubuntu-26.04` makes each half-done state on purpose, and ends the update while it copies a large database.
- `debian-12` ends it at moments chosen by chance, all the way until it is noted as done, while somebody keeps writing. What was answered with success has to be there afterwards. A failure names its moments.
- `mac` does the most important of it with launchd.

The one that the desktop app sets up for a person is looked after in [the app](this-machine.md).

- `debian-12` also updates from the app, as an administrator does it over the internet. See [Versions and updates](updates.md).

## Gotchas

- `update` ends with 1 also when the old version is back and well. In JSON `result` says which it was, `reason` why, and `version` what runs now.
- While an update goes on, `status` answers `updating`, and `start`, `stop`, `restart` and `setup` refuse.
- `recover` takes no password as an argument. `sudo` would write it to its log.
- In JSON, `status` keeps its fields when something is wrong. `outcome` is `wrong` then.
- A service that was started less than 3 seconds ago, after it ended by itself, counts as failing.
