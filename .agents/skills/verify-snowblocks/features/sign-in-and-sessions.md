# Sign-in and sessions

A person signs in with a username or email address, sees where they are signed in, ends sessions, and changes their own address and password.

## Sub-features

- **Sign in and out**, with either name in any letter case.
- **Active sessions**, listed by device, each can be ended.
- **Email address and password**, both changed with the current password.
- **Recent changes**, what happened to the ways to sign in, for 30 days.

## How to get to it

- Sign in: the web address, or any link into a workspace.
- Sign in to [the command line](command-line.md), which the browser allows, or in [the desktop app](desktop-connection.md) itself: each has a page.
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

## Gotchas

- `signIn` keeps the session under the name you typed. Signing in with an email address adds a second person for `--as`, not a new session for the first.
- Sessions from `signIn` are called Browser. Those of a real browser have its name, such as Chrome on Mac.
- A wrong password and an unknown name get the same answer, on purpose.
- The seed signs everyone in once, so there is a session before you start.
