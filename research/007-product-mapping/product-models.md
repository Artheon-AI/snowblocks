# What should a product map hold so a designer can work offline?

[Study](README.md) · 17 December 2026

A designer shaping a Snowblocks block asks, with the reference product closed, “Can one request have two hosts? What happens when the invitee never answers? Who can cancel?” Screenshots alone rarely settle all three. A product model can, if it records objects, places, states, actors and handoffs separately, and marks how each claim is known.

**Different questions call for different views.** The agent’s job is to fill each layer from authorized, visible behavior and published documentation, tag the evidence, and leave the gaps visible.

## Which artifact answers which question?

| Question a designer brings | Practitioner artifact | Evidence it needs | What it cannot tell you |
| --- | --- | --- | --- |
| What are the things here and what are they called? | [Information architecture](https://www.nngroup.com/articles/ia-vs-navigation/) covers grouping, structure and terms. Navigation exposes some of that structure. | Labels in navigation, headings, help pages, empty states | Whether users understand those labels |
| How do things relate and what can I do to each? | Object map and CTA inventory from [object-oriented UX](https://alistapart.com/article/ooux-a-foundation-for-interaction-design/): objects, core content, metadata, nested objects, then calls to action | Detail views, list columns, “add another” affordances, bulk actions | Storage, keys or invariants the UI does not enforce |
| Where can I go and how do I get there? | [Breadboard](https://basecamp.com/shapeup/1.3-chapter-04): places, affordances, connection lines or a [wireflow](https://www.nngroup.com/videos/wireflows-101/) | Navigation walk, deep links, back behavior | Layout quality, visual hierarchy |
| What states can a thing be in and what moves it? | Statechart ([Harel’s history of the formalism](https://weizmann.ac.il/math/harel/sites/math.harel/files/users/user50/Statecharts.History.pdf)), [state machines for UI](https://24ways.org/2018/state-machines-in-user-interfaces/) flag unreachable states with no entry and “sunken” states with no exit | Status badges, filters by status, actions that appear or disappear | Transitions that only background jobs trigger, unless observed or documented |
| Who does what, visibly and invisibly, and where does work wait? | [Service blueprint](https://www.nngroup.com/articles/service-blueprints-definition/): customer actions, frontstage, backstage, support processes, evidence, split by lines of interaction and visibility (NN/g, last reviewed 15 July 2026) | Emails, notifications, activity logs, documented SLAs, webhooks | Internal staffing or queues behind the line of visibility |
| Which business events matter and what reacts to them? | [EventStorming](https://github.com/ddd-crew/eventstorming-glossary-cheat-sheet): domain events, commands, policies, actors | Activity feeds, audit logs, API event lists, automation triggers | The real aggregate boundaries inside the vendor’s code |
| Where does one product’s vocabulary meet another’s? | [Context map](https://github.com/ddd-crew/context-mapping): upstream, downstream, conformist, anticorruption layer | Integration docs, field mappings, sync settings | How faithfully the sync behaves under conflict, unless tested |
| How do shipped products usually solve this screen or flow? | Pattern references, such as the [Mobbin MCP](https://mobbin.com/mcp.md) (updated 31 October 2026) with separate screen, flow and section search | Several products, preserved source links and capture dates | Whether the pattern works. Mobbin’s own page says an example “does not prove that the design improved conversion” and “a recurring pattern is a convention, not automatically a best practice” |

The layers can share one source record. A status label supports a vocabulary entry. It takes separate evidence to describe which actions change that status.

## How do you infer objects, cardinality and lifecycle without overclaiming?

Use the four tags the repo’s [product-research guide](../../docs/agents/product-research.md) already requires — **observed**, **documented**, **inferred**, **untested** — on every relationship, bound and transition, not on the page as a whole.

- **Objects.** Promote a noun to an object only when it has its own place (a detail view or URL), its own actions, or appears as a list of instances. Treat a field-only noun as a provisional attribute. OOUX’s distinction between core content, metadata and nested objects gives the vocabulary.
- **Cardinality.** Two hosts saved together establish that at least two are possible under those conditions. They tell us neither the minimum nor the maximum. A single host field establishes one visible slot. Try zero, one and a second distinct host in safe fixtures, then check persistence after reopening. Record separate bounds in each direction and the scope of any explicit validation or published limit. Plan, role and entry point can all change what appears.
- **Lifecycle.** Build the state list from visible statuses, status filters and the actions each state offers. Each transition needs a trigger (user action, time, another actor, a system event) and an evidence tag. Then run the statechart checks: a state with no observed entry or exit deserves review. It may be an intentional initial or terminal state.
- **Identity and history.** Note whether editing, duplicating, archiving or restoring keeps the same record (same URL, same activity history) or makes a new one. Designers need this for undo and audit decisions. URL and history continuity are clues, not proof of internal identity.

**Stay at the conceptual level.** A visible association does not establish a foreign key or storage model. [Context mapping](https://github.com/ddd-crew/context-mapping) distinguishes adopting an upstream model from translating across boundaries. Retain the original term beside a proposed design term. Check whether the lifecycle and ownership mean the same thing before combining concepts.

**Keep user evidence separate.** A walkthrough can show what an agent could do. Only real participants or suitable usage evidence can establish what people wanted or struggled with. [NN/g’s comparisons of synthetic and real users](https://www.nngroup.com/articles/synthetic-users/) illustrate the danger of inventing user findings.

## Roles, permissions, handoffs and exceptions

**Permissions need a scope and a source.** “Editor” means nothing until you know whether it applies to a workspace, a project or an item, and people can receive access through a group, an organization policy or a parent resource, as [SaaSFrame’s roles pattern](https://www.saasframe.io/patterns/roles-permissions) explains. Record a permission matrix as role × object × action × scope, with each cell tagged. One test account shows only its effective access. Other roles stay **documented** or **untested** until a second authorized account observes them. Treat a permission-denied screen as a state in the statechart, with its message and recovery path.

**Extend the flow across time.** Use a blueprint to connect the next actor, notification channel, transferred record, selection and waiting view. A badge can establish what the interface says. Label backstage explanations inferred unless a public source documents them. Check the recipient’s destination independently.

**Exceptions.** The MIT [ux-journey instructions](https://github.com/rafael-fu2025/ux-journey/blob/74c1258b2740089347f624003f437d49aa13a0c1/SKILL.md) cover empty, loading, error, interruption, permission and exit states. Their [fictional service-booking example](https://github.com/rafael-fu2025/ux-journey/blob/74c1258b2740089347f624003f437d49aa13a0c1/references/worked-example.md) labels assumptions and defers unsupported severity claims. This is a synthesis skill that needs supplied evidence. Its example demonstrates writing discipline, not discovery.

## Worked example: a fictional request product

This is a synthetic illustration, not a mapping of a real product. Suppose an agent mapped a fictional tool, “Product A”, for the founder’s job of moving from an email reply to a booked meeting.

**Object map excerpt**

| Object | Relationship | Bound | Evidence |
| --- | --- | --- | --- |
| Meeting request | has hosts | maximum ≥ 2, minimum unknown | observed two saved together and still there on return |
| Meeting request | has invitee | one visible slot | observed in create form, other paths untested |
| Meeting request | links to contact | zero permitted, maximum unknown | fictional help says link optional |
| Contact | lists meeting requests | maximum ≥ 2 | observed two distinct requests under the same contact |

**Lifecycle excerpt**

Observed `Draft → Sent → Accepted → Booked` with a connected calendar. The fictional guide also shows separate `Sent → Declined` and `Sent → Expired` branches. No path from either to Booked was tested.

- `Sent → Expired`: documented after seven days, unobserved.
- `Accepted → Booked`: observed, but only after the host connected a calendar. Without one, the request stayed `Accepted` with no visible next action — a sunken state for that setup.
- A host cancelled a sent request. Admin cancellation is documented. Invitee cancellation and cancellation after acceptance are untested.

**Blueprint excerpt.** The invitee acts in email (frontstage, observed via a test inbox). Calendar sync is backstage (inferred from a “syncing” badge). The host learns of acceptance through an in-app notification (observed) and email (documented).

**What this lets a designer decide offline**

- **Shaping.** In a breadboard for a Snowblocks “request a meeting” block, the designer can draw the `Accepted` place with an explicit “connect calendar” affordance, because the map shows Product A strands users there. Appetite discussions can cite that one exception instead of the whole product.
- **Domain modeling.** The Snowblocks glossary can choose its own term, for example “Booking”, with a translation row to “Meeting request” rather than copying the vendor’s lifecycle.
- **Prototyping.** The untested invitee-cancel path and the expiry timing are the riskiest unknowns. NN/g’s September 2026 article on [testing complex interactions earlier with AI prototyping](https://www.nngroup.com/articles/test-earlier-with-ai/) describes Ramp finding that edit tracking in a policy editor confused users only once participants used an interactive prototype with realistic data. The same logic says: prototype the states, not the screens, for these paths.
- **What would change the recommendation.** If a second account showed invitees *can* cancel, or the “connect calendar” prompt appears elsewhere, the shaping note changes. The map makes that dependency visible.

## How should the map reach the designer?

Lead with synthesized findings and keep the underlying evidence one link away. In NN/g’s November 2026 study of [raw versus synthesized data](https://www.nngroup.com/articles/raw-data-vs-synthesized-data/), AI-generated designs built from synthesized findings and recommendations met 77.9% of scorecard criteria against 69.5% for raw user comments (p < 0.001). The study tested user feedback. Whether synthesis improves product-map retrieval remains an open question. Mobbin’s guide gives the same advice for agents: [separate visible observations from interpretation](https://mobbin.com/mcp.md) and keep source links.

These are possible views of the same evidence. Use the ones that change a decision.

1. **Glossary** in the vendor’s terms, with Snowblocks translations.
2. **Object map** with tagged bounds.
3. **Statechart per core object**, listing unreachable and sunken states as open questions.
4. **Breadboard** of the main journeys, with exceptions.
5. **Permission matrix** (role × object × action × scope).
6. **Blueprint** for each journey that crosses an actor, channel or delay.
7. **Open questions** that only another account, a real user or the vendor could answer.

Each row carries an evidence tag, a source (screenshot number, help URL or doc date) and the date observed, so a later session can tell what is stale.

## Failure modes worth guarding against

- **Mistaking convention for effectiveness.** A [competitive usability evaluation](https://www.nngroup.com/articles/competitive-usability-evaluations/) can compare real users doing the same task. A pattern gallery alone cannot.
- **Screens mistaken for states.** Static captures miss transitions, timing and nondeterministic responses, the behavior the Ramp case only surfaced interactively.
- **Silent gaps.** A map without an “untested” column reads as complete. Make absence explicit, especially for other roles and backstage work.
- **Schema drift.** When a map starts recording IDs, foreign keys or tables the UI never shows, it has left visible behavior. Move that to an inferred note or delete it.
- **Map as user evidence.** The map shows what a product allows. Whether Snowblocks users want it still needs real research.

## Unverified

Public sources and a synthetic illustration only. No live product, participant study or cited skill was exercised here.
