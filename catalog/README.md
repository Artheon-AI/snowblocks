# Ready-made apps

[currencies.json](currencies.json) beside them has the code of each currency that a workspace can count in. The server and the web client read it.

[file-limit.json](file-limit.json) gives the maximum size of one upload in bytes. The command line and server read the same number. People see “25 MB”.

The apps that people can add as a block without looking anything up. The server, the web client and the command line all read [apps.json](apps.json), so it changes only with a new version of Snowblocks. [ADR 8](../docs/adr/0008-app-list.md) says why.

| Field | What it holds |
| --- | --- |
| `id` | What a block remembers. It stays for good |
| `name`, `short` | The name, and a shorter one for where that does not fit |
| `job`, `about` | One of `jobs`, and a few words on what the app does |
| `also` | Other names that people search for |
| `address` | Where it opens for someone who is signed in, never a marketing page |
| `ask` | In place of `address`, the part that differs for each customer: what its vendor calls it, an example, what follows it and where to find it. With `hosted`, people also run the app on a server of their own, at any address |
| `logo`, `fit` | A file in [logos](logos), and how much of its plate the logo takes, so that all look one size. 1 or more fills it. A full square takes exactly 0.64 and gets round corners |
| `offered` | Whether it can be added |

**To add an app**, put it in `apps.json` with its logo, name the source of the logo below, and add its ID and file to [shipped.json](shipped.json).

**To stop offering one**, set `offered` to `false` and leave the rest. Its blocks keep working, with their logo.

**Never delete an ID or a logo, or give it to another app**, because blocks of people have it. A newer logo replaces the file under the same name. `just check-catalog` compares the list with `shipped.json`, where lines are only ever added.

## Where the logos are from

The names and logos here belong to their owners. They show which app an external block opens, and imply no endorsement by those owners and no partnership with them.

Each file is the vendor's current logo in full colour and unaltered. Those marked "scaled" were only made smaller. Fetched on 24 and 25 December 2026.

| File | From |
| --- | --- |
| `apollo.png` | apollo.io, touch icon |
| `asana.png` | Asana's own app icon in the App Store |
| `attio.png` | attio.com, organisation logo in the site's own media library |
| `buffer.svg` | buffer.com/icons/buffer-icon.svg |
| `cal.png` | cal.com/icon.png |
| `calendly.svg` | calendly.com/media/favicon/icon.svg |
| `canva.png` | static.canva.com, web app icon |
| `clay.png` | clay.com, site icon, scaled |
| `clickup.svg` | clickup.com, the symbol in the site's own header |
| `confluence.png` | Confluence's own app icon in the App Store, scaled |
| `github.svg` | github.githubassets.com/favicons/favicon.svg |
| `gmail.svg` | gstatic.com product logos, as on workspace.google.com |
| `google-ads.svg` | gstatic.com product logos, as on business.google.com |
| `google-calendar.svg` | gstatic.com product logos, as on workspace.google.com |
| `google-drive.svg` | gstatic.com product logos, as on workspace.google.com |
| `heyreach.png` | heyreach.io, site icon, scaled |
| `highlevel.png` | HighLevel's own app icon in the App Store |
| `hubspot.png` | hubspot.com, site icon |
| `instantly.png` | instantly.ai, site icon |
| `jira.png` | Jira's own app icon in the App Store |
| `lemlist.svg` | app.lemlist.com, app logo |
| `linear.svg` | linear.app/static/favicon.svg |
| `linkedin.svg` | content.linkedin.com, site icon. Stands for LinkedIn Campaign Manager |
| `linkedin-sales-navigator.png` | Sales Navigator's own app icon in the App Store, scaled |
| `make.png` | Make's own app icon in the App Store, scaled |
| `meta-ads-manager.png` | Meta Ads Manager's own app icon in the App Store, scaled |
| `n8n.svg` | github.com/n8n-io/n8n, documentation site icon |
| `notion.svg` | notion.com, shared logos |
| `outlook.svg` | res.cdn.office.net, Microsoft's brand icons |
| `pipedrive.png` | pipedrive.com, site icon |
| `salesforce.svg` | wp.sfdcdigital.com, the logo in the header of salesforce.com |
| `slack.svg` | a.slack-edge.com, the logo in the header of slack.com |
| `stripe.svg` | stripe.com, site icon |
| `twenty.svg` | github.com/twentyhq/twenty, website logo |
| `webflow.png` | webflow.com, touch icon |
| `zapier.png` | zapier.com, site icon, taken out of its .ico file |
