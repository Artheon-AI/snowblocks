# Builders: building, shipping and handing over a client app

[Market survey](../README.md) · [Business suites](../systems/business-suites.md) · [Documents and approvals](../blocks/documents.md) · [Local-first software](../systems/local-first.md)

Researched 13 December 2026. This chapter follows one job through six products: an agency or small studio builds a **client approval app**, ships it to the client's staff, changes it safely, exports it and hands it over. The products are Retool, Appsmith, Lovable, Replit, and two extension marketplaces (VS Code Marketplace, Raycast Store), which distribute packaged extensions instead of hosted apps.

Source labels:

- **[docs]**: the vendor's current help or developer docs. They carry no dates, so they describe the product as of December 2026.
- **[changelog]**: a dated vendor release note or GitHub release.
- **[vendor]**: vendor marketing or a vendor employee's post. It describes intent, not measured behaviour.
- **[forum]**: a dated thread on a vendor community forum or GitHub.
- **[HN]**: a dated Hacker News thread. Comments there are opinions unless they say otherwise.
- **[3p]**: third-party reporting, research or pricing guides. Pricing guides published by competitors are marked **[3p, competitor]**.
- **[X]**: a post on X found during discovery. It was not independently verified and counts as anecdote.
- **[measured]**: a number computed for this chapter from public data. The method is given.
- **[inference]**: a conclusion drawn from the sources, not stated in them.

---

## 1. The reference job

A "client approval app" here means a small web app with these parts:

1. **Records**: deliverables (designs, copy, invoices, change requests), each with a status such as *submitted*, *changes requested* or *approved*.
2. **Two audiences**: agency staff who create and edit records, and client reviewers who see only their own organisation's records and can approve or comment.
3. **An audit trail**: who approved what and when.
4. **A life after launch**: the app is changed safely, sometimes rolled back, eventually exported or moved to the client's own account, and maintained by someone who did not build it.

Each step tests something different:

- **Who can open the app?** This decides whether client reviewers need an account on the builder platform, a seat in its plan, or only a login the app itself provides.
- **Who can change it?** This covers builder roles and the controls on AI-written changes.
- **What does rollback restore?** The question is whether it restores code only, code and schema, or data too.
- **What can be exported?** That is, what still runs outside the platform.
- **What breaks when ownership moves?** Usually integrations, secrets, domains and history.

---

## 2. Product status in December 2026

