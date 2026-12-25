# Look after a server

Whoever [set up a server](setup-a-server.md) sees whether it runs, starts and stops it, reads its logs, lets an administrator in again who lost the password, and removes it.

## Sub-features

- **Status:** names the first thing that is wrong, and the command that helps. Anybody on the machine may ask.
- **Lost password:** only for administrators, and only on the machine. Everybody else gets a link from an administrator.
- **Removing:** the data stays unless somebody asks for it to go and types the address. What others put beside it stays and is named.

## How to get to it

- `snowblocks server status` and the others, on the machine that has the server.
- For people: [Look after it](../../../../docs/server.md#look-after-it) and [Remove it](../../../../docs/server.md#remove-it).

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
| `server uninstall` | None. Only an administrator of the machine does it, and a tool never acts on the machine. |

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
just snowblocks server uninstall
```

The suite uses the released program after each setup, as a script on some systems and as somebody who types on the others:

```sh
just test-release debian-12 debian-13
```

It stops, breaks and removes each service and follows what `status` advises, restarts the machine with `autostart off` and `on`, reads all logs for passwords, links and sessions, and compares the other accounts before and after `recover`. Before setup it puts another PostgreSQL, another Caddy and files with similar names on the machine. After `uninstall` the whole system has to look as it did then, and the neighbours answer without having been restarted.

`just test-release mac` does the same on a Mac, where a start of the machine is a new login: it ends the services, and launchd starts whatever is in their folder.

The one that the desktop app sets up for a person is looked after in [the app](this-machine.md).

## Gotchas

- `recover` takes no password as an argument. `sudo` would write it to its log.
- In JSON, `status` keeps its fields when something is wrong. `outcome` is `wrong` then.
- A service that was started less than 3 seconds ago, after it ended by itself, counts as failing.
