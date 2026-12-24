# Sign-in and sessions

A person signs in with a username or email address, sees where they are signed in, ends sessions, and changes their own address and password.

## Sub-features

- **Sign in and out**, with either name in any letter case.
- **Active sessions**, listed by device, each can be ended.
- **Email address and password**, both changed with the current password.
- **Recent changes**, what happened to the ways to sign in, for 30 days.

## How to get to it

- Sign in: the web address, or any link into a workspace.
- Sessions, address, password, recent changes: **Settings**, then **You**. Without a workspace, **Account** on the first page.
- Log out: **NAME, account menu** at the bottom of the rail, then **Log out**. Or **Log out this device** among the sessions.
- In the desktop app, the address and password are changed in the browser.

## Driving it

```sh
password | just snowctl signIn --username FELIX@tidewell.example --password -
echo wrong | just snowctl signIn --username felix --password -
just snowctl listSessions --as felix
SESSION=$(just snowctl listSessions --as felix | jq -r '[.[] | select(.current | not)][0].id')
just snowctl revokeSession --as felix --session-id $SESSION
just snowctl listSessions --as felix
```

The wrong password is refused with `invalid_credentials`. The first list has two sessions, the second one. The current one stays.

```sh
password | just snowctl changeEmail --as felix --email felix.new@tidewell.example --password -
password | just snowctl signIn --username felix@tidewell.example --password -
password | just snowctl signIn --username felix.new@tidewell.example --password -
password | just snowctl changeEmail --as felix --email felix@tidewell.example --password -
just snowctl getAccount --as felix
```

The old address is refused, the new one works, and `getAccount` lists `email_changed` twice in one line.

Sign in as `felix` in a browser and leave the page open. Then:

```sh
password | just snowctl changePassword --as felix --password "quiet harbour lantern 9" --current -
just snowctl listSessions --as felix
```

The open page says **Your session ended. Sign in again.** without a reload. The list holds only the session that made the change. Felix keeps the new password until the next `just fresh`.

In the browser, sign in as `oscar`. The fields are **Username or email** and **Password**. Home says **Welcome back, oscar**. After **Log out** the sign-in form is back, and it stays after a reload.

## Gotchas

- `signIn` keeps the session under the name you typed. Signing in with an email address adds a second person for `--as`, not a new session for the first.
- All sessions of `snowctl` are called Browser. Those of a real browser have its name, such as Chrome on Mac.
- A wrong password and an unknown name get the same answer, on purpose.
- The seed signs everyone in once, so there is a session before you start.
