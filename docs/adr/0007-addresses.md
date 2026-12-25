# 7. An instance opens at its IP address, and beside it at a domain

Date: 2026-12-24. Status: accepted.

## Context

A server answered only at one address that its operator had set, and that had to be a name. So nobody could open a new server before they had bought a domain and set it up, or put everyone on a private network. A domain is easier to remember and to hand out, but nobody has it on the first day.

Since January 2026 Let's Encrypt issues certificates for public IP addresses, and Caddy gets and renews them by itself. We read how Coolify, Dokploy, Chatwoot, n8n, Cloudron and Nextcloud All-in-One go from an IP address to a domain. We found none that sends people from the one to the other, and only Nextcloud proves first that the domain leads to this very installation.

## Decision

**An instance has an address that its operator sets, which may be a public IPv4 address, and a domain that an instance administrator adds in the app. It answers at both.** The address is configuration, because the server has to know it before anyone can sign in. The domain is data, and it counts without a restart.

There is a domain only beside a public IPv4 address. An operator who set a name, or nothing, has decided where the instance opens. A domain in the database does not count there, so a copy that someone opens only on their own machine hands out no links to the real one.

New links to join or to set a password lead to the domain once there is one. A link that signs in a terminal or the desktop app stays at the address that asked for it, because both refuse one that leads elsewhere. Each address has sessions of its own, and none is ever carried to the other. An [agent](0011-agents.md) is connected to one address too, and has to be allowed again at the other.

| Alternative | Why not |
| --- | --- |
| The domain replaces the address | Every browser, desktop app and terminal would have to move at the same moment. If the record goes wrong, nobody gets in to correct it |
| The operator sets a list of addresses | Whoever wants a domain would need the machine and a restart |

### The one who adds a domain proves it

A domain counts only once it leads to this very instance. The server connects to nothing to find out. It says a secret at the domain, for ten minutes and only there, and the administrator's browser or terminal fetches it and brings it back.

| Alternative | Why not |
| --- | --- |
| The server fetches the domain itself | It would connect to wherever a person tells it to, and need rules for private addresses, redirects and names that change in between. Many servers cannot reach their own public address either |
| Only look at the DNS record | It says nothing about the proxy and the certificate, which people need as well |
| Trust the ID that the domain answers with | Anyone can say an ID. It is public |

This proves that requests to the name reach this instance, and nothing about who stands in between. Someone else who holds the name can pass them on, and then sees what people send there, passwords too. The administrator types the name, and it has to be their own. That is the same trust that everyone puts in whoever runs their domain and their proxy.

The page looks only after the person says that the record is there. A name that is looked up too early is remembered as missing on the way, for up to an hour.

### Certificates stay with the proxy

Caddy gets a certificate for a name when someone opens it, and asks Snowblocks before that whether the name is one of ours. The answer is yes for the two addresses and for a domain that is being checked. Only the machine itself is answered, and nobody whose request a proxy marks with `X-Forwarded-For`, as Caddy does. So nobody can make the server ask for certificates by inventing names, or find out here which domain it has.

### Two addresses are not two instances

An ID that an address claims is no reason to trust it, as [ADR 2](0002-instance-connections.md) says. After a login at a second address of an instance, the command line asks the sign-in that it already had, at its own address, whether the new one is right. Only then its commands go on there. The desktop app keeps one connection for each instance. It says that both addresses can work and lets the person choose.

## Consequences

- An instance without a domain needs ports 80 and 443 on a public IPv4 address, and a proxy that can get a certificate for it.
- Whoever goes on at the domain signs in there once more.
- A session does not know at which address it began. One from a domain that was changed or removed still counts at the IP address, until it ends after 30 days or someone ends it under **Settings → You**. Browsers would send it to whoever has the name next, so keep a name for a month before you give it away. We leave it at that, because a session that is bound to an address would need this in every way to sign in. The access of an agent is bound to one: it says from the start which address it is for, and counts nowhere else. If a domain is removed, the agents there stop working.
- Someone at the domain while it is removed or changed is led on by their own page. Everyone else finds the instance at its IP address.
- The domain comes back with a [copy of the database](../restore.md). The address does not.
- The page shortens the name of the record to what most domain providers expect. That guess is wrong for a part of a domain with records of its own and under rare endings. The full name is above it.
