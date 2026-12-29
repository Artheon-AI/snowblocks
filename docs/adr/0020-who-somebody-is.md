# 20. An address belongs to one contact or company

Date: 2026-12-27. Status: accepted.

## Context

People type somebody in, an agent adds them, an import brings them, and later a mail comes from them. All of these have to find the same contact. [ADR 14](0014-groundwork-of-native-blocks.md) says that an email address or a LinkedIn profile decides who it is, and the web domain which company. This record says how. Merging and leads are not built yet.

## Decision

**One table holds what identifies somebody:** email addresses, LinkedIn profiles and web domains. Each belongs to one contact or company of a workspace. PostgreSQL enforces it, so two people who add the same person at the same moment get one contact.

**How it is written does not count.** Capital letters, `www` and the two spellings of an international domain are the same. Dots and what follows a `+` in an email address do count, because not every mail service ignores them. The record also keeps what was typed, and shows that.

**A company shows its website and is found by its domains.** The website is what somebody typed. The domain in it identifies the company, and it can have more of them. A subdomain is another domain. Another website adds its domain and leaves the old one, because mail still comes from there. A company can have email addresses too, such as `info@`.

**Some domains identify nobody.** These are free mail services, and hosts that many companies share, such as a social network or a site builder. One list in the code names them, each with its reason. A website at such a host is saved and identifies nobody, and the host alone is refused as a domain.

**A phone number or a name only suggests a duplicate.** Numbers are in a table of their own and can repeat. They are alike when their last nine digits are the same. Names are compared without accents and capital letters, and those of companies also without legal forms such as Ltd. Two contacts with the same name at different companies are no duplicates.

**A person is warned before, an agent is told after.** Somebody with an address that is taken cannot be added, whoever asks, and the answer names the record that has it. If somebody only looks alike, or is in the trash, a person sees it in the window and decides. For an agent and the command line the record is added, and the answer lists the similar ones, each with its ID, why it is alike and since when it is in the trash. Up to five are named, and those in the trash come last. An argument to add it anyway would soon be passed every time, and an addition can be undone.

### What the trash does

A record in the trash does not hold its addresses, so somebody can be added again. It only remembers them, in the same table. If it comes back and an address is taken, it comes back without it, and the answer says who has it. The history says what it lost. If two come back at once and remember the same address, the first one gets it.

A contact keeps the link to a company in the trash, and does not show it. When the company comes back, so does the link. Erasing the company removes the link.

### The company of a new contact

**A new contact is linked to the company with the domain of their email address, always.** If there is none, Snowblocks creates it, and calls it what stands before the ending of the domain: Northwind for `northwind.co.uk`. A switch in the settings of the CRM turns off only the creating, and it starts on. Whoever adds somebody can also say that this one has no company. It works the same for people, agents and the command line, and the answer says what happened. An address that a contact gets later links nothing.

**A company that somebody only names is added when they say so.** In the app that is the line **New company “Fjelpost”**, which comes once the server answered that nobody has the name. In a command or a tool the name goes into a word of its own, `new_company`. A name in the usual field that nobody has is refused with the closest ones and that word, because a slip of the pen would otherwise become a company.

| Alternative | Why not |
| --- | --- |
| Addresses as fields of the contact | Nothing stops two contacts with one address, and a company or a lead cannot share the rule |
| Decide by name and company | Two people with one name work at the same company, and people change companies |
| Treat a subdomain as its company | A shop at a host, or a university and its hospital, would be one company |
| Keep the address while the record is in the trash | Nobody could add the person again, and few would know why |

## Consequences

- Merging moves the addresses to the record that stays. The other one points to it, and its page leads there.
- A lead will use the same table, so that a reply finds the person whether they are a lead or a contact.
- The list of shared domains is never complete. A company with a wrong domain is repaired by hand.
- Two people who share one address, such as a couple, need another address for one of them.
