# 7. An instance opens at its IP address, and beside it at a domain

Date: 2026-12-24. Status: accepted.

## Context

A server answered only at one address that its operator had set, and that had to be a name. So nobody could open a new server before they had bought a domain and set it up, or put everyone on a private network. A domain is easier to remember and to hand out, but nobody has it on the first day.

Since January 2026 Let's Encrypt issues certificates for public IP addresses, and Caddy gets and renews them by itself. We read how Coolify, Dokploy, Chatwoot, n8n, Cloudron and Nextcloud All-in-One go from an IP address to a domain. We found none that sends people from the one to the other, and only Nextcloud proves first that the domain leads to this very installation.

## Decision

**An instance has an address that its operator sets, which may be a public IPv4 address, and a domain that an instance administrator adds in the app. It answers at both.** The address is configuration, because the server has to know it before anyone can sign in. The domain is data, and it counts without a restart.

New links to join or to set a password lead to the domain once there is one. A link that signs in a terminal or the desktop app stays at the address that asked for it, because both refuse one that leads elsewhere. Each address has sessions of its own, and none is ever carried to the other.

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

The page looks only after the person says that the record is there. A name that is looked up too early is remembered as missing on the way, for up to an hour.

### Certificates stay with the proxy

Caddy gets a certificate for a name when someone opens it, and asks Snowblocks before that whether the name is one of ours. The answer is yes for the two addresses and for a domain that is being checked. Only the machine itself is answered, and nobody whose request came through a proxy. So nobody can make the server ask for certificates by inventing names.

### Two addresses are not two instances

An ID that an address claims is no reason to trust it, as [ADR 2](0002-instance-connections.md) says. After a login at a second address of an instance, the command line asks the sign-in that it already had, at its own address, whether the new one is right. Only then its commands go on there. The desktop app keeps one connection for each instance. It says that both addresses can work and lets the person choose.

## Consequences

- An instance without a domain needs ports 80 and 443 on a public IPv4 address, and a proxy that can get a certificate for it.
- Whoever goes on at the domain signs in there once more.
- Someone at the domain while it is removed or changed is led on by their own page. Everyone else finds the instance at its IP address.
- The domain comes back with a [copy of the database](../restore.md). The address does not.
