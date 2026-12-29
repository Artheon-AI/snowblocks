# 4. Accounts and sign-in

Date: 2026-12-22. Status: accepted. Changed on 2026-12-23: Snowblocks sends no email any more. Changed on 2026-12-24: the command line signs in too. Changed on 2026-12-25: an instance can have several administrators.

## Context

People had an account with a password and sessions they could end one by one. Nobody could change a password, and only an administrator with access to the host could replace a forgotten one. A founder who runs one alone must never be locked out for good.

We compared the Rust libraries and eleven self-hosted products, and read NIST SP 800-63B-4, OWASP ASVS 5.0 and RFC 9700.

## Decision

**We keep our own accounts and sessions in PostgreSQL.** Passwords are hashed with the `argon2` crate at its defaults, which are OWASP's minimum. A session is 128 random bits, kept only as a SHA-256 digest, and ending it deletes its row. The desktop app and the [command line](0006-command-line.md) each have a session of their own. The command line gets it through the browser. In the desktop app people create an account, sign in, join and set a new password [without a browser](0002-instance-connections.md). Its native part sends the password and keeps it nowhere. The app can send no other request with a password, so someone who is signed in changes their address and password in the browser.

**A browser keeps its session in a cookie that no page can read.** At an HTTPS address its name begins with `__Host-`, so that no other name of the same domain can set it. Safari keeps no such cookie on a page without a certificate. At `http://127.0.0.1` and `localhost` it is therefore an ordinary one. Another program of the same machine could always answer there, so nothing is lost by it, and at every other address an ordinary one does not count.

**Only a session of a browser lets another one in**, such as that of a terminal or an agent. A session that the desktop app asked for says so from the start, with a proof that only the app knows. The same proof replaces a session whose answer got lost, so none is left that nobody has. The command line needs no password to sign in. It asks for one only where the browser does too, such as for a new password, and never takes it as an argument.

| Alternative | Why not |
| --- | --- |
| axum-login with tower-sessions | It has no password change or reset. Its PostgreSQL store needs a second driver, keeps session IDs as they are, and saves with an upsert, so a request that is under way can bring back a session that was ended |
| JWT | A token cannot be ended without looking it up, and that lookup is all a JWT would save |
| Another server for sign-in, such as Kanidm or Rauthy | One more thing to run for a founder who has one machine. OpenID Connect can be added beside passwords |
| A rate limit crate | They count in memory, so a restart forgets. Most count by network address, which behind a proxy is the same for everyone |
| A password strength crate | At 15 characters it adds little. A short check refuses the obvious ones |

### An account has two ways to say who signs in

An account has a username and an email address, and both are required. Either signs in, so forgetting one locks nobody out. A username has no `@`, so the two never collide. Both are unique whatever the letter case.

An address is a name and nothing else. Nothing is sent to it, so nobody confirms it and the app never says that it is confirmed. Changing it needs the password and ends no session. One check, `valid_email`, decides what an address is. It takes ASCII only, so that comparing the letter case does not depend on the locale of PostgreSQL. Browsers turn other domains into ASCII themselves.

### What people are called is a third thing

A username is made for typing: ASCII, unique and fixed. People are not called that. So an account also has a name of 1 to 100 characters in any script, which its person changes without a password, because it opens nothing.

Names are not unique. A rule against taken ones would tell everyone who has an account, and two people can have the same one. The username tells them apart. It stands beside the name wherever somebody decides who gets in or what a person may do: at members, invitations, accounts and the handing over of a workspace. The API, the command line and agents always have both. The one exception is a name that is the username in other letter cases.

On everything about records, such as the owner of a deal or who changed it, the name stands alone. It is read a hundred times a day, and nobody gets access through it. The username joins it there only if two people who can appear in the workspace have the same name, also when one of them has left.

Characters that nobody sees or that turn the text around are refused, because with them a name could pass for another line or cover the username. Letters that look alike are not, for the same reason that names are not unique.

### A photo is a file from a stranger

Anyone with an account can send a photo, and the Owner or an Admin a picture of their workspace. Decoders of images have a long history of holes, and a small file can unpack to gigabytes. So the server never keeps or serves what it was sent. It decodes the file in Rust, within limits of bytes, pixels, memory and passes that it checks before it decodes, one file at a time, and draws a small square of its own. What a camera wrote into the file, such as the place, is gone with the rest. SVG is refused, because it is a program and no picture.

The small copies are in PostgreSQL. A backup then has them, access is one query, and an instance needs no folder or storage beside its database. They have no public address: a picture is loaded like any other data, by someone who may see it at that moment.

### A password changes in one place

`AccountTurn::set_password` in [turn.rs](../../apps/server/src/accounts/turn.rs) is the only way, for a person, a link and the operator. It holds the account, so a sign-in or another change at the same moment waits and then sees the new password. In one transaction it replaces the hash, ends sessions, ends an open link, and writes down what happened.

