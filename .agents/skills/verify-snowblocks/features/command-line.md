# The command line

A person, or an agent for them, does in a terminal what the app can do. The commands for blocks, members and the rest are on the pages of those features.

## Sub-features

- **Sign in** with a link and a code that someone allows in a browser on any device, and sign out.
- **Several instances**, with a default and a refusal to guess.
- **Text and JSON:** a person reads text, and a program gets JSON.
- **Updates:** the program replaces itself with one command, and tells a person once a day that there is a newer one.
- **Versions:** when the command line or the server is too old, it sends nothing about the person and says who has to update what.

## How to get to it

- `just snowblocks` has the commands for people, for the instance of this checkout.
- `snowblocks` is the program that people get. `cargo build -p snowblocks-cli` puts it into `target/debug`.

## Commands and tools

| Command | Tool |
| --- | --- |
| `login` | None. Only a browser lets a terminal in. An agent connects as [its own page](agents.md) says. |
| `logout` | None. It signs a terminal out. An agent leaves with `agent_disconnect`. |
| `status` | None. It is about what a terminal keeps. `account_show` says as whom an agent acts. |
| `open` | None. It opens a browser on the machine of the person. The answers of the tools have links into the app. |
| `instance use` | None. It is a setting of the command line. An agent is connected to one instance. |
| `update` | None. It replaces the program on this machine, where no server reaches. |

## Driving it

### Sign in

```sh
just snowblocks login
```

It prints a link and a code. Open the link in a browser and sign in as `felix`. You come back to **Sign in to the command line?**, which names this machine, the instance and Felix, and shows the code from the terminal. So far nothing happened. Select **Allow**. The page says **You allowed it**. Without `--as`, commands now act as him:

```sh
just snowblocks login --wait
just snowblocks status
just snowblocks workspace list
just snowblocks logout
just snowblocks workspace list
```

In a terminal `login` waits for the answer itself. Elsewhere it ends, and `status` shows what still waits, with `--on` only at that instance. Two logins wait side by side. `--wait` alone then answers `unclear_login`, and `--code` with a code names one.

`status` calls the session **CLI on** and the name of the machine. After `logout` the last command answers `not_signed_in`. Sign in once more and end that session in the browser, under **You → Active sessions**. `status` then answers `unauthorized`.

Start another login, select **Don’t allow** and run `just snowblocks login --wait`. It ends with `sign_in_refused` and exit code 1. Allow another one, change Felix's password in that browser before you run `--wait`, and it ends without a session. Then open the link of a login that ended. The page says why it asks for nothing any more.

### Text and JSON

```sh
just snowblocks block list -w Tidewell --as nora
script -q /dev/null just snowblocks block list -w Tidewell --as nora
BROWSER=true just snowblocks open
```

The first answers with JSON. The second has a terminal, so it answers with text of at most 80 columns, and names the workspace. `open` says `"opened": true` and gives the address. `BROWSER=true` keeps it from opening a window.

In a terminal `login` opens the link on Enter.

### Several instances

`just snowblocks` always uses the instance of its checkout, so this needs the program for people, with settings of its own. Two instances are two checkouts with `just fresh`. Set `ONE` and `TWO` to their addresses.

```sh
export SNOWBLOCKS_CONFIG_DIR=$(mktemp -d) SNOWBLOCKS_KEYCHAIN=off
cargo build -p snowblocks-cli && PATH="$PWD/target/debug:$PATH"
snowblocks login $ONE
snowblocks login --wait $ONE
snowblocks login $TWO
snowblocks login --wait $TWO
snowblocks workspace list
snowblocks instance use $ONE
snowblocks workspace list
snowblocks workspace list --on $TWO
snowblocks status
```

Allow each login in a browser before its `--wait`. The first list ends with `unclear_instance` and names both. After `instance use` the lists come from `$ONE` and `$TWO`, and `where` says `default` and `option`. `status` has both under `instances`.

Put `{"instance": "http://127.0.0.1:9"}` into `.snowblocks.json` in an empty folder and run `snowblocks workspace list` there. It ends with `unknown_instance`. With `$TWO` in the file it lists the workspaces there, and `where` names the file.

`just journey instance-commands` tries every step of [the order](../../../../docs/accounts.md#work-at-several-instances), and lets another instance take over an address.

### Updates

```sh
just snowblocks update
```

A program that was built here is from neither the script nor Homebrew, so it ends with `unknown_copy`, and `next_command` gets one with the script. `just test-updates` tries the rest in a few seconds, with the program that people get and small releases that are only here: it replaces a copy from the script, keeps the old one after every kind of wrong or broken download, leaves a copy from Homebrew to Homebrew, and finds out who hears of a newer version.

To see it yourself, run `just release-files-newer` once, which takes some minutes. Put `target/debug/snowblocks` where the script would, under a `HOME` of your own, and set `SNOWBLOCKS_RELEASES` to a place that serves `target/release-files/newer/out` as `scripts/release/serve.ts` does.

### Versions

A small server stands in for one of another version. Note its process ID. End it by that and delete `.data/port`.

```sh
LEVELS='"api_level":9,"oldest_client_level":9' bun -e 'const s = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => new Response(`{"status":"ok",${process.env.LEVELS}}`) }); console.log(s.port)' > .data/port &
echo "Stand-in: $!"
sleep 1
just snowblocks login --on "http://127.0.0.1:$(cat .data/port)"
```

It ends with `client_too_old` and says to update the command line on this machine, with the command for the way in which it was installed. With `LEVELS='"api_level":0,"oldest_client_level":0'` it ends with `server_too_old` and says that an administrator has to update it. The desktop app follows the same rules, which `just test-desktop` tries.

## Gotchas

- `just snowblocks login` keeps its session in `.data/snowblocks/sign-ins.json`, so a new build never makes macOS ask. The program for people takes the keychain. Without a `SNOWBLOCKS_CONFIG_DIR` of your own, and `SNOWBLOCKS_KEYCHAIN` set to `off` or a name of your own, you change the real sign-in of whoever runs it. With a name of your own, end with `logout`, which removes the entry.
- There is one sign-in for each address. The next one ends the session before it.
- A login that waits asks every few seconds, and every 10 seconds if it asked too often.
- A link works for 10 minutes. Logging out in the browser that allowed it, before the terminal has its answer, ends the request too.
