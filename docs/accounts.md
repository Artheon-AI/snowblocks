# Look after accounts

Every Snowblocks instance has its own accounts. Someone with an account at two instances has two passwords, and what happens to one changes nothing about the other. [ADR 4](adr/0004-accounts-and-sign-in.md) says why it works like this.

## Set it up

People can do everything here without email. With it they can help themselves:

1. Set up a mail server as in [Send email](../README.md#send-email), and `SNOWBLOCKS_PUBLIC_ORIGIN`, because links lead there.
2. Add your own address under **Settings → You** and type the code that arrives. **Do this first if you are the only administrator.** Otherwise only the computer that runs Snowblocks gets you back in.
3. Ask everyone else to do the same. **Settings → Snowblocks instance → Accounts** says who has a confirmed address. It never shows the address.

An address counts only after its owner typed the code. That goes for the one that was entered at the first setup too.

## After an update from an earlier version

Everyone stays signed in, and every password, invitation and session works as before. Nobody has a confirmed address yet, so ask people to confirm one. The database moves forward by itself, and an earlier build refuses to start on it.

## Someone forgot their password

| Who | What to do |
| --- | --- |
| Anyone with a confirmed address | Select **Forgot your password?** on the sign-in page. The link works once, for an hour |
| Anyone else | An instance administrator selects **Make link** beside their name under **Settings → Snowblocks instance**, in a browser, and gives them the link. It works once, for 24 hours. An administrator without a workspace finds **Accounts** on the page that opens after they sign in |
| An instance administrator without a confirmed address | [Recover it](../README.md#recover-administrator-access) on the computer that runs Snowblocks |

Send a link only to the person it is for, in a way you already use with them. Call them if you are not sure that they asked: whoever has the link can set the password. A newer link that you make ends the one before, and **Cancel link** ends it at once. A link by email works until a newer one was handed to the mail server, so one that could not be sent takes nothing away.

The page says the same for every username, so it does not tell you that a name is wrong. It only refuses what cannot be a username, such as an email address. The request is saved before the page answers and looked up afterwards, so a restart does not lose it. After an hour it is dropped.

If no email arrives, check that the person has a confirmed address, then look for **The mail server is ready** in the log. A new link can be asked for after five minutes, and at most ten times a day.

## What ends which session

| What happened | What ends |
| --- | --- |
| Someone changes their password | Every other session of theirs, in browsers and desktop apps, and every link to set a new one. The device they used stays signed in |
| A new password is set with a link | Every session of theirs |
| `just recover-admin` | Every session of that administrator |
| An administrator makes or cancels a link | Nothing |

A page that is open hears of it at once, and says that the session ended. A change that was not saved there yet is lost.

## What an administrator can and cannot do

An instance administrator can make and cancel a link for anyone who is not an administrator. They need their own password for making one. They cannot see or choose a password, see an address, or do any of this to another administrator.

They could use a link they made. Nothing can prevent that, so it is never hidden. The person finds it for 30 days under **Recent changes** in their settings, and gets an email if they confirmed an address. What happened several times in a day is one line with a count, so nothing can push it out of the list. The Owner and Admins of their workspaces see beside their name for 30 days that a new password was set with a link, and from whom, or that it was replaced on the computer that runs Snowblocks.

The Owner and Admins of a workspace cannot do anything to an account. They can remove someone from the workspace.

## You suspect that someone got in

**One account.** Its owner changes the password under **Settings → You**. If they cannot sign in, make them a link. Either signs out whoever else is there. Then they check that the email address is still theirs, because a link goes there, and look at **Recent changes**. Removing an address sends a message to it. Check in each workspace whether invitations are open that nobody knows, and revoke them.

**An administrator's account.** Do the same, with `just recover-admin` if necessary. Then cancel every link under **Accounts** that you did not make, and look at what was done with the account:

```sql
SELECT e.at, a.username, e.what, b.username AS by
FROM account_events e
JOIN accounts a ON a.id = e.account_id
LEFT JOIN accounts b ON b.id = e.by
ORDER BY e.at DESC LIMIT 100;
```

**The whole instance, or a copy of its database.** Someone who has the database can try to guess passwords from it, for as long as they like. It has no password, link, code or session in a form that works by itself.

1. Close the way they got in.
2. Stop Snowblocks and run the statements of step 3 in [Go back to a copy](restore.md). They sign out everyone and end every open link.
3. If they had the files of the server too, replace the password of the mail server.
4. Replace the password of every instance administrator with `just recover-admin`. Do it before you start Snowblocks, because a password that was guessed works again from then on. It needs only the database.
5. Start Snowblocks and ask everyone to change their password.
6. Ask everyone to confirm their email address again. Until they do, no link goes there.
7. Invite again whoever has not joined yet. The invitations that were open have ended.

## Limits

These are counted in the database, so a restart forgets none of them.

| What | How often |
| --- | --- |
| Signing in to one username | 6 failed attempts in a minute, whoever makes them |
| Entering the current password when signed in | 6 failed attempts in a minute for that person |
| Setting a password with one link that works | 6 failed attempts in a minute |
| Signing up with one invitation | 6 failed attempts in a minute, 20 in a day. A new invitation works at once |
| Links by email for one account | One in 5 minutes, 10 in a day |
| A code for an email address | 5 tries and 30 minutes for each. 3 codes in a minute, 10 in a day |
| Links that are not real | 30 in a minute for the whole instance |

A stranger can therefore keep someone from signing in for as long as they keep trying the name, and can use up the links for a day. Sessions that are open go on working, and an administrator can still make a link. Put a [limit by network address](#limit-strangers-in-the-proxy) into your HTTPS proxy if that happens.

Checking a password takes memory and processor time on purpose, so only four are checked at once: two for sign-ins, and two for people who have shown a session, a link, an invitation or a setup code that works. In each group up to 64 wait, for at most four seconds. Whoever does not get their turn reads that the instance is busy, nothing happened, and the attempt does not count. Many sign-ins cannot keep someone from changing a password or using a link.

After 60 failed attempts to sign in within a minute, whatever the names, every sign-in waits four seconds longer. Strangers can then test at most 16 passwords in a second. If they send more than that, others who sign in read that the instance is busy too. Your proxy [has to stop them](#limit-strangers-in-the-proxy).

### Limit strangers in the proxy

This allows each network address 20 attempts at once and 20 more a minute, and leaves the rest of Snowblocks alone. People behind one shared address count together, so raise the numbers for a large office. Whoever goes over reads that there were too many attempts and to wait a minute.

With nginx, the first line goes beside the `server` block and the rest into it:

```nginx
limit_req_zone $binary_remote_addr zone=snowblocks:10m rate=20r/m;

proxy_set_header Host $http_host;
location ~ ^/api/(claim|sign-in|password/|invitations/) {
    limit_req zone=snowblocks burst=20 nodelay;
    limit_req_status 429;
    error_page 429 = @limited;
    proxy_pass http://127.0.0.1:3001;
}
location @limited {
    default_type application/json;
    return 429 '{"error":"rate_limited"}';
}
```

Caddy needs a build with the [caddy-ratelimit](https://github.com/mholt/caddy-ratelimit) module. Add this to the block of the site. It allows 20 attempts in any minute:

```caddyfile
@strangers path /api/claim /api/sign-in /api/password/* /api/invitations/*
rate_limit @strangers {
    zone snowblocks {
        key {remote_host}
        events 20
        window 1m
    }
}
handle_errors 429 {
    header Content-Type application/json
    respond `{"error":"rate_limited"}` 429
}
```

### What a stranger can still learn

The answer to **Forgot your password?** is the same for every name and takes the same time, because nobody has looked for the account yet. The instance looks the names up afterwards, one after another. Once none is left, it pauses for at least a second before it looks again. A name that gets an email makes it work a little more in that moment. Someone who measures very often and very exactly on a quiet instance might notice that. It says at most that an account has a confirmed address.

Whoever has a working invitation can find out whether a username is taken, 20 times a day.

## Try it with real email

1. Set up the mail server and restart. The log says **The mail server is ready**.
2. Under **Settings → You**, add your address. Type the code from the message.
3. In another browser select **Forgot your password?** and enter your username. Open the link from the message and set a new password.
4. The first browser says that its session ended. Sign in with the new password. A message says that your password changed.
5. Open the link again. It says that it was already used.
