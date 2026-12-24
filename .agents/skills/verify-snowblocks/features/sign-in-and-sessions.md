# Sign-in and sessions

A person signs in with a username or email address, or signs a terminal in through their browser, sees where they are signed in, ends sessions, and changes their own address and password.

## Sub-features

- **Sign in and out**, with either name in any letter case.
- **Sign in a terminal** with a link and a code that someone allows in a browser.
- **Active sessions**, listed by device, each can be ended.
- **Email address and password**, both changed with the current password.
- **Recent changes**, what happened to the ways to sign in, for 30 days.

## How to get to it

- Sign in: the web address, or any link into a workspace.
- Sign in a terminal: `just snowblocks login`, then the link it shows. With the program for users, `snowblocks login ADDRESS`.
- Sessions, address, password, recent changes: **Settings**, then **You**. Without a workspace, **Account** on the first page.
- Log out: **NAME, account menu** at the bottom of the rail, then **Log out**. Or **Log out this device** among the sessions.
- In the desktop app, the address and password are changed in the browser.

## Driving it

```sh
password | just snowblocks api signIn --username FELIX@tidewell.example --password -
echo wrong | just snowblocks api signIn --username felix --password -
just snowblocks api listSessions --as felix
SESSION=$(just snowblocks api listSessions --as felix | jq -r '[.[] | select(.current | not)][0].id')
just snowblocks api revokeSession --as felix --session-id $SESSION
just snowblocks api listSessions --as felix
```

The wrong password is refused with `invalid_credentials`. The first list has two sessions, the second one. The current one stays.

```sh
password | just snowblocks api changeEmail --as felix --email felix.new@tidewell.example --password -
password | just snowblocks api signIn --username felix@tidewell.example --password -
password | just snowblocks api signIn --username felix.new@tidewell.example --password -
password | just snowblocks api changeEmail --as felix --email felix@tidewell.example --password -
just snowblocks api getAccount --as felix
```

The old address is refused, the new one works, and `getAccount` lists `email_changed` twice in one line.

Sign in as `felix` in a browser and leave the page open. Then:

```sh
password | just snowblocks api changePassword --as felix --password "quiet harbour lantern 9" --current -
just snowblocks api listSessions --as felix
```

The open page says **Your session ended. Sign in again.** without a reload. The list holds only the session that made the change. Felix keeps the new password until the next `just fresh`.

In the browser, sign in as `oscar`. The fields are **Username or email** and **Password**. Home says **Welcome back, oscar**. After **Log out** the sign-in form is back, and it stays after a reload.

### A terminal

```sh
just snowblocks login > .data/login.json 2> .data/login.txt &
echo "Login: $!"
sleep 5; cat .data/login.txt
```

Open the link in a browser and sign in as `felix`. You come back to **Sign in to the command line?**, which names this machine, the instance and Felix, and shows the code from the terminal. So far nothing happened. Select **Allow**. The page says **You’re signed in there**, and within a few seconds `.data/login.json` names Felix. Without `--as`, commands now act as him:

```sh
just snowblocks api listWorkspaces
just snowblocks api listSessions
SESSION=$(just snowblocks api listSessions | jq -r '.[] | select(.current).id')
just snowblocks api revokeSession --as felix --session-id $SESSION
just snowblocks api listWorkspaces
```

One session is called **CLI on** and the name of the machine. After it ended, the last command answers `unauthorized`.

Start another login and select **Don’t allow**. It ends with `sign_in_refused` and exit code 1. In a terminal the same command speaks to a person instead of printing JSON, and Enter opens the link.

Take the link of a login that ended, and open it again. The page says why it asks for nothing any more. Delete `.data/login.json` and `.data/login.txt`.

## Gotchas

- `signIn` keeps the session under the name you typed. Signing in with an email address adds a second person for `--as`, not a new session for the first.
- Sessions from `signIn` are called Browser. Those of a real browser have its name, such as Chrome on Mac.
- A wrong password and an unknown name get the same answer, on purpose.
- `login` keeps one sign-in, in `.data/snowblocks/session.json`. The next one replaces it, and the session before it stays open until someone ends it.
- A link works for 10 minutes. Logging out in the browser that allowed it, before the terminal has its answer, ends the request too.
- The seed signs everyone in once, so there is a session before you start.