- **Change it** in **Settings → You** or in a terminal, with the current password. Every other session ends, in browsers, desktop apps and terminals. The one that was used stays, because the person is there and may have unfinished work.
- **Forgot it.** An instance administrator makes a link that works once, for a day, and hands it over. Opening it spends nothing, because chat apps open links to show a preview. They confirm that with their own password. They never see or choose anyone's password.
- **An administrator who forgot theirs** gets a link from another one. Whoever is the only one uses `snowblocks server recover` on the host, or `just recover-admin` in a checkout.

A reset ends every session and signs nobody in.

### Several people can administer an instance

An instance with one administrator depends on one person, and on the host when that person is locked out. So administrators have the same powers, also over each other: each can make a link for another one, make someone an administrator and end that. There is no first among them. A rank would need rules of its own, and whoever has it would again be the one nobody can help.

- **It opens no workspace.** Access comes only from a membership, so an administrator sees the workspaces that they belong to and no others.
- **Making and removing one needs your own password**, as making a link does. A browser that was left open is not enough. Someone who stops does the same.
- **One always stays, and PostgreSQL decides it.** A trigger refuses the change that would leave none. Two who stop at the same moment each see that the other one is still there, so a check in the server alone would let both go. The trigger holds the row of the installation while it looks, so they follow each other.
- **Two who act on each other do not wait for each other for good.** `AccountTurn::take_with` holds both accounts in the same order for everyone, and then looks again whether the one who asks still is an administrator.
- **Links end with the powers of whoever made them.** Otherwise a removed administrator could still use a link that they made for a colleague, and be that colleague.
- **Nobody makes a link for themselves.** They know their password and change it in Settings, which keeps this device signed in.

The cost is that any administrator can remove all the others. It is written down for each of them, and the operator of the host can still set the password of whoever is left, with the same commands.

### An administrator is seen, not stopped

Whoever makes a link could use it. Whoever runs the host can do anything. We cannot prevent that, so we show it: in the person's own account history for 30 days, and as long beside their name to the Owner and Admins of their workspaces. An Owner or Admin of a workspace cannot reset anyone, because an account can belong to several workspaces.

### People hand over links

The first version of this decision sent email through the operator's mail server: invitations, links for a new password, codes that confirmed an address, and notices. We took all of it out before the first release.

- An instance is mostly one team whose members already talk to each other. A copied link takes them one message, and works on every instance from the first minute.
- Every operator had to set up a mail server, and each rule had to work with and without one. The queue, its retries, the codes and their failures were a large part of the code and of what could go wrong.
- A link that anyone could ask for by name needed care so that it did not tell strangers who has an account. Now **Forgot your password?** is one text for everyone. It sends nothing to the instance.

The cost is that someone waits for a person, and an administrator who works alone needs the machine that runs Snowblocks. No address has to be confirmed, because nothing is sent to one.

### Limits are kept in the database

An account can be tried six times a minute, whoever tries and with whichever name. The count is taken before the password is checked, so attempts at the same moment share it, and a restart forgets nothing. Changing a password has a count of its own, so a stranger who tries a name cannot block its owner there.

Two counts make that work without telling anything. One is for the name as it was typed, and says that there were too many attempts, whether or not the name exists. The other is for the account. When only that one is used up, the password is not checked and the answer is the one for a wrong password. Otherwise someone could try a username and an address in turn and learn that they belong to one account. The cost is that the owner can read for up to a minute that a right password is wrong, so the message says to wait after several tries.

### Strangers wait apart from the others

Argon2 takes memory and time on purpose, so the instance bounds how much of it happens at once. One queue for everyone let a slow flood of sign-ins keep people from changing a password or using a link. There are two: one for sign-ins, one for whoever has shown a session, a link, an invitation or a setup code that works. Each has 64 places and does two at a time. A full queue has one answer everywhere, which says that nothing happened.

Nobody holds a database connection while they wait or while a password is checked. After 60 failed sign-ins in a minute each sign-in waits four seconds in its place in the queue, and not in one of the two slots. With 64 places that is at most 16 passwords a second from strangers. We accept that a faster flood also turns away others who sign in. A limit by network address belongs in the proxy, which knows the address.

## Consequences

- A stranger can slow down sign-in for one account. We never lock an account, because that would give strangers a way to keep people out.
- With a working invitation someone can still find out whether a username or an address is taken, up to 20 times a day. Someone who is signed in can do the same with addresses.
- Nobody can reset their own password. They need an administrator, and the only administrator needs the host. We left out recovery codes. We would add them together with a second factor, which needs them.
- Passkeys, one-time codes and OpenID Connect fit beside this. Each ends in the same session, and none needs another table for sessions.
