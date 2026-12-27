# Set up a server

Whoever has a machine that is always on installs Snowblocks there with one command, and gets a link for the first account.

## Sub-features

- **One question:** how people will connect. Each answer is also an option.
- **It looks first:** an old system, a taken port, too little space or memory and a missing option are named before anything changes.
- **Again and again:** the same command goes on after an interruption, repairs, and gives a new link as long as there is no account.
- **An own proxy:** it says what the proxy needs.
- **Tailscale:** at the name of the machine, only for devices in the same network. It names what is missing and never replaces a route.
- **A Mac:** the same with launchd. The services start before anybody logs in.
- **Docker Compose:** the second way, with one file, for whoever runs other services like that.

## How to get to it

- `snowblocks setup`, on a machine with Debian 12, Ubuntu 24.04 or newer, or on a Mac. `install.sh` starts it by itself in a terminal.
- `compose.yaml` of a release, with `docker compose up`.
- For people: [Set up a server](../../../../docs/server.md) and [Run Snowblocks with Docker Compose](../../../../docs/compose.md).

**Never try it on your own computer or on a rented one.** Setup installs services as an administrator. The containers of the suite are there for that. On a Mac the suite makes a server that belongs to you instead of the machine, in a temporary home, and removes it.

## Commands and tools

| Command | Tool |
| --- | --- |
| `setup` | None. It installs a server, and a tool works in one that runs. |

## Driving it

Our own program refuses with `only_released`, whatever you ask of it:

```sh
just snowblocks setup --connect local
```

The suite installs the packages of a release in containers with systemd:

```sh
just test-release debian-12
just test-release
```

The first line takes about two minutes, most of it for building. It proves on this machine that a script installs without a question, that each refusal changes nothing, that the link works once and only by creating the account, that others are kept out, that contacts are saved and listed in order, which needs ICU and two extensions of PostgreSQL, and that somebody signs in again after a restart. Then it [looks after that server](look-after-a-server.md) and removes it. On Debian 13 and Ubuntu 26.04 somebody types the answers in a terminal, and the whole dialog is compared word by word. Another container is stopped at growing times until setup is through.

On Ubuntu 24.04, `just test-release ubuntu-24.04` also puts a stand-in for Tailscale on a machine. It answers in the words of the real one and refuses every call that we should not make. A second network is the device of somebody else: it opens the link by the name of the machine and creates the account.

`just test-release mac` uses the same stand-in, and no device can come that way there. It never talks to the Tailscale of this computer. What needs an administrator on a Mac is tried only before a release, as `whole-mac` in [release.yml](../../../../.github/workflows/release.yml), on a Mac that GitHub throws away. It refuses everywhere else. The start before anybody logs in and Caddy at the ports 80 and 443 are not tried.

`just test-release docker` does the same with the Compose file and the built image. It uses a Debian that has a Docker of its own, so it neither sees nor touches the containers, ports and volumes of your computer. It proves that the database has no way in but its socket, that data stays when the containers are replaced and the machine restarts, and that a proxy works on the machine and in a container.

Inside each container is a small internet with [Pebble](https://github.com/letsencrypt/pebble) in place of Let's Encrypt, so nobody outside is asked.

## Gotchas

- `test-release` builds from the files as they are. Change none while it builds.
- A real certificate for a public address needs a real server. No test gets one.
- `systemd` in a container needs `--privileged`. A machine that a killed run leaves behind is removed by the next run.
- On a Mac, `launchctl list | grep snowblocks.test` shows the services of a run. The next run ends those of a killed one, by their whole names.
- After `sudo` the program is another process, so `SNOWBLOCKS_RELEASES` is passed on by setup itself.
