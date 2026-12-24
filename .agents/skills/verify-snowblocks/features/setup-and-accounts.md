# Setup and accounts

Whoever installs Snowblocks creates the first account and looks after the accounts of the others.

## Sub-features

- **First account:** whoever has a code from the computer that runs Snowblocks becomes the instance administrator.
- **Accounts:** the administrator sees every account.
- **Link for a new password:** the administrator makes one for someone who forgot theirs. It works once, for 24 hours.

## How to get to it

- First account: open the web address of an empty instance.
- Accounts: as `adam`, **Settings**, then **Snowblocks instance**. An administrator without a workspace has **Account** on the first page.
- Someone who forgot their password: **Forgot your password?** below the sign-in form. It only says whom to ask.
- Using a link: open it. The page is `/reset`.

## Driving it

### Links and accounts

```sh
SECRET=$(openssl rand -hex 16)
just snowblocks api listAccounts --as adam
just snowblocks api listAccounts --as nora
password | just snowblocks api makeResetLink --as adam --person mia --secret $SECRET --password -
just snowblocks api previewReset --secret $SECRET
just snowblocks api cancelResetLink --as adam --person mia
just snowblocks api previewReset --secret $SECRET
```

Adam sees five accounts. Nora is refused with `forbidden`, although she is an Admin of a workspace. The preview names Mia. After the cancellation it is refused with `reset_replaced`.

```sh
SECRET=$(openssl rand -hex 16)
password | just snowblocks api makeResetLink --as adam --person mia --secret $SECRET --password -
echo "quiet harbour lantern 9" | just snowblocks api resetPassword --secret $SECRET --password -
just snowblocks api getAccount --as mia
echo "quiet harbour lantern 9" | just snowblocks api signIn --username mia --password -
just snowblocks api getAccount --as mia
just snowblocks api listMembers --as adam --workspace Tidewell
```

The first `getAccount` is refused with `unauthorized`, because the new password ended Mia's sessions. The second lists `password_reset` by adam among her events. The list of members has `password_reset` beside her too. Mia keeps the new password until the next `just fresh`.

In a browser, sign in as `adam` and as `felix` in separate sessions. As Adam choose **Make link for felix**, enter Adam's password under **Your own password** and choose **Make link**. Open the address in **Link for felix** in a third session, fill **New password** and choose **Set password**. It says **Your new password is set**, and Felix's open page changes to **Your session ended. Sign in again.** without a reload.

### The first account

This needs an empty instance, so do it last. `just --yes reset-db` deletes the development database.

```sh
just stop
just --yes reset-db
```

Start `just dev` in the background and wait until `just snowblocks api getReadiness` says `setup_required`. Then get a code. Use it here or in the browser, because it works once:

```sh
CODE=$(just setup-code | sed -n 's/^Open \(.*\) privately.*/\1/p')
echo "quiet harbour lantern 9" | just snowblocks api claimInstance --username ines --email ines@fern.example --code "$(cat $CODE)" --password -
rm $CODE
rmdir $(dirname $CODE)
just snowblocks api getReadiness
```

It says `claimed`. A second `claimInstance` is refused with `claimed`.

In a browser, the page **Set up Snowblocks** asks for **Setup code**, **Username**, **Email address** and **Password**. **Create account** leads to **Name your workspace**, and that to **Get started** in the new workspace.

`just stop` and `just fresh` bring the seeded people back.

## Gotchas

- `doctor` says `not_seeded` on an empty instance and on one you set up by hand. That is right here.
- A password needs 15 characters, also in tests.
- The address of a link is `listAccounts`' `reset_address`, then `#INSTANCE_ID.SECRET`. The page takes the secret out of the address at once, so a reload shows the page without a link.
- An administrator cannot make a link for an administrator. `just recover-admin` is for that. It asks for a password at the terminal.