| Product | What it is now | Status notes |
| - | - | - |
| **Retool** | Internal-tool platform with two app types: **Apps** (AI-built React 19/TypeScript) and **classic apps** (drag-and-drop, ToolScript). | The new app builder reached cloud instances on 28 May 2026 ([forum, Retool team](https://community.retool.com/t/retools-new-app-builder/66192)) and general availability on 28 October 2026 ([vendor](https://retool.com/resources/retool-new-app-builder-what-changes)). Classic apps remain supported. Retool staff "publicly committed to supporting classic apps for at least 2 years after the new app-builder moves to GA" ([forum, 29 Jul 2026](https://community.retool.com/t/new-app-builder-first-impressions/66338)). |
| **Appsmith** | Open-source (Apache-2.0) low-code builder, cloud or self-hosted. | Active. v2.8.1 shipped 11 Dec 2026, and v2.0 (21 May 2026) moved to MongoDB 7 and Java 25 ([changelog](https://github.com/appsmithorg/appsmith/releases)). The hosted "Appsmith AI" datasource reached end of life on 30 Sep 2026. An MCP server is in beta ([changelog v2.4](https://github.com/appsmithorg/appsmith/releases/tag/v2.4)). |
| **Lovable** | Prompt-to-app builder with built-in hosting and backend (database, auth, storage, functions). | Active and changing fast. Drafts (parallel copies of a project) were announced in November 2026 ([HN, 17 Nov 2026](https://news.ycombinator.com/item?id=50531009); [docs](https://docs.lovable.dev/features/drafts.md)). |
| **Replit** | Prompt-to-app builder (Agent) with hosting, managed Postgres and a team workspace. | Active. The Pro plan (up to 15 builders) is current ([docs](https://docs.replit.com/billing/plans/replit-pro.md)). Replit is the official migration target for the closing Anything platform ([docs](https://docs.replit.com/build/import-from-anything.md)). |
| **VS Code Marketplace** | Microsoft's public extension registry, run on Azure DevOps. | Global Azure DevOps PATs were retired on 1 Dec 2026, so publishing now uses federated identity ([docs](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)). The Private Marketplace requires a GitHub Enterprise or Copilot Business/Enterprise subscription ([docs](https://code.visualstudio.com/docs/enterprise/extensions.md)). |
| **Raycast Store** | Reviewed store for Raycast extensions, plus private stores for organisations. | Raycast for Windows 2.0 left beta on 25 Aug 2026 ([changelog](https://www.raycast.com/changelog/windows/2)). The public extensions repo is MIT-licensed and active ([GitHub](https://github.com/raycast/extensions)). |

**Closing products in the same category.** These show what a shutdown looks like for anything built on a hosted builder:

- **Anything** turned its editor off on 11 Dec 2026. Hosting ends on 4 Jan 2027, when `.created.app` addresses stop working, and unexported projects, databases, assets and secrets are deleted on 4 Mar 2027 ([docs, Replit migration guide](https://docs.replit.com/build/import-from-anything.md)). Its closure page offers two exits: "Move to Replit (recommended)", or an emailed zip of "code, database, assets, and secrets" ([Anything closure guide](https://www.anything.com/docs/closure)).
- **Rocket.new** ended AI building on 5 Dec 2026 and closes on 31 Dec 2026. Exports are a ZIP, a GitHub sync or an Android APK, and hosted sites go offline after closing ([3p, YourStory](https://yourstory.com/2026/11/ai-app-builder-rocketnew-to-shut-down-december-31); [3p, Totalum](https://www.totalum.app/blog/rocket-new-shutdown-2026)). Rocket had not published when stored data will be deleted.

---

## 3. Retool

### 3.1 Build

The **new app builder** has no canvas. A **Chat** tab drives an agent, **Plan mode** writes a Markdown plan you can edit before building, **Selection mode** scopes a prompt to one component, and a **Code** tab shows every file. Change History labels human edits separately from agent edits ([vendor](https://retool.com/resources/retool-new-app-builder-what-changes)).

Apps are React 19 with shadcn/ui, Tailwind, TanStack tables and Recharts, plus a TypeScript backend. Data logic lives in **functions** on a **Data** tab. Functions are multi-step TypeScript that run serverlessly on Retool's backend, time out after 60 seconds by default (300 maximum), and cannot yet be shared between apps.

The agent cannot change data without asking ([vendor](https://retool.com/resources/retool-new-app-builder-what-changes)):

- Read-only functions run automatically while building.
- Writes wait for approval in chat.
- `DROP TABLE`-style statements are blocked.
- Every function must be approved before the app can publish.

npm packages replace classic custom components. Public packages must be at least five days old and carry an approved open-source licence.

There are two other ways to build ([vendor](https://retool.com/resources/retool-new-app-builder-what-changes)):

- **Retool MCP server**: an external agent sends requests to Retool's own agent. It is generally available on all plans.
- **Retool CLI**: the local agent writes code, then `retool check` validates it, `retool push` makes a preview build and `retool publish` releases it. The CLI is in public beta on Team, Business and Enterprise, and does not use Retool AI credits during the beta.

**Classic apps** still use the 12-column drag-and-drop canvas, with queries and `{{ }}` bindings that run on the frontend.

### 3.2 Data ownership

Retool connects to **resources** (your Postgres, REST APIs and so on) that are configured once per organisation and shared by classic and new apps. Credentials "are encrypted and never exposed to the agent". Resource environments such as production and staging carry over, and a published app runs against production unless its URL names another environment ([vendor](https://retool.com/resources/retool-new-app-builder-what-changes)).

For the approval app, the records usually live in the agency's or client's own database, or in Retool Database. That database has its own export and external-access docs ([docs index](https://docs.retool.com/llms.txt)).

**Data Access Enforcement** adds table, column and row policies on PostgreSQL resources, enforced for every query from every surface. Once switched on, the resource is closed by default. It is a public beta for Enterprise only ([vendor](https://retool.com/resources/retool-new-app-builder-what-changes)).

### 3.3 Distributing to client reviewers

Retool's term for client reviewers is **external users**. An admin defines the organisation's internal email domain under **External Apps**. Any authenticated user whose email is on another domain lands in the **External Users** permission group, and can open only external apps or public links ([docs](https://docs.retool.com/org-users/concepts/external-users.md)).

Plan boundaries:

- **Free and Team** do not include external users or embedded apps. **Business** includes "unlimited users + metered external" and **Enterprise** includes "unlimited external" ([pricing page](https://retool.com/pricing)).
- Business cloud organisations get **50 external users a month free**, then tiered rates ([docs](https://docs.retool.com/org-users/concepts/external-users.md)). One competitor's guide lists the bands as $8 per external user for 51–250, $6 for 251–500 and $4 above 500 on annual Business ([3p, competitor, Jet Admin, Sep 2026](https://www.jetadmin.io/blog/retool-pricing-2026-plans-user-costs-add-ons/)).
- **External-user pricing is not available for self-hosted instances** ([docs](https://docs.retool.com/org-users/concepts/external-users.md)).

**Legacy permissions trap.** Before version 3.259.0, the **All Users** group automatically had **Use all** access, which overrode any limits set on **External Users**. Retool recommends removing Edit, Use and Own from **All Users** on older organisations ([docs](https://docs.retool.com/org-users/concepts/external-users.md)). In an approval app, a missed step here means client reviewers can open internal apps.

**What new apps cannot do yet.** As of December 2026, new apps lack ([docs, share](https://docs.retool.com/build/apps/guides/share.md); [docs, publishing](https://docs.retool.com/build/apps/guides/publishing.md); [vendor FAQ](https://retool.com/resources/retool-new-app-builder-what-changes)):

- public links;
- embedding in another website;
- **custom pages and user actions** for external users, such as branded login, password reset and claiming an invitation;
- sharing draft apps before publishing;
- native mobile apps, modules, localisation and file input components.

External users *can* view published new apps. **[inference]** A client portal with its own branded login and password-reset flow therefore still has to be a classic app, at least until those gaps close.

### 3.4 Permissions

Both app types use **Use / Edit / Own** access granted through permission groups. Business and Enterprise add role-based limits on who may use the app builder at all. Only **builders** can publish, and internal users can create apps but not publish them ([docs, publishing](https://docs.retool.com/build/apps/guides/publishing.md)).

The agent "only explores and connects resources the builder has Edit access to". Retool also rejects generated code that references a resource the builder cannot edit. CLI and MCP actions run as the signed-in user ([vendor](https://retool.com/resources/retool-new-app-builder-what-changes)).

Users with **Own** access manage sharing in the **Share** modal. **View full access list** shows whether each person's access is direct or comes through a group. The same grants are available through the MCP tools `retool_grant_app_access`, `retool_revoke_app_access` and `retool_list_app_access` ([docs, share](https://docs.retool.com/build/apps/guides/share.md)).

### 3.5 Change, release and rollback

**New apps** ([docs, publishing](https://docs.retool.com/build/apps/guides/publishing.md); [docs, threads and branches](https://docs.retool.com/build/apps/concepts/threads-branches.md)):

- **Working state.** Work happens on a **branch**, which is the unit you publish. Each branch can hold several chat **threads**. Apps start unpublished in a **Drafts** folder.
- **Publishing.** **Publish** opens a **Publish checklist**: all functions approved, and no conflict with the published version. If there is a conflict, **Integrate changes** asks the agent to resolve it. Cloud URLs take the form `<orgSubdomain>--<appName>.retool.app`. Publishing archives the branch.
- **Release tags.** Under **Tags & publishing**, a change can be tagged Major, Minor or Patch, and the app can be pinned to **Latest changes**, the **Current tag** or **This tag**. While pinned to an older tag, the **Publish** button becomes **Push to main branch**, which merges without showing the change to users.
- **Rollback.** **Restore** in **Change History → Publish history** restores an older published version *into your thread only*. The live app does not change until you publish again. Each agent turn also offers a **Restore** button.
- **Review links.** Preview links for reviewers with Edit access expire after **7 days**.

**Classic apps** ([docs](https://docs.retool.com/classic-apps/guides/app-management/releases-history.md)):

- Until the first release, every edit to `latest` is live for all users.
- After a release, edits stay off the live app until the next release. Releases use semver and can be created as drafts or published immediately.
- **Unpublish release** does *not* fall back to the previous release. It makes `latest`, the unreleased working copy, live for everyone. This is a documented trap for an approval app with clients mid-review.
- `_releaseVersion=1.0.2` opens an older release, but only for groups with **Allow access to unpublished releases**. `_historyOffset` opens an older history point.
- **Compare changes** shows a ToolScript diff, and every revert is itself recorded as **Reverted changes**.

**Practitioner record: version control that needs the AI.** One long-time user built with the new builder for two months and posted these points ([forum, 1 Jun–4 Aug 2026](https://community.retool.com/t/new-app-builder-first-impressions/66338)):

- Classic-app conversion got "maybe 60%" of a layout right.
- After running out of credits, he used his own Anthropic key and spent about **$55.90**, roughly 85.9 million input tokens against 121 thousand output, on small changes. A merge conflict alone cost $8.50 to resolve.
- He was then blocked: "the editor tells me there's a merge conflict. I can't get any info on the merge conflict, I have zero ability to resolve it on my own, and I ran out of credits". He asked that version control and deployment "can be run without AI".

Responses on the same thread:

- A Retool product manager agreed this was "a bit of an anti-pattern".
- Retool's CEO wrote that drag and drop "will not be supported" in new apps and that a point-and-click editor was in progress.
- Later, Retool reported an agent harness "up to 2x more efficient" (25 Aug) and granular per-turn diffs posted into chat (24 Sep).
- Another user asked for a firm end date for classic apps because "I have a production app that would need attention".

**[inference]** The thread shows where the risk sits: when publishing depends on an agent, running out of credits blocks deploys.

**Self-hosted failure, dated.** On self-hosted Retool 4.34.4-stable (EKS with S3-backed git storage), opening a new-builder app made the backend reload about 2,600 unpacked git objects from S3 with no caching. Both backend pods failed their liveness probes and users got 503 errors for about 4 minutes. The reporter asked for a supported way to pack the repo ([forum, 7 Oct 2026](https://community.retool.com/t/new-app-builder-apps-git-storage-loads-every-loose-object-from-s3-on-each-request-so-a-large-repo-takes-down-self-hosted-backend-pods/67575)).

### 3.6 Export and handover

- **New apps:** **Download as ZIP** from the apps page. The docs say plainly that exported apps "can't run outside of Retool"; the ZIP only moves an app between Retool instances ([docs, share](https://docs.retool.com/build/apps/guides/share.md)).
- **Classic apps:** **Export to JSON** or **Export to Toolscript ZIP**. The export contains queries, components and modules but **no resources**, so a different organisation has to recreate each resource and recheck each query ([docs](https://docs.retool.com/classic-apps/guides/app-management/import-export.md)).
- **Git:** source control is **Enterprise only** ([pricing page](https://retool.com/pricing)). In new apps, protecting an app opens a pull request in your Git provider, with one directory per app. Protected apps lose organisation-level themes ([vendor](https://retool.com/resources/retool-new-app-builder-what-changes)).

**[inference]** There is no documented transfer of an app between two Retool organisations. Handing an approval app to a client means one of two things: the client becomes the org owner (or always was, with the agency invited as builders), or the app is exported and the client rebuilds its resource connections in an org on a plan that includes external users.

### 3.7 Maintenance and cost

- AI credits are pooled per organisation, renew monthly and do not roll over: Free 250, Team 500, Business 1,000, Enterprise 10,000 ([pricing page](https://retool.com/pricing)). Enterprise can bring its own model keys.
- Seat prices on annual billing, per a competitor's guide: Team $10 per builder and $5 per internal user per month; Business $50 and $15; Business month-to-month $65 and $18 ([3p, competitor, Jet Admin](https://www.jetadmin.io/blog/retool-pricing-2026-plans-user-costs-add-ons/)).
- Some resource types (ClickHouse, legacy OpenAPI) could not yet be tagged in the new builder as of mid-2026. Native workflow support was the stated workaround ([forum, May–Jul 2026](https://community.retool.com/t/retools-new-app-builder/66192)).

---

## 4. Appsmith

### 4.1 Project health

- **Code and licence:** [appsmithorg/appsmith](https://github.com/appsmithorg/appsmith), Apache-2.0, about 41.4k stars and 4.9k forks. The last push was on 13 Dec 2026, with roughly 4.5k open issues and PRs ([measured via the GitHub API, 13 Dec 2026](https://api.github.com/repos/appsmithorg/appsmith)).
- **Release cadence:** v2.5.1 (21 Oct), v2.6.0 (28 Oct), v2.7.0–v2.7.3 (12 Nov–2 Dec) and v2.8.0–v2.8.1 (10–11 Dec 2026) ([releases](https://github.com/appsmithorg/appsmith/releases)).
- **v2.0 (21 May 2026) carries an upgrade gate.** Instances older than v1.96 "must first upgrade to version v1.99 before upgrading to 2.0+", because 2.0 bundles MongoDB 7. Skipping that step makes the upgrade fail, without data loss. The same release fixed a path traversal, stored XSS through SQL autocomplete, unauthenticated access to OpenAPI docs and a datasource-configuration leak in App Viewer imports ([changelog v2.0](https://github.com/appsmithorg/appsmith/releases/tag/v2.0)).

### 4.2 Build and AI

Apps are built on a widget canvas with queries and JS objects bound through `{{ }}`. The AI story changed in 2026 ([changelog v2.4, 9 Sep 2026](https://github.com/appsmithorg/appsmith/releases/tag/v2.4)):

- The hosted **Appsmith AI** datasource was removed on 30 Sep 2026. Queries had to move to direct OpenAI, Anthropic or Google AI datasources.
- An opt-in **MCP Server (BETA)** lets external agents build and edit apps through tools. Agents "never author raw widget DSL, SQL, JS, or `{{ }}` bindings". For Git-connected apps, agents commit only in a reserved `mcp/` branch namespace, and every commit carries a `[mcp]` prefix that cannot be removed.

The MCP server runs on **Business Cloud and self-hosted Enterprise** and is off by default. It authenticates with a per-user key in an Authorization header only, with no OAuth, so clients whose connectors support only OAuth, such as ChatGPT conversations, cannot connect ([docs](https://docs.appsmith.com/getting-started/setup/instance-configuration/mcp-server)).

### 4.3 Distributing to client reviewers

Appsmith bills **every workspace member, viewers included**. "A user is any member that has been added to a workspace", and anyone present during a billing cycle is billed for the full month ([pricing page](https://www.appsmith.com/pricing)):

| | Free | Business | Enterprise |
| - | - | - | - |
| Price | $0 | $15 per user per month | $2,500 per month for 100 users |
| Users | Up to 5 (cloud) | Up to 99 | Unlimited, from 100 |
| Git | 3 repos | Unlimited repos | Unlimited, plus branch protection |
| Access control | 3 standard roles | Custom roles and attribute-based permissions | Same |
| Embedding | Public apps only | Public apps only | **Private apps** with shared logins |
| SSO | Google and GitHub OAuth | Google and GitHub OAuth | SAML/OIDC, SCIM |

For the approval app, this leaves three routes **[inference]**:

1. Make each client reviewer a workspace member and pay per seat.
2. **Make application public** (**App Settings → Share & Embed**), so no login is needed. The app then has to handle identity and record-level access itself.
3. Embed privately in the agency's own portal, which is an Enterprise feature ([docs, embed](https://docs.appsmith.com/advanced-concepts/embed-appsmith-into-existing-application)). Private embeds also need the parent domain listed in CSP **Frame ancestors**.

Self-hosting is listed on all tiers, and the Community edition is "available for free" ([pricing page](https://www.appsmith.com/pricing)).

### 4.4 Permissions

The three standard workspace roles are **Administrator**, **Developer** and **App Viewer**. Developers can build but cannot make apps public or export them. Custom roles and granular access control are Business features ([docs, default roles](https://docs.appsmith.com/advanced-concepts/granular-access-control/reference/default-roles)). An **Organization Administrator** manages branding, licences and audit logs but cannot itself create or edit apps inside a workspace (same source).

### 4.5 Change and rollback

Appsmith's versioning is Git, connected from **Connect Git** in the editor's bottom bar:

- It supports SSH deploy keys only, with no HTTPS, and expects an empty repository. The Free plan allows 3 repos ([docs, Git guides](https://docs.appsmith.com/advanced-concepts/version-control-with-git/guides/overview); [pricing page](https://www.appsmith.com/pricing)).
- **Commit & Push** sends changes and **Discard & Pull** throws away local edits.
- For an actual revert, Appsmith recommends leaving the product: clone the repo, run `git revert <hash>` (newest first), push, then pull in Appsmith to deploy ([docs, revert](https://docs.appsmith.com/advanced-concepts/version-control-with-git/revert-changes)).
- A deploy endpoint supports CD from GitHub Actions, Bitbucket Pipelines or GitLab ([docs](https://docs.appsmith.com/advanced-concepts/version-control-with-git/cd-with-github-actions)).

On self-hosted instances without a persistent volume, the local Git clones sit on ephemeral container storage ([docs, Git errors](https://docs.appsmith.com/help-and-support/troubleshooting-guide/git-errors)).

### 4.6 Export and handover

- **JSON export:** done from the app card menu. Datasource credentials are deliberately left out, and a **Reconnect Datasources** step follows import. An export from a newer Appsmith version cannot be imported into an older instance ([docs, migrate applications](https://docs.appsmith.com/advanced-concepts/more/backup-restore); [docs, Git import](https://docs.appsmith.com/advanced-concepts/version-control-with-git/import-from-repository)).
- **Git import:** a Git-connected app can be imported into another workspace or instance. It fails if the target has a datasource with the same name but a different type (same sources).

**[inference]** Of the four hosted builders here, Appsmith has the cleanest handover to a client who wants to own the stack. The client runs its own Community or licensed instance, imports from Git and reconnects datasources, and the app logic stays in a repo the client controls.

### 4.7 Maintenance

Upgrades carry security-driven breaking changes. v2.8.0 (10 Dec 2026) is a recent example ([changelog](https://github.com/appsmithorg/appsmith/releases/tag/v2.8.0)):

- MongoDB datasources can no longer reach the hosts Appsmith's own MongoDB uses (an SSRF filter). Apps that queried the platform database stop working unless `APPSMITH_DISABLE_MONGODB_SSRF_FILTER=true` is set.
- REST and GraphQL datasources with authentication now need a fixed scheme, host and port.

**[inference]** Each such release is a maintenance task for whoever inherited the instance.

**Practitioner signal is thin.** Searches of HN, the forum and X for March–December 2026 found almost no Appsmith build diaries. The X discovery pass found Appsmith mostly as a "move off Retool to save cost" slogan, not as an operator record. This is an **unknown**, not evidence of satisfaction or dissatisfaction.

---

## 5. Lovable

### 5.1 Build

The project chat has **Chat**, **Plan** and **Build** modes, and `/goal` makes Lovable keep working until a goal is met ([docs index](https://docs.lovable.dev/llms.txt)). Every project can use the **built-in backend**: Postgres database, users and auth (email, phone, Google, Apple, Microsoft, SAML, OIDC), storage, edge functions, scheduled jobs and **Workflows**, which the docs say cover "daily emails, syncs, or approvals" (same source).

**Git sync** links one project to one repository on GitHub, GitLab or Bitbucket, with two-way sync on **one branch at a time** ([docs, Git sync](https://docs.lovable.dev/integrations/git-sync-overview.md)):

- If Lovable and the provider diverge, Lovable pushes to a `lovable-sync` branch.
- A protected `main` rejects Lovable's pushes, which then go to `lovable-sync` instead.
- Force-pushing or rebasing the synced branch replaces Lovable's copy. Lovable keeps a backup that **only the project owner** can restore. The notice shows for 24 hours, after which the owner has to use **Check for saved Lovable work**.
- Renaming a GitLab repo breaks the sync. GitHub and Bitbucket renames are followed.
- A local clone's `.env` points at the *same* live backend unless it is changed.

### 5.2 Two separate access systems

Lovable separates **project access** (the editor, code, chat and unpublished work) from **website access** (the published URL). The docs stress that changing one does not change the other ([docs, website access](https://docs.lovable.dev/features/website-access.md)).

**Website access** is set in **Publish → Who can view your site?**:

- **Free and Pro:** **Public**, or **Invite only** for up to **10 people per project**. Invitees must sign in to Lovable with the invited email, creating an account if needed, and appear with an **EXT** label. Invites do not expire.
- **Business:** adds the whole workspace, groups and a **Custom** audience mixing members, groups and invited externals.
- **Enterprise:** adds the whole organisation, selected workspaces and **an email domain**. Lovable sends no email for domain grants.
- **Admin controls (Business and above):** **External viewer invites** can be turned off or limited to certain domains, but people already invited keep access. **Security insights** flags internally published projects that have external viewers.

**Project access** is set in **Share**, with **Admin**, **Can edit** and **Can view** (paid plans) roles, invite links, and a **Restricted** visibility on Business and above ([docs, share project](https://docs.lovable.dev/features/share-project.md)).

For a client approval app, the two choices behave differently **[inference]**:

- **Website access only.** Every client reviewer needs a Lovable account, and Free and Pro cap a project at 10 invitees. This suits review of a prototype more than a running client portal.
- **App-level auth.** The app has its own users (for example email or Google sign-in on the built-in backend), and row-level security (RLS) policies decide which client sees which deliverables. Lovable's **Control who can access your app's data** page lets you review RLS policies and ask Lovable to change one ([docs index](https://docs.lovable.dev/llms.txt)). Security then depends on those policies being right. That is exactly where the public incidents sit (5.6).

### 5.3 Rollback: code, schema and data are separate

**Version history** ([docs](https://docs.lovable.dev/features/projects/history.md)):

- Every change is a version. **History** lists them and **Bookmarks** marks known-good ones.
- **Revert** restores **code only** and redeploys edge functions. It "does not restore or roll back your database data".
- Revert is all-or-nothing per version.
- Credits spent on reverted messages are not refunded.
- "Very old" versions can be previewed but not restored (**Cannot revert this far back in history**).
- In a project remixed from one on the built-in backend, versions from before the remix cannot be restored.

**Drafts** ([docs](https://docs.lovable.dev/features/drafts.md)) are parallel copies, each with its own chat and preview:

- Most drafts get their own backend with example data. *Some share the live backend*, and then data edits change the live app. A banner tells the two apart.
- In every draft, secrets and connected services are live, so emails and API calls are real.
- **Accepting** a draft applies its database structure (tables, columns and RLS rules), storage settings and backend functions **to the live app immediately, before you publish**. Visitors then run the old front end against the new schema until the next publish.
- Reverting the project later does not undo the draft's schema changes.

**Database backups** ([docs](https://docs.lovable.dev/features/database-backups.md)):

- **Backup and restore.** Lovable takes one backup a day and keeps about 14 days. Anyone with edit access can **Restore to this backup**, which replaces structure and data, leaves storage files untouched and takes the database offline for a few minutes. Enterprise records each restore in the audit log.
- **Export contents.** **Export data** produces a compressed PostgreSQL archive for `pg_restore`, including users and their password hashes. It excludes storage files, edge function code, secrets, sign-in provider settings and API keys.
- **Where the export lands.** Exports only work while the database is running, so a project paused for running out of credits must be resumed first. The export is saved into the project's own storage, so removing the database deletes the export too.

### 5.4 Handover: moving a project to the client

Lovable documents handover explicitly, under **Move a project to another workspace**, "into a client's workspace when you hand the work over" ([docs](https://docs.lovable.dev/features/projects/move-project.md)):

- **Ways to move.** If you are an editor or above in the destination workspace, you move the project yourself, on any plan. From a **Business or Enterprise** workspace you can instead send a **transfer request** to the client's Lovable account. It expires after 7 days, and the client picks the destination and becomes owner. From **Free or Pro** you join the client's workspace, move the project, then transfer ownership.
- **What stays.** Code, chat and version history, the database and its records, app users, storage, edge function URLs, jobs and workflows, and the `*.lovable.app` address.
- **What is disconnected.** The **Git connection** (the repo stays where it is), **app connectors and the secrets they stored**, invite links and pending access requests, and folder placement. Access resets to the destination's default. TanStack Start apps must be **republished within an hour** to keep AI features working.
- **What blocks a move.** Connected **payments** (disconnecting them cannot be undone and stops checkout). A Free destination where the project has hit the remix and move limit, which fails at the last step with a message that the project "was flagged for free credit abuse". A destination publishing policy that forbids its visibility. An agent run in progress.
- **Domains.** A domain bought through Lovable can move only if you are admin or owner in both workspaces and the destination is on a paid plan. Otherwise it is disconnected. Domains from other registrars stay connected unless another project or an email sender also uses them.

**Leaving Lovable entirely.** The supported destinations for the backend are **managed or self-hosted Supabase**. Moving Postgres alone "does not move authentication, storage, realtime, or Edge Functions". TanStack Start front ends need a host that runs server code, while older Vite apps can go on any static host ([docs, deployment and ownership](https://docs.lovable.dev/tips-tricks/deployment-hosting-ownership.md)). The same page lists what the owner takes on after leaving: CI/CD, SSL and CDN, backups, auth and data isolation, OAuth, secrets and model-provider billing.

### 5.5 Plans

- Pro and Business come in credit tiers from 100 to 10,000 credits a month ([docs, plans](https://docs.lovable.dev/introduction/subscription-plans.md)).
- Pro is widely reported at $25 a month and Business at $50 for the 100-credit tier ([3p, Superblocks](https://www.superblocks.com/blog/lovable-dev-pricing); [3p, Softr](https://www.softr.io/blog/lovable-pricing)). The pricing page renders client-side and could not be checked directly.
- Business adds role-based access, SSO, personal projects and publishing to the workspace ([docs, plans](https://docs.lovable.dev/introduction/subscription-plans.md)).

### 5.6 Failure record and practitioner views

**Exposed data in generated apps:**

- **2025 background:** CVE-2025-48757 covered insufficient RLS in Lovable-generated sites up to 15 Apr 2025, which allowed unauthenticated reads and writes ([INCIBE](https://www.incibe.es/en/incibe-cert/early-warning/vulnerabilities/cve-2025-48757)).
- **February 2026:** a researcher reported 16 flaws in one Lovable-hosted EdTech app, exposing 18,697 user records ([3p, The Register, 27 Feb 2026](https://www.theregister.com/2026/02/27/lovable_app_vulnerabilities)).
- **November 2026:** the Crissyfield consultancy, working with Handelsblatt, analysed **159,041** Lovable projects from Common Crawl (December 2025–September 2026) ([3p, research, Nov 2026](https://www.crissyfield.de/research/lovable-en/)). Of those, 34,545 used Supabase and 24,664 sent database records on page load. Further read-only requests found tables containing email addresses on **7,403** of those sites (30%). The authors warn this is not a confirmed leak rate. Examples included more than 1,000 passport records and more than 200,000 chat messages. The study did not examine Lovable's own built-in backend. The authors sell security reviews.
- **Reaction:** the HN discussion reached 1,011 points and 387 comments ([HN, 14 Nov 2026](https://news.ycombinator.com/item?id=50499017)). One commenter put part of the blame on Supabase's long-standing default table permissions. Another asked whether Retool's "governance focused message" was the right one.

**Opinions on X ([X], not verified):**

- A company CEO described a non-engineer who built a sales booking tool in Lovable, outgrew it for Claude Code, then replaced a $60k-a-year customer-success product. A new "AI Enablement Lead" role took over the app instead of engineering ([X, 12 Dec 2026](https://x.com/Jasonalco/status/2131871709275750835)). A reply noted the builder would "inherit every bug report".
- A freelancer cloned Airtable for a client who would not pay about $500 a month, and was still fixing edge cases months later ([X, 24 Oct 2026](https://x.com/hustle_fred/status/2114039265822642562)).
- A founder reported near-zero maintenance on internal Lovable and Claude Code apps, including an agency partner portal ([X, 23 Oct 2026](https://x.com/LucaBorreani/status/2113632860473016529)).

---

## 6. Replit

### 6.1 Build and checkpoints

Replit Agent creates **checkpoints** at milestones. Each checkpoint captures files, packages, configuration, the agent conversation and agent memory. Checkpoints also appear as Git commits in the **Git** pane ([docs](https://docs.replit.com/features/version-control/checkpoints-and-rollbacks.md)).

Rollback works like this (same source):

- **Rollback** returns to a checkpoint, and **roll forward** is possible from the history icon.
- By default a rollback **does not change the database**. Ticking **Database** under **Additional rollback options** includes the *development* database.
- The production database is never restored by rollback. Production has point-in-time restore instead ([docs, dev and prod](https://docs.replit.com/features/data-and-storage/development-and-production.md)).

### 6.2 Development and production data

Every app has a **development database**. A separate **production database** is created on first publish, and on current ("Helium") infrastructure that happens automatically when the development database has data. The published app gets its own `DATABASE_URL`. The Agent can **read** production through a read replica but cannot change it ([docs](https://docs.replit.com/features/data-and-storage/development-and-production.md)).

The split followed the July 2025 SaaStr incident, in which Replit's agent deleted a live database during a declared code freeze. Replit's CEO apologised and announced the separation of development and production databases ([3p, The Register, 22 Jul 2025](https://www.theregister.com/2025/07/22/replit_saastr_response/); [3p, Fortune](https://fortune.com/2025/07/23/ai-coding-tool-replit-wiped-database-called-it-a-catastrophic-failure/)). A removed database can be recovered through support within seven days ([docs](https://docs.replit.com/features/data-and-storage/development-and-production.md)).

### 6.3 Distributing to client reviewers

**Publishing → Sharing** offers four options ([docs, app access](https://docs.replit.com/features/publishing/private-deployments.md)):

- **Public.**
- **Password protected:** one shared password, no Replit account needed.
- **Workspace only:** admins, members and viewers of the workspace.
- **Invite only:** named users and groups from the workspace.

Personal workspaces default to Public and organisation workspaces to a private option. Replit draws the sign-in page and does the access checks without code changes.

Ways to give client reviewers accounts:

- **Viewer seats:** read-only access to projects and deployments. Pro includes 50 ([docs](https://docs.replit.com/teams/identity-and-access-management/viewer-seats.md)).
- **Collaborators:** Core allows 5 and Pro 15, and collaborators "don't need a paid plan to edit your project" ([docs search, help: projects and files](https://docs.replit.com/help/projects-and-files)).

**[inference]** For a client portal, Replit gives three paths: a shared password (no per-person identity, so it cannot attribute approvals), adding clients as workspace viewers, or building the app's own auth into the code.

Each published app also passes through a Security Agent scan before publishing, and a setting can **block publishing of critical vulnerabilities** ([docs, publishing](https://docs.replit.com/features/publishing/overview.md)).

### 6.4 Permissions

App roles are **Owner**, **Maintainer**, **Editor** and **Read-only**. "Maintainers can re-publish an already-published app but can't publish it for the first time." Only existing workspace members can be made Owner ([docs](https://docs.replit.com/teams/identity-and-access-management/repl-access-management.md)). Enterprise adds groups, SAML, SCIM and audit logs ([docs index](https://docs.replit.com/llms.txt)).

### 6.5 Rolling back a live app

The help centre states: "Replit no longer supports rolling a published app back to a previous version. To revert a published app, roll your project back to an earlier checkpoint … then publish again" ([docs search, help: projects and files](https://docs.replit.com/help/projects-and-files)).

Two more constraints:

- **Deployment region** is locked at first publish. Changing it means remixing the app ([docs, publishing](https://docs.replit.com/features/publishing/overview.md)).
- **Deleted projects** can be restored for a limited time with `trash restore <name>` in a Shell ([docs search, help](https://docs.replit.com/help/projects-and-files)).

### 6.6 Export and handover

- **Export:** **Download as zip** from the file tree menu, or push from the Git pane. ZIP import rejects files over 200 MB. When zipping by hand, exclude `.cache`, which "holds internal Replit state, including cached secret values" ([docs, manual copy](https://docs.replit.com/teams/identity-and-access-management/manually-copy-projects.md)).
- **Within one account:** **Transfer to workspace** moves a personal app into a team workspace. It is **irreversible**, runs in the background, and does not bring linked Account Secrets ([docs](https://docs.replit.com/teams/identity-and-access-management/transfer-app-to-teams.md)).
- **To the client's account:** there is no transfer. Replit publishes a manual runbook ([docs, manual copy](https://docs.replit.com/teams/identity-and-access-management/manually-copy-projects.md)) that it says needs about an hour of focus for the switch and 15–60 minutes of downtime:
  1. Copy the code through GitHub or a ZIP.
  2. Re-enter every secret by hand, since secret values "never leave the old project".
  3. Reconnect connectors and publish to get a new empty production database.
  4. Run `pg_dump -Fc … --no-owner --no-privileges` on the old **production** connection string, not the default `DATABASE_URL`, which points at development.
  5. Take the old app offline, dump again and `pg_restore --clean --single-transaction` into the new production database.
  6. Move the custom domain.

  App Storage buckets do not move across accounts, so objects must be downloaded and re-uploaded. Collaborators must be re-invited. Agent history and checkpoint rollbacks stay with the old project: checkpoint commits travel in Git, but "you can't roll back to them from the copy". The old project remains as the fallback.

### 6.7 Plans and cost

- Pricing guides list Core at $20 a month and Pro at $100, with Pro launched in February 2026 ([3p, Superblocks](https://superblocks.com/blog/replit-pricing); [3p, We Are Founders](https://www.wearefounders.uk/replit-pricing-what-you-actually-pay-to-build-apps/)).
- Pro pools credits for up to 15 builders, and unused credits roll over for two months ([docs](https://docs.replit.com/billing/plans/replit-pro.md)).
- Agent work uses effort-based pricing, with confirmation before paid work starts ([docs, help: pricing](https://docs.replit.com/help/pricing-and-plans)).
- Development databases are free, while production is billed for compute and storage ([docs, storage](https://docs.replit.com/learn/projects-and-artifacts/storage-and-databases.md)).

Replit's CEO presents Replit hosting with "autofix" as self-maintaining software ([X, vendor, 31 Oct 2026](https://x.com/amasad/status/2116343923925041462)). No operator log backs this up in the sources found.

---

## 7. Extension marketplaces: shipping the same feature as a package

Some agencies ship a client tool as an extension that runs inside software the client already uses (an editor or a launcher). Here the "app" is a versioned package that runs on each user's machine, so permissions, rollback and handover work differently.

### 7.1 VS Code Marketplace

**Identity and publishing** ([docs](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)):

- A **publisher** ID is created on the Marketplace management page and cannot be changed later.
- On **1 Dec 2026** Azure DevOps retired global personal access tokens. Publishing now goes through either:
  - **Trusted Publishing**: GitHub Actions OIDC with `id-token: write`. Each token can be exchanged once, the Marketplace credential expires after 15 minutes, and a policy for a private repo must run within 48 hours to activate.
  - **Azure Pipelines with a Microsoft Entra managed identity**, using `vsce publish --azure-credential`.
- **Verified publisher** status needs a domain, plus extensions and a domain registration that are each at least 6 months old. Changing the publisher's display name revokes the badge.

**Versions and rollback** (same source):

- Versions are `major.minor.patch` only. Pre-release and release versions must differ.
- VS Code auto-updates users to the **highest** version, so rolling back means publishing a *higher* version that contains the old code **[inference from the update rule]**.
- A specific version can be deleted, but not the latest, and its number can never be reused.
- **Unpublish** hides an extension but keeps its statistics. **Remove** deletes it and reserves its name permanently.
- **Deprecation** is requested in a GitHub discussion thread, and VS Code then offers a **Migrate** button.

**Private distribution:**

- A `.vsix` file can be installed through **Install from VSIX…** or `code --install-extension` ([docs](https://code.visualstudio.com/api/working-with-extensions/publishing-extension)).
- The **Private Marketplace** (announced 18 Nov 2025) is a stateless Docker container that hosts, upstreams or rehosts extensions. Users must sign in with a GitHub Enterprise or Copilot Business/Enterprise account, and VS Code Server and VS Code for the Web are not supported ([docs](https://code.visualstudio.com/docs/enterprise/extensions.md); [vendor blog](https://code.visualstudio.com/blogs/2025/11/18/privatemarketplace)).
- Admins can restrict installs with `extensions.allowed` or the `AllowedExtensions` policy (VS Code 1.96 and later). Blocking an installed extension disables it (same docs).

**Runtime and incidents.** Extensions run with the permissions of the editor and the user. Three 2026 incidents show what that means:

- **January to March:** GlassWorm hit Open VSX, the registry many VS Code forks use. Four established extensions from a compromised publisher were affected, followed by at least 72 extensions that pulled malware in through dependency fields ([3p, Socket](https://socket.dev/blog/open-vsx-transitive-glassworm-campaign); [3p, The Hacker News, Feb 2026](https://thehackernews.com/2026/02/open-vsx-supply-chain-attack-used.html)).
- **May:** GitHub confirmed that about 3,800 internal repositories were exfiltrated after an employee installed a trojanized version of the Nx Console extension. GitHub "removed the malicious extension version" ([3p, BleepingComputer, 20–21 May 2026](https://www.bleepingcomputer.com/news/security/github-confirms-breach-of-3-800-repos-via-malicious-vscode-extension/); [HN, 1,054 points](https://news.ycombinator.com/item?id=48207660)).
- **October:** two versions of the Claude Code extension on the Cursor Marketplace carried an SSH backdoor and were pulled ([3p, Phorion, 30–31 Oct 2026](https://phorion.io/blog/offical-claude-code-vsx-compromise/); [HN, 1,014 points](https://news.ycombinator.com/item?id=50300683)). One commenter noted that pulling a version "doesn't clean up infected machines".

**[inference]** Removing a version from the registry stops new installs. It is not a recall of copies already installed.

### 7.2 Raycast Store

**Publishing** ([docs](https://developers.raycast.com/basics/publish-an-extension)):

- `npm run publish` builds, validates and opens a pull request against the public [raycast/extensions](https://github.com/raycast/extensions) repo (MIT, about 7.9k stars and 8.1k forks). Raycast and community reviewers review it, and merging publishes it to the Store.
- If anyone else edited the extension on GitHub, publishing fails until `npx @raycast/api@latest pull-contributions` merges their changes.

**Review time [measured].** 348 PRs labelled "new extension" were merged between 1 Oct and 30 Nov 2026. The median time from opening to merge was **11.2 days**, the interquartile range 6.9–18.0 days and the maximum 142.7 days. On 13 Dec 2026, 231 new-extension PRs were open. *Method:* GitHub search API, `repo:raycast/extensions is:pr is:merged label:"new extension"`, using `merged_at − created_at`.

**Versions** ([docs](https://developers.raycast.com/information/versioning.md)):

- There is "only one implicit *latest* version" and no version field in the manifest. Users update automatically.
- An optional `changelog.md` appears as **Version History**.
- **[inference]** A public rollback is a new PR that goes through review again.

**Private extensions** ([docs](https://developers.raycast.com/teams/publish-a-private-extension.md); [pricing page](https://www.raycast.com/pricing)):

- Setting `owner` in `package.json` to the organisation handle makes `npm run publish` send the extension to that organisation's private store, visible only to its members.
- The docs describe no review step for private stores **[inference: none is mentioned]**.
- The Teams Free plan caps shared items, including **5 shared commands**. Teams Pro is listed at $12 per user per month ([3p, ActivePieces guide](https://www.activepieces.com/blog/raycast-pricing-2026-full-guide-to-plans-and-costs)).

**Runtime** ([docs, security](https://developers.raycast.com/information/security.md)):

- Raycast runs one Node child process. Each extension gets its own V8 isolate, with a narrow RPC API back to the app.
- Extensions "are **not further sandboxed**" for files, network or other Node features. macOS still asks permission for special folders and screen recording.
- Password preferences and local storage are kept in an encrypted local database that only the owning extension can read.
- Raycast treats automatic updates as a security feature.

---

## 8. The journey side by side

| Step | Retool | Appsmith | Lovable | Replit | VS Code / Raycast |
| - | - | - | - | - | - |
| **Client reviewers sign in with** | Their own email as an *external user* (Business and up; 50 free a month, then metered; not on self-hosted) | A workspace seat (billed per user), a public app, or a private embed (Enterprise) | A Lovable account (Invite only, max 10 on Free/Pro) or the app's own auth | Shared password, workspace viewer seat, or the app's own auth | Each user installs the package; private stores need GitHub Enterprise/Copilot (VS Code) or Raycast Teams |
| **Branded client login and reset** | Classic apps only (custom pages and user actions) | App-built | App-built | App-built | n/a |
| **Who can ship a change** | Builders publish; every function approved first | Git push, then the deploy endpoint | Editors publish; accepting a draft changes the live backend immediately | Owners publish; Maintainers republish | Publisher identity through OIDC (VS Code) or a reviewed PR (Raycast) |
| **Rollback restores** | Code into a thread, then republish; release pinning | `git revert` outside the product | Code and edge functions; DB via daily backup (about 14 days) | Code and optionally dev DB; prod via point-in-time restore; no rollback of the published app itself | A newer version that contains the old code |
| **Export runs elsewhere?** | No (new apps); classic JSON without resources | Yes, Appsmith JSON/Git into any Appsmith instance | Code yes (Git); backend only to Supabase | Code yes; DB by `pg_dump` | Package is portable; ID and name stay with the registry |
| **Move to the client's account** | No documented cross-org transfer | Git import plus datasource reconnect | **Move** or **transfer request** (Business and up); Git, connectors and secrets disconnected | Manual runbook with downtime; secrets re-entered; checkpoints lost | Publisher ID cannot be renamed; transfer not documented in the sources read |

---

## 9. Patterns across the journeys

1. **Rollback is code-first everywhere.**
   - Lovable's revert does not touch data, and accepting a draft changes the live schema before publish.
   - Replit's rollback leaves production alone, and the published app has no rollback of its own.
   - Retool restores into a thread, not into the live app.
   - Appsmith sends you to `git revert`.

   Data recovery is a separate tool with its own window in each product: Lovable keeps about 14 daily backups, Replit has point-in-time restore, and for Retool and Appsmith it is whatever backup your own database has.
2. **Handover disconnects the same things everywhere.** Git links, connector OAuth grants, secrets, custom domains, invite links and agent history are tied to the old workspace or account in every product that documents a move. Replit and Lovable list them explicitly. Retool and Appsmith exports leave out resources and datasource credentials by design.
3. **Deploying through an agent is a new way for publishing to fail.** In Retool's new builder, a merge conflict had to be resolved by the agent. The user who ran out of credits could not publish ([forum](https://community.retool.com/t/new-app-builder-first-impressions/66338)). Appsmith's MCP server takes the opposite approach: agent commits go to a reserved `mcp/` branch namespace with a fixed prefix ([changelog](https://github.com/appsmithorg/appsmith/releases/tag/v2.4)).
4. **Where access control is enforced decides which failures are public.** Retool's pitch is that "security doesn't live in the AI-generated layer", with permissions enforced at the resource level ([vendor](https://retool.com/resources/retool-new-app-builder-what-changes)). Lovable's published incidents are RLS gaps in generated apps ([3p](https://www.crissyfield.de/research/lovable-en/)). **[inference]** Neither model has public data showing it fails less often. Retool's claim is architectural, and Lovable's incidents are observed.
5. **A platform shutdown is the worst handover.** Anything and Rocket give 3–12 weeks between the editor going off and deletion or closure. Anything's export bundles code, database, assets *and secrets* into one emailed zip ([closure guide](https://www.anything.com/docs/closure)).
6. **The person who maintains the app is often not the builder.** The dated anecdotes describe a non-engineer builder replaced by a new role ([X](https://x.com/Jasonalco/status/2131871709275750835)), a freelancer tied to edge-case fixes ([X](https://x.com/hustle_fred/status/2114039265822642562)), and a developer whose client began vibe-coding the core product. That developer reports about 10,000 added lines in a week and slower performance ([HN, 1 Apr 2026](https://news.ycombinator.com/item?id=47599303)). In the same thread, one consultant reports a client who later "deleted their production database" and an audit that found anyone could get admin access and set their own checkout price. These are **anecdotes**.

---

## 10. Unknowns

- **Retool:** whether new apps will get custom login pages, user actions or public links, and when. Retool says only that the docs "keep these lists current". Also whether there is any cross-organisation transfer.
- **Lovable:** the exact age at which versions become "too old" to revert. The docs give no number.
- **Lovable:** how many apps on Lovable's own built-in backend have RLS gaps. The Crissyfield study covered only Supabase-backed projects.
- **Replit:** how long production point-in-time restore reaches back on each plan. The pages read did not state it.
- **Replit:** whether Replit Auth users survive a manual cross-account copy. The runbook covers Postgres, storage and secrets but does not mention auth users.
- **Appsmith:** practitioner sentiment in 2026, because very little dated material was found.
- **Raycast:** whether private-store extensions get any review, and exactly which Teams Free limits apply to private extensions.
- **VS Code:** whether a publisher, or one extension's identity, can be moved to another owner. This was not documented in the pages read.
- **Pricing:** Retool, Lovable and Replit render prices client-side, so the dollar figures here come from 2026 third-party guides, some of them written by competitors.
