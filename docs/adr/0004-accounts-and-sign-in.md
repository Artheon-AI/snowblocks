# 4. Accounts and sign-in

Date: 2026-12-22. Status: accepted.

## Context

People had an account with a password and sessions they could end one by one. Nobody could change a password, and only an administrator with access to the host could replace a forgotten one. Many instances send no email, and a founder who runs one alone must never be locked out for good.

We compared the Rust libraries and eleven self-hosted products, and read NIST SP 800-63B-4, OWASP ASVS 5.0 and RFC 9700.

## Decision

**We keep our own accounts and sessions in PostgreSQL.** Passwords are hashed with the `argon2` crate at its defaults, which are OWASP's minimum. A session is 128 random bits, kept only as a SHA-256 digest, and ending it deletes its row. The desktop app gets a session of its own through the browser, as before. It shows how the account is, but passwords are typed only in the browser, so the app can send no request that needs one.

| Alternative | Why not |
| --- | --- |
| axum-login with tower-sessions | It has no password change or reset. Its PostgreSQL store needs a second driver, keeps session IDs as they are, and saves with an upsert, so a request that is under way can bring back a session that was ended |
| JWT | A token cannot be ended without looking it up, and that lookup is all a JWT would save |
| Another server for sign-in, such as Kanidm or Rauthy | One more thing to run for a founder who has one computer. OpenID Connect can be added beside passwords |
| A rate limit crate | They count in memory, so a restart forgets. Most count by network address, which behind a proxy is the same for everyone |
| A password strength crate | At 15 characters it adds little. A short check refuses the obvious ones |

### A password changes in one place

`set_password` in [022_passwords.sql](../../apps/server/migrations/022_passwords.sql) is the only way, for a person, a link and the operator. In one transaction it replaces the hash, ends sessions, voids open links and codes, and writes down what happened.

- **Change it** in **Settings → You** with the current password. Every other session ends, in browsers and desktop apps. The one that was used stays, because the person is there and may have unfinished work.
- **Forgot it, with email.** The person enters their username. The answer is the same for every name. The request is saved first, as a digest of the name, and the account is looked up afterwards, one name after another. Once no name is left, the instance pauses for at least a second before it looks again. So the time of an answer says nothing about a name, and a restart loses no request. A link goes only to an address that its owner confirmed. It works for an hour, once, and until a newer one was sent. One that could not be sent ends nothing. Opening it spends nothing, because mail scanners open links.
- **Forgot it, without email.** An instance administrator makes a link that works for a day and hands it over. They confirm that with their own password. They never see or choose anyone's password, and cannot do this for another administrator.
- **An administrator who forgot theirs** uses their confirmed address, or `just recover-admin` on the host.

A reset ends every session and signs nobody in.

### An administrator is seen, not stopped

Whoever makes a link could use it. Whoever runs the host can do anything. We cannot prevent that, so we show it: in the person's own account history for 30 days, by email if they confirmed an address, and for 30 days beside their name to the Owner and Admins of their workspaces. An Owner or Admin of a workspace cannot reset anyone, because an account can belong to several workspaces.

### Email addresses

An address counts once its owner typed a code that was sent there, on a page that is signed in. A link would let the owner of a mistyped address confirm it. Setting or removing an address needs the password. Addresses from before this decision are not confirmed.

All mail goes through the queue that sends invitations.

### Limits are kept in the database

A name can be tried six times a minute, whoever tries. The count is taken before the password is checked, so attempts at the same moment share it, and a restart forgets nothing. Changing a password has a count of its own, so a stranger who tries a name cannot block its owner there.

### Strangers wait apart from the others

Argon2 takes memory and time on purpose, so the instance bounds how much of it happens at once. One queue for everyone let a slow flood of sign-ins keep people from changing a password or using a link. There are two: one for sign-ins, one for whoever has shown a session, a link, an invitation or a setup code that works. Each has 64 places and does two at a time. A full queue has one answer everywhere, which says that nothing happened.

Nobody holds a database connection while they wait or while a password is checked. After 60 failed sign-ins in a minute each sign-in waits four seconds in its place in the queue, and not in one of the two slots. With 64 places that is at most 16 passwords a second from strangers. We accept that a faster flood also turns away others who sign in. A limit by network address belongs in the proxy, which knows the address.

## Consequences

- A stranger can slow down sign-in for one username. We never lock an account, because that would give strangers a way to keep people out.
- With a working invitation someone can still find out whether a username is taken, up to 20 times a day.
- Someone without a confirmed address or an administrator to ask has only the operator of the host. We left out recovery codes. We would add them together with a second factor, which needs them.
- Passkeys, one-time codes and OpenID Connect fit beside this. Each ends in the same session, and none needs another table for sessions.
