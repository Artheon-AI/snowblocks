# Sign-in and sessions

A person signs in with a username or email address, or signs a terminal in through their browser, sees where they are signed in, ends sessions, and changes their own address and password.

## Sub-features

- **Sign in and out**, with either name in any letter case.
- **Sign in a terminal** with a link and a code that someone allows in a browser, see where it is signed in, and sign it out.
- **Several instances** in one terminal, with a default, and a refusal to guess.
- **Active sessions**, listed by device, each can be ended.
- **Email address and password**, both changed with the current password.
- **Recent changes**, what happened to the ways to sign in, for 30 days.

## How to get to it

- Sign in: the web address, or any link into a workspace.
- Sign in a terminal: `just snowblocks login`, then the link it shows. With the program for users, `snowblocks login ADDRESS`.
- Sessions, address, password, recent changes: **Settings**, then **You**. Without a workspace, **Account** on the first page.
- Log out: **NAME, account menu** at the bottom of the rail, then **Log out**. Or **Log out this device** among the sessions.
- In a terminal: `just snowblocks account --help`.
- In the desktop app, the address and password are changed in the browser.

## Driving it

```sh
password | just snowblocks api signIn --username FELIX@tidewell.example --password -
echo wrong | just snowblocks api signIn --username felix --password -
password | just snowblocks api signIn --username felix --password -
just snowblocks account sessions --as felix
SESSION=$(just snowblocks account sessions --as felix | jq -r '[.sessions[] | select(.current | not)][0].id')
just snowblocks account end Browser --as felix
just snowblocks account end $SESSION --as felix
just snowblocks account sessions --as felix
```

The wrong password is refused with `invalid_credentials`. The list says `current` for the session that asks. `end Browser` stops with `ambiguous_name` and names each session with the start of its ID. The ID ends that one, and the last list is one shorter.

```sh
password | just snowblocks account email felix.new@tidewell.example - --as felix
password | just snowblocks api signIn --username felix@tidewell.example --password -
password | just snowblocks api signIn --username felix.new@tidewell.example --password -
password | just snowblocks account email mia@tidewell.example - --as felix
password | just snowblocks account email felix@tidewell.example - --as felix
just snowblocks account show --as felix
```

The old address is refused, the new one works, and Mia's is refused with `email_taken`. `show` lists `email_changed` twice in one line.

Sign in as `felix` in a browser and leave the page open. Then:

```sh
NEW="quiet harbour lantern 9"
{ echo wrong; echo "$NEW"; } | just snowblocks account password - --as felix
{ password; echo "$NEW"; } | just snowblocks account password - --as felix
just snowblocks account sessions --as felix
```

The first is refused with `wrong_password`. After the second the open page says **Your session ended. Sign in again.** without a reload. The list holds only the session that made the change. Felix keeps the new password until the next `just fresh`.

Without the dash, `account password` in a terminal asks for the current password and twice for the new one, and shows none of them. Stop it with Ctrl-C and type something: the terminal shows it. After Ctrl-Z and `fg` it goes on without showing what you type.

In the browser, sign in as `oscar`. The fields are **Username or email** and **Password**. Home says **Welcome back, oscar**. After **Log out** the sign-in form is back, and it stays after a reload.

### A terminal

```sh
just snowblocks login
```

It prints a link and a code and ends. Open the link in a browser and sign in as `felix`. You come back to **Sign in to the command line?**, which names this machine, the instance and Felix, and shows the code from the terminal. So far nothing happened. Select **Allow**. The page says **You’re signed in there**. Without `--as`, commands now act as him:

```sh
just snowblocks login --wait
just snowblocks status
just snowblocks workspace list
just snowblocks logout
just snowblocks workspace list
```

`status` calls the session **CLI on** and the name of the machine. After `logout` the last command answers `not_signed_in`. Sign in once more and end that session in the browser, under **You → Active sessions**. `status` then answers `unauthorized`. `account end` with the name of that session does the same as `logout`.

Start another login, select **Don’t allow** and run `just snowblocks login --wait`. It ends with `sign_in_refused` and exit code 1. Allow another one, change Felix's password in that browser before you run `--wait`, and it ends without a session. Then open the link of a login that ended. The page says why it asks for nothing any more.

In a terminal `login` speaks to a person, opens the link on Enter and waits by itself.

### Several instances

Ours always uses the instance of its checkout, so take the program for users, with settings of your own. Two instances are two checkouts with `just fresh`, here at `$ONE` and `$TWO`.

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

`just test-snowblocks` tries every step of the order, and lets another instance take over an address. [accounts.md](../../../../docs/accounts.md#work-at-several-instances) has the order.

## Gotchas

- `signIn` keeps the session under the name you typed. Signing in with an email address adds a second person for `--as`, not a new session for the first.
- Sessions from `signIn` are called Browser. Those of a real browser have its name, such as Chrome on Mac.
- A wrong password and an unknown name get the same answer, on purpose.
- `just snowblocks login` keeps its session in `.data/snowblocks/sign-ins.json`, so a new build never makes macOS ask. Only the program for users takes the keychain. To try that one, set `SNOWBLOCKS_CONFIG_DIR` to a folder of your own and `SNOWBLOCKS_KEYCHAIN` to a name of your own, or to `off`. Otherwise it changes the real sign-in of whoever runs it. End with `logout`, which removes the entry.
- There is one sign-in for each address. The next one ends the session before it.
- A login that waits asks every few seconds, and every 10 seconds if it asked too often.
- A link works for 10 minutes. Logging out in the browser that allowed it, before the terminal has its answer, ends the request too.
- The seed signs everyone in once, so there is a session before you start.
