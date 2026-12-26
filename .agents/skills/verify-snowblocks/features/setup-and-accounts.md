# Setup and accounts

Whoever installs Snowblocks creates the first account and looks after the accounts of the others.

## Sub-features

- **First account:** whoever has a code from the machine that runs Snowblocks becomes the first [administrator](administrators.md) of the instance.
- **Accounts:** an administrator sees every account.
- **Link for a new password:** an administrator makes one for someone who forgot theirs. It works once, for 24 hours.
- **Address:** everyone sees and copies where the instance opens, and an administrator gives it a domain.

- **Without its database:** the instance says that it is starting for as long as PostgreSQL is away, and goes on by itself. It needs attention only when waiting does not help.

## How to get to it

- First account: open the web address of an empty instance.
- Accounts: as `adam`, **Settings**, then **Snowblocks instance**. An administrator without a workspace has **Account** on the first page.
- Address: the globe beside **Help**, or the account menu on a phone. **Settings**, then **Snowblocks instance**, changes it.
- Someone who forgot their password: **Forgot your password?** below the sign-in form. It only says whom to ask.
- In a terminal, as `adam`: `just snowblocks admin --help`.
- Using a link: open it. The page is `/reset`.

## Commands and tools

| Command | Tool |
| --- | --- |
| `admin list` | `admin_list` |
| `admin link` | None. It asks for the password of the person, which belongs in no conversation with an agent. |
| `admin unlink` | None. Only people decide who can sign in as someone, and that includes stopping such a link. |
| `address show` | `address_show` |
| `address use` | None. Someone has to open the domain from outside to prove that it leads here, and the server connects to nothing by itself. |
| `address remove` | `address_remove` |

## Driving it

### Links and accounts

```sh
just snowblocks admin list --as adam
just snowblocks admin list --as nora
LINK=$(password | just snowblocks admin link mia - --as adam | jq -r .link)
echo "${LINK##*.}" | just snowblocks api previewReset --secret -
just snowblocks admin unlink mia --as adam
echo "${LINK##*.}" | just snowblocks api previewReset --secret -
```

Adam sees five accounts, with username and name. Nora is refused with `forbidden`, although she is an Admin of a workspace. The preview names Mia. After `unlink` it is refused with `reset_replaced`.

```sh
LINK=$(password | just snowblocks admin link mia - --as adam | jq -r .link)
printf '%s\n' "${LINK##*.}" "quiet harbour lantern 9" | just snowblocks api resetPassword --secret - --password -
just snowblocks account show --as mia
echo "quiet harbour lantern 9" | just snowblocks api signIn --username mia --password -
just snowblocks account show --as mia
just snowblocks member list -w Tidewell --as adam
```

The first `account show` is refused with `unauthorized`, because the new password ended Mia's sessions. The second lists `password_reset` by adam among her events. The list of members has `password_reset` beside her too. Mia keeps the new password until the next `just fresh`.

In a browser, sign in as `adam` and as `felix` in separate sessions. As Adam choose **More for Félix Moreau (felix)**, then **Make a password link**, enter Adam's password under **Your own password** and choose **Make link**. Open the address in **Link for Félix Moreau (felix)** in a third session, fill **New password** and choose **Set password**. It says **Your new password is set**, and Felix's open page changes to **Your session ended. Sign in again.** without a reload.

### Address

```sh
just snowblocks address show --as nora
just snowblocks address use tidewell.example --as nora
just snowblocks address use nowhere.example --as adam
just snowblocks address remove --as adam
```

A checkout opens only on this machine, so `address` and `domain` are null, and the globe is a laptop that says so. Nora is refused with `forbidden`. Adam is refused with `domain_needs_ip`, because only an instance at an IP address can have a domain beside it. In a private network, the globe and **Settings → Snowblocks instance** say under the address who can open it, **Only devices in your network**. At a name of Tailscale they say **Your Tailscale address**, because a server of its own there can also be open to the internet.

A real domain needs HTTPS. `just test-instance-browser domain-browser` follows an administrator from the IP address through the record to the domain and back, with names of its own. Set `SNOWBLOCKS_PICTURES` to a folder and it leaves a picture of each step there.

### Without its database

PostgreSQL goes away under the running instance and comes back. Nothing is lost, and nobody is signed out.

```sh
PID=.data/postgres/postmaster.pid
SOCKET=$(sed -n 5p $PID)
BIN=$(dirname "$(ps -o command= -p "$(head -1 $PID)" | awk '{print $1}')")
"$BIN/pg_ctl" -D .data/postgres -m fast stop
just snowblocks dev doctor
just snowblocks block add Lost https://lost.example -w Tidewell --as adam
"$BIN/pg_ctl" -D .data/postgres -w -l .data/postgres/server.log -o "-k $SOCKET -h '' -p 5432" start
just snowblocks block list -w Tidewell --as adam
```

While it is away both commands answer `starting`, a page that you open says **Starting instance**, and an open page says that it is out of date. Afterwards the list has no `Lost`, and both pages are as before without **Retry**. The log of the server has one line for each.

`just test-instance-browser recovery restarts-browser` does this in a browser, and `node apps/web/test/instance.mts --only=waiting-commands` in the command line, also in the middle of a save.

### The first account

This needs an empty instance, so do it last. `just --yes reset-db` deletes the development database.

```sh
just stop
just --yes reset-db
```

Start `just dev` in the background and wait until `just snowblocks api getReadiness` says `setup_required`. Then get a code. Use it here or in the browser, because it works once:

```sh
CODE=$(just setup-code | sed -n 's/^Open \(.*\) privately.*/\1/p')
printf '%s\n' "$(cat $CODE)" "quiet harbour lantern 9" | just snowblocks api claimInstance --username ines --email ines@fern.example --code - --password -
rm $CODE
rmdir $(dirname $CODE)
just snowblocks api getReadiness
```

It says `claimed`. A second `claimInstance` is refused with `claimed`.

In a browser, the page **Set up Snowblocks** asks for **Setup code**, **Username**, **Email address** and **Password**. **Create account** leads to **Name your workspace**, and that to **Get started** in the new workspace. A setup link, `ADDRESS/setup#INSTANCE.CODE`, brings the code along, and the page is **Create your account**. The [desktop app](desktop-connection.md) has the same pages.

`just stop` and `just fresh` bring the seeded people back.

## Gotchas

- `needs_attention` stays until someone does what the log says and restarts the server. `starting` never needs a restart of Snowblocks.
- `doctor` says `not_seeded` on an empty instance and on one you set up by hand. That is right here.
- `login` at an instance without any account is refused with `no_account_yet`, because nobody could allow it.
- A password needs 15 characters, also in tests.
- The page takes the secret out of the address of a link at once, so a reload shows the page without a link.
- Nobody makes a link for themselves. When no other administrator is left to ask, `just recover-admin` sets a new password, and `snowblocks server recover` does on a server. Both ask for it at the terminal.
