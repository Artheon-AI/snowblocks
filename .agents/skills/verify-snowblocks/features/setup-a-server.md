# Set up a server

Whoever has a machine that is always on installs Snowblocks there with one command, and gets a link for the first account.

## Sub-features

- **One question:** how people will connect. Each answer is also an option.
- **It looks first:** an old system, a taken port, too little space or memory and a missing option are named before anything changes.
- **Again and again:** the same command goes on after an interruption, repairs, and gives a new link as long as there is no account.
- **An own proxy:** it says what the proxy needs.

## How to get to it

- `snowblocks setup`, on a machine with Debian 12, Ubuntu 24.04 or newer. `install.sh` starts it by itself in a terminal.
- For people: [Set up a server](../../../../docs/server.md).

**Never try it on your own computer or on a rented one.** Setup installs services as an administrator. The containers of the suite are there for that.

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

The first line takes about two minutes, most of it for building. It proves on this machine that a script installs without a question, that each refusal changes nothing, that the link works once and only by creating the account, that others are kept out, and that somebody signs in again after a restart. On Debian 13 and Ubuntu 26.04 somebody types the answers in a terminal, and the whole dialog is compared word by word. Another container is stopped at growing times until setup is through.

Inside each container is a small internet with [Pebble](https://github.com/letsencrypt/pebble) in place of Let's Encrypt, so nobody outside is asked.

## Gotchas

- `test-release` builds from the files as they are. Change none while it builds.
- A real certificate for a public address needs a real server. No test gets one.
- `systemd` in a container needs `--privileged`. A machine that a killed run leaves behind is removed by the next run.
- After `sudo` the program is another process, so `SNOWBLOCKS_RELEASES` is passed on by setup itself.
