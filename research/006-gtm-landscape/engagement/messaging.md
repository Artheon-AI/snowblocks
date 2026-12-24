# Messaging inboxes: SMS, WhatsApp, social DMs, web chat and shared inboxes

[Study overview](../README.md) · [Products](../index.md) · [Journeys](../journeys.md) · 16 December 2026

This chapter follows a customer conversation through business messaging. It covers how a message arrives on SMS, WhatsApp, Instagram, Messenger or web chat, who or what answers it, when an AI agent gives way to a person, and what the channel owner allows after that. It studies respond.io, Manychat, Front, Twilio and Chatwoot closely. HubSpot, Fin (formerly Intercom), Meta's own Business Agent and several help desks appear where they change the picture.

Evidence labels used below:

- **Documented**: stated in current vendor or platform documentation, pricing or changelogs that loaded on 16 December 2026.
- **Demonstrated**: shown in a public walkthrough or product page, without account access.
- **Operator-reported**: reviews, community threads or practitioner write-ups.
- **Inference**: our reasoning from the above.
- **Unknown** and **plan-specific** are marked where they apply.

Most messaging rules now come from the channel owners (Meta, US carriers and the FCC). Inbox vendors mainly decide how well an operator sees those rules at the moment of reply. The sections are ordered for that reason: channel rules first, then products, then the handoffs between them.

## Channel rules every inbox inherits

### WhatsApp: per-message billing, a narrowing free window and identity without phone numbers

**Billing (documented).** Meta has billed per delivered business-to-user message since 1 July 2025. User-to-business messages are free ([Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)). Starting 1 October 2026, two kinds of message that had been free became chargeable:

- **Service messages.** These are free-form replies inside the 24-hour customer service window. Each business phone number gets 1,000 free service messages a month. The allowance does not roll over, and the 1,001st message is charged. Status webhooks change their pricing type from `free_customer_service` to `regular` ([Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)).
- **Utility templates sent inside the window.** They are charged at the market utility rate and have no free allowance ([Meta non-template pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages/)).

Meta stopped delivering chargeable service messages for solution providers and direct integrators that had no payment method on file by 30 September 2026 (same page). Rate cards change only on the first day of a quarter, and the next change is set for 1 January 2027 ([Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)). Volume tiers apply to utility and authentication messages and never to service messages. National press covered the change in India, Nigeria and Kenya ([Business Standard](https://www.business-standard.com/world-news/whatsapp-business-pricing-changes-from-today-what-indian-firms-should-know-126100100165_1.html), [ThisDay](https://www.thisdaylive.com/2026/08/30/meta-to-charge-businesses-for-whatsapp-messages-from-october-1/), [Nation](https://nation.africa/kenya/business/kenyan-businesses-face-higher-online-costs-as-whatsapp-stops-free-messages-5573738)).

**Inference.** A shared inbox that replies to inbound WhatsApp at volume now pays per reply. AI agents that send several short messages per turn multiply that cost. That makes "messages per resolved conversation" a cost figure as well as a quality figure.

**Meta's own AI is metered separately (documented).** Meta Business Agent messages have been charged since 1 August 2026 at USD 2.00 per million tokens. Meta estimates this at about 4 to 5 cents per message. Volume tiers and free allowances do not apply ([Meta non-template pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/non-template-messages/)). Messages in the free entry point window are still charged when Business Agent sends them. That window opens after a Click-to-WhatsApp ad and can stay open for up to 7 days ([Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)). Meta says that when a business uses a third-party AI, it typically pays the AI provider and the messaging provider separately.

**The free entry point window (documented).** It applies only when the business answers within the service window after a Click-to-WhatsApp ad opened on the Android or iOS app. Desktop and web clicks do not qualify ([Meta pricing](https://developers.facebook.com/docs/whatsapp/pricing)).

**Marketing suppression is partly Meta's decision (documented).**

- Per-user marketing limits adapt to each recipient's read rate and inbox volume. A blocked send fails with error 131049, and Meta says to wait at least 24 hours before retrying. Marketing templates sent inside an open service window do not count toward the limit ([Meta per-user limits](https://developers.facebook.com/documentation/business-messaging/whatsapp/templates/marketing-templates/per-user-limits/)).
- The same page states that WhatsApp "does not currently deliver marketing template messages" to users with US phone numbers.
- Third-party guides list error 131050 as the code for a user who stopped a business's marketing in WhatsApp ([Wati](https://www.wati.io/en/blog/whatsapp-error-131049/)). We did not find that code in the Meta text we read.

**Inference.** For WhatsApp, a suppression list has three layers. The first is the business's own opt-outs. The second is the user's in-app marketing stop, which the platform reports back. The third is Meta's adaptive throttle, which the business can only observe through errors.

**Identity is moving off the phone number (documented).**

- Business-scoped user IDs (BSUIDs) have appeared in webhooks since early April 2026. Businesses could reserve usernames from 29 June 2026, and sending to a BSUID was announced for July 2026 ([Meta BSUID docs](https://developers.facebook.com/documentation/business-messaging/whatsapp/business-scoped-user-ids/)).
- When a user adopts a username, their phone number is left out of webhooks. The exceptions are a message or call in either direction within the last 30 days on that business number, or the user being in the business's contact book.
- A BSUID is scoped to one business portfolio and is regenerated when the user changes phone number. One-tap, zero-tap and copy-code authentication templates still need a phone number.
- Twilio exposes the BSUID as `ExternalUserId` and tells customers to stop assuming that `to` and `from` hold E.164 numbers ([Twilio changelog, 18 Feb 2026](https://www.twilio.com/en-us/changelog/whatsapp-usernames--new-business-scoped-user-id--bsuid--field-re)).

**Inference.** Any CRM join, dedupe rule or suppression list keyed only on phone number will miss some WhatsApp users. The same person also gets different IDs across business portfolios. Agencies that run several client portfolios therefore cannot merge contacts by BSUID.

**General-purpose AI assistants (documented policy, reported enforcement).** Meta's WhatsApp Business terms barred general-purpose AI assistants from the Business API, and press reports date the ban to January 2026. On 9 June 2026 the European Commission ordered Meta to restore free access for rival assistants while its antitrust case runs ([Irish Times](https://www.irishtimes.com/business/2026/06/09/eu-orders-meta-to-open-whatsapp-to-rival-ai-agents/), [The Next Web](https://thenextweb.com/news/eu-meta-whatsapp-ai-rivals-interim-order), [Law Society Gazette](https://www.lawsociety.ie/gazette/top-stories/2026/june/metas-ai-rivals-must-have-whatsapp-access/)). The [Commission decision, Articles 1–4](https://ec.europa.eu/competition/antitrust/cases1/202643/AT_41034_1087.pdf#page=94) specifies interim reinstatement on the terms preceding the October 2025 policy change. The decision concerns third-party general-purpose assistants. Current implementation in each market was not verified. Business support agents that answer about the business's own products fall outside this ban in every account we read.

### Instagram and Messenger: 24 hours, a human-only 7-day extension and one comment reply

**Documented** ([IG messaging API](https://developers.facebook.com/docs/instagram-platform/instagram-api-with-instagram-login/messaging-api), [Messenger and IG policy](https://developers.facebook.com/documentation/business-messaging/messenger-platform/policy)):

- The standard window is 24 hours from the user's last action. After a Click-to-Direct or Click-to-Messenger ad, it can last up to 7 days.
- The Human Agent tag allows manual replies for a separate 7-day period. Third-party guides describe it as requiring App Review ([ReplyRep glossary](https://replyrep.io/glossary/human-agent-tag)). Automated messages may not use it.
- Automated (not hybrid) bots must respond to any input within 30 seconds. Where the law requires it, they must disclose that they are automated, including when a chat moves from a human to a bot. Meta names California and German users. A bot not fixed within 7 days can lose sending ability.
- Private replies to comments must be sent within 7 days of the comment, and only one message is allowed. Follow-ups are allowed only after the commenter replies, and within 24 hours of that reply ([private replies](https://developers.facebook.com/documentation/instagram-platform/private-replies)).

**Inference.** The Human Agent tag puts the rule inside the inbox. A message sent between hour 24 and day 7 must actually come from a person. An inbox that lets an AI draft a reply for a person to send has to decide whether that counts as human. Meta does not say.

### SMS in the US: per-carrier surcharges, registration and an opt-out rule that changed in November

**Cost stack (documented, Twilio as reference).** Twilio's US page, "current as of November 2026", lists ([Twilio US SMS pricing](https://www.twilio.com/en-us/sms/pricing/us)):

| Item | Price per segment or message |
|---|---|
| Base SMS, outbound or inbound | $0.0083 |
| AT&T carrier fee, outbound / inbound | $0.0035 / $0.0035 |
| T-Mobile carrier fee, outbound / inbound | $0.0045 / $0.0025 |
| Verizon carrier fee, outbound | $0.005 |
| Failed message processing fee | $0.001 per failed message |

**Registration fees (operator-reported).** The Twilio page does not list 10DLC amounts. Third-party trackers cite a TCR schedule of $4.50 per brand and $1.50 to $10 a month per campaign, plus provider vetting fees ([Tychron](https://www.tychron.com/the-campaign-registry/), [A2P Ready](https://a2pready.com/a2p-10dlc-news/)). Twilio added more detailed 10DLC campaign rejection codes from 9 December 2026 ([Twilio changelog](https://www.twilio.com/en-us/changelog)).

**Opt-out handling (documented).**

- Twilio honours STOP, UNSUBSCRIBE, END, QUIT, STOPALL, REVOKE, OPTOUT and CANCEL by default on long codes. Later sends fail with error 21610 ([Advanced Opt-Out](https://www.twilio.com/docs/messaging/tutorials/advanced-opt-out), modified 25 September 2026).
- Advanced Opt-Out is off by default. Once enabled it applies per Messaging Service, and only support can disable it. On US toll-free numbers, STOP always unsubscribes, and only START or UNSTOP reverses it.
- For short codes, the docs warn that Advanced Opt-Out keywords override the short code's own keywords, which "can create a compliance risk".

**The FCC rule (documented by law firms).** The FCC replaced the "revoke all" rule, which had been pushed back to 31 January 2027, with order FCC 26-67, effective 25 November 2026 ([Nelson Mullins](https://www.nelsonmullins.com/insights/alerts/fcc-download/all/fcc-adopts-overhaul-of-tcpa-consent-revocation-rules-revoke-all-narrowed-exclusive-opt-out-methods-permitted-and-fraud-alert-exemption-expanded), [National Law Review](https://natlawreview.com/article/fcc-adopts-overhaul-tcpa-consent-revocation-rules-revoke-all-narrowed-exclusive-opt)).

- An opt-out sent in reply to an informational robotext now covers only that category.
- Senders may make up to three automated methods the exclusive revocation channels if every message discloses them.
- Further proposals are open for reply comments until 28 December 2026. They include a shorter honouring deadline than 10 business days, mandatory two-way texting and a "revoke all" option.

We did not read the Federal Register text.

**Inference.** "Stop" is now scoped by message category in US law, by Messaging Service at Twilio, by business at WhatsApp and by Meta's throttle on top of that. No product we read shows one suppression record that spans these scopes.

## How the five products handle assignment, AI takeover and cost

### respond.io: AI agents that assign, call and hand back inside a contact-based plan

**Plans (documented, [pricing](https://respond.io/pricing)).**

- Starter $79, Growth $159 and Advanced $279 a month on yearly billing. The page's structured data lists $99, $199 and $349 on monthly billing.
- 5 to 10 users included, with extra users at $12 to $24 a month.
- Monthly active contacts start at 1,000. Overage is $12 per 100 contacts on Growth and $15 on Advanced.
- AI Agents are included from Growth upward. Extra AI credits cost $15 per 1,000, with a hard cap at 200% of the allowance.
- WhatsApp fees are passed through from Meta. respond.io says it adds no markup and waived the card fee on WhatsApp top-ups from 1 October 2026 ([respond.io blog, 3 Sep 2026, modified 15 Dec](https://respond.io/blog/whatsapp-pricing-change-2026)).

**Assignment and handoff (documented, [AI skill: assign](https://respond.io/help/ai-skills/ai-skill-assign-to-agent-or-team), modified 9 Dec 2026).**

- The AI agent assigns by round robin (the default) or by fewest open conversations, within one team. It can target named people and prefer online agents with fallback chains. It can also unassign or reassign to another AI agent.
- To stop the AI replying after a handoff, the operator writes an instruction such as "Do not respond to the Contact when assigning". The page does not say when or whether the AI resumes. Assignments cannot be scheduled.

**Recent changes (documented, [changelog](https://respond.canny.io/changelog)).**

- 15 April 2026: online-only assignment and ad-aware replies ([entry](https://respond.canny.io/changelog/two-new-ai-agent-upgrades)).
- 18 November 2026: WhatsApp call-permission templates that can be sent after the 24-hour window.
- 20 November 2026: voice AI transfers to humans with automatic fallback.
- 26 November 2026: calendar and HubSpot skills.
- 30 November 2026: an Outbound skill. Assigning a new lead to an AI agent makes it message or call the lead at once, and reassigning cancels its scheduled call.
- We read only the first page of the changelog (18 November to 14 December).

**Inference.** respond.io treats the AI agent as a member of the assignment model. That makes ownership visible in one field. It also means the rule that stops the bot after a handoff lives in free-text prompt instructions, and the operator has to test it.

**Operator-reported.** Reviewers praise team assignment for WhatsApp handover. An agency reviewer on Capterra says workflows "break often", and several reviewers mention a learning curve ([Capterra](https://capterra.com/p/179311/Rocketbots/reviews/), [G2 comparison](https://www.g2.com/compare/front-vs-respond-io)).

### Manychat: Instagram-first automation with AI bundled into contact tiers

[Manychat's Active Contacts guide](https://help.manychat.com/en/articles/17742213-active-contacts) confirms the allowances below. The [Pro guide](https://help.manychat.com/en/articles/17742197-pro-plan) confirms its own prices and says the new plans apply by default to accounts created from 2 March 2026. Other prices and bundled AI below come from [Tidio's review, updated 22 November](https://www.tidio.com/blog/manychat-review/), a competitor's account. Compare the same account vintage and region before quoting.

| Plan | Annual / monthly price | Active contacts | AI included |
|---|---|---|---|
| Free | $0 | 25 | No |
| Essential | $14 / $17 | 250 | No |
| Pro | $29 / $39 | 2,500 | Yes |
| Business | $69 / $99 | 7,500 | Yes |
| Advanced | $139 / $199 | 25,000 | Yes |

**One conversation, several possible meters.** Multiple messages from a recognized contact count once per billing month. The same person on Instagram and TikTok may count twice if the identifiers do not connect. Overage does not stop automations immediately. Manychat warns that sustained excess can eventually pause them. Pro lists $0.05 per additional contact on monthly billing or $0.038 on annual billing. The general Active Contacts guide lists custom pricing on Advanced.

**Who takes over?** Pro includes two [Inbox seats](https://help.manychat.com/en/articles/17742012-manychat-inbox) and permits a third. [Auto-assignment](https://help.manychat.com/en/articles/17742307-conversations-auto-assignment) can distribute conversations among available people or use rules to select a group. Seat, availability and conversation limits can all change the result. The public guide does not establish access to every rule on Pro. A separate [pause action](https://help.manychat.com/en/articles/17742075-how-to-pause-all-automations) can suspend automation for 30 minutes or indefinitely, with intermediate choices. Assignment alone is insufficient evidence that a queued message has stopped.

**AI scope.** [Manychat's AI guide](https://help.manychat.com/en/articles/17742091-power-up-your-chat-marketing-with-manychat-ai) distinguishes an AI step in a flow from replies to questions in messages or comments. [LeadResponse, 24 October](https://leadresponse.co/blog/manychat-ai-review), a competitor, describes confidence-based escalation and booking by link. The actual escalation threshold and any availability check remain unverified.

- Trustpilot reviews (2.1 on 306 reviews per Tidio) cite Instagram connection failures and billing complaints ([Trustpilot](https://ca.trustpilot.com/review/manychat.com)). G2 averages 4.5 ([G2](https://www.g2.com/products/manychat)).

**Inference.** Manychat's unit is the active contact. Comment-to-DM campaigns can therefore inflate cost without any human conversation taking place. The question for a mixed-channel campaign is whether a returning buyer keeps the same owner when the platform sees a second identity.

### Front: seat-based shared inbox that added external AI agents and repriced Autopilot

**Plans (documented, [pricing](https://front.com/pricing)).**

- Starter $25, Professional $65 and Enterprise $105 per seat a month on annual billing.
- Starter is single-channel. Professional adds SMS, social and WhatsApp.
- Native WhatsApp is billed as "Meta-billed WhatsApp costs + 20% admin fee".
- Copilot costs $20 per seat a month and is included in Enterprise.
- Autopilot starts "at $0.39 /conversation".

**Dated changes (operator-reported via a price tracker).** [PricingSaaS](https://pricingsaas.com/companies/front/diffs/2026W42) records these changes:

- Around 11 October 2026, Smart QA and Smart CSAT moved to Enterprise only.
- In the same capture, the comparison table added "External AI agents (Claude, Codex, Sierra)", Compass and an MCP server.
- Around 8 November, Autopilot's advertised starting price moved from $0.05 to $0.39.

**Billing definitions.** [Front's 23 November guide](https://help.front.com/en/articles/4890624) confirms the distinction reported by [competitor Macha](https://www.getmacha.com/blog/front-ai-pricing-vs-per-action). A draft or action intended for a person to take over costs $0.39. Resolution costs $0.89. The higher applicable level is billed once. For Resolve, SMS, WhatsApp and custom channels, Front looks for a teammate reply within 24 hours. On email and the portal it uses 72 hours.

A rep replying after 30 hours would still be inside the email window but outside the WhatsApp window. The guide does not say that a late WhatsApp response reverses a billed resolution. [Front's agent guide](https://help.front.com/en/articles/4991744), updated 8 December, describes assigning work to native and external agents. It also cautions that knowledge edits can take hours to reach replies. See [knowledge and recurring work](../work/knowledge.md).

### Twilio: channel plumbing that is growing an agent harness

**Documented.**

- Twilio sells the parts underneath other inboxes: numbers, 10DLC, WhatsApp senders, opt-out handling and Flex.
- Its Conversations docs, modified 13 November 2026, now describe "an agentic harness for conversational customer engagement" ([Twilio Conversations](https://www.twilio.com/docs/conversations)). The harness has these parts:
  - Conversation Intelligence
  - Conversation Relay
  - Conversation Orchestrator
  - Conversation Memory
  - Enterprise Knowledge
  - the open-source Agent Connect
- Using it requires the new Console and acceptance of an AI features addendum.
- The docs state no GA or beta status for the components.

**Changelog, 13 November to 15 December 2026** ([Twilio changelog](https://www.twilio.com/en-us/changelog)):

- AI agent supervision for task completion and hallucination detection, in public beta (17 November).
- WhatsApp Max Price, generally available (17 November).
- Sticky Sender for WhatsApp in Messaging Services (17 November).
- Notify end of life moved to 31 October 2027 (18 November).
- Flex profiles from Conversation Memory, in public beta (3 December).
- WhatsApp Utility Direct Send with media and no template pre-approval (4 December).
- Redaction for Conversations, generally available (15 December).

Programmable Chat in Flex reached end of life on 1 June 2026 ([Twilio changelog](https://www.twilio.com/en-us/changelog/programmable-chat-in-flex-reaching-end-of-life-on-june-1--2026)).

**Inference.** Twilio's handoff model is code. A team builds routing in Studio, Flex or its own app, and Twilio supplies supervision signals. WhatsApp Max Price and failed-message fees are the levers that turn Meta's and the carriers' pricing into a budget control.

### Chatwoot: open-source inbox that made the AI agent an assignee

**Plans (documented, [pricing](https://www.chatwoot.com/pricing)).**

| Cloud plan | Price per agent a month | Captain credits | Notes |
|---|---|---|---|
| Hacker | $0 | None | 2 agents, 500 conversations a month, no Captain |
| Startups | $19 | 300 | |
| Business | $39 | 500 | |
| Enterprise | $99 | 800 | |

- Extra credits cost $20 per 1,000 and are non-refundable.
- Self-hosted Captain needs a paid tier. Third-party reviews say self-hosted Captain runs on the operator's own OpenAI key ([Macha](https://www.getmacha.com/blog/what-is-chatwoot)).

**Handoff and assignment (documented).**

- 18 August 2026: "Choose who Captain responds to and when", with handoff to the Open queue (changelog summary).
- 18 September 2026 (v4.18.0): Captain assignment, scenario and tool controls for Enterprise ([GitHub releases](https://github.com/chatwoot/chatwoot/releases)).
- 20 November 2026 ([changelog](https://www.chatwoot.com/changelog)):
  - Operators can assign a conversation to Captain, which sets it to Pending, and take it back in one click.
  - The dashboard sounds an alert when a bot hands a conversation to the team.
  - v4.20.1 reduced "unnecessary Captain handoffs when waiting for customers".
- 18 November 2026 (v4.20.0): Captain MCP connections and Instagram Unified Login.
- Built-in Captain actions are FAQ lookup, handoff to human and resolve. Up to 15 custom HTTP tools are allowed per account. Notes, priority and labels are listed as coming soon ([AI actions lesson](https://www.chatwoot.com/hc/user-guide/articles/1777328078-lesson-5-ai-actions), updated 27 April 2026).

**Operator-reported.** Reviewers flag a fiddly first WhatsApp connection and having to re-authorise WhatsApp, Instagram and Messenger when moving instances. They also cite several 2026 CVEs that self-hosters must patch quickly ([ToolsGavel](https://toolsgavel.com/tools/chatwoot/), [Macha](https://www.getmacha.com/blog/what-is-chatwoot)). v4.20.3 lists 19 security fixes (GitHub releases).

## Adjacent products that change the picture

- **Meta Business Agent (documented).** Announced on 3 June 2026 at Meta's Conversations event for the WhatsApp Business app, Instagram, Messenger and Business Suite. It started with "a select number of businesses" and was free at first, with paid subscriptions to follow. The only handoff wording is "lets you decide when a team member steps in" ([WhatsApp Business blog](https://whatsappbusiness.com/blog/introducing-meta-business-agent-ai/)). A vendor guide says the agent stops sending after a handoff but can still see the thread, and can be handed back ([The Chat Quotient](https://www.thechatquotient.com/en/blog/meta-business-agent-human-handoff/)). **Inference:** the channel owner now sells the AI layer that inbox vendors also sell, and prices it per token on the same invoice.
- **HubSpot (documented in community release posts).** A post dated 8 June 2026 describes WhatsApp Business app coexistence with HubSpot Inbox and Help Desk, with a 180-day backfill ([HubSpot community](https://community.hubspot.com/t/the-may-2026-industry-edit-essential-hubspot-updates/150129)). The July 2026 update added Customer Agent statuses that cannot be edited by hand: Pending, Awaiting Human Assignment, Handed Off and None ([HubSpot community](https://community.hubspot.com/t/july-2026-product-updates/155091)). SMS in Help Desk needs a 10DLC-registered number, and agents cannot start an SMS from Help Desk ([HubSpot KB](https://knowledge.hubspot.com/help-desk/set-up-sms-messaging-for-support-communications)).
- **Fin (formerly Intercom).** Fin charges $0.99 per outcome and $1.99 per voice outcome, with a $49 monthly minimum covering 50 outcomes (documented, [Fin pricing](https://fin.ai/en/pricing)). The [billing guide](https://fin.ai/help/en/articles/13975800-fin-pricing-outcomes) distinguishes completed Procedures designed to hand off (billable) from a customer asking for a person or a default escalation (free). See [the full distinction](../lifecycle/retention.md#what-fin-counts-and-bills). WhatsApp and SMS are billed per message on top.
- **Help desks with per-resolution AI (operator-reported).** Third-party comparisons put Help Scout at $0.75 per resolution and Zendesk at $1.50 per committed automated resolution. They report that Gorgias bundled its AI Agent with overage of up to $1.50 and added Instagram and Facebook DMs in summer 2026. The same tables show WhatsApp as a helpdesk-only channel for Gorgias, and Zendesk's AI agent as unavailable on WhatsApp ([Macha price tracker](https://www.getmacha.com/blog/help-desk-price-increases-2026), [MyAskAI](https://myaskai.com/blog/zendesk-ai-gorgias-automate-comparison-2026), [UsagePricing](https://usagepricing.com/blueprint/activity/gorgias-2026-07-14-ai-agent-bundled-overage)). We did not verify these on vendor pages.
- **WhatsApp-first inboxes (operator-reported, low confidence).** Wati, Trengo, Kommo and SleekFlow sell AI agents bundled into WhatsApp seat plans. Trengo's AI is reported at about €0.25 to €0.30 per AI-handled conversation. Article figures disagree widely ([InstantReply](https://www.instantreply.co/blog/whatsapp-team-inbox-pricing-per-seat), [SetSmart](https://setsmart.io/blog/trengo-alternative)).

## Handoffs traced end to end

### From AI agent to person

| Product | How the handoff fires | What stops the AI | What the person sees | Evidence |
|---|---|---|---|---|
| respond.io | AI skill assigns by round robin, least open or a named person, preferring online agents | A prompt instruction | An assigned conversation | Documented |
| Chatwoot | Captain handoff action, or a person takes the conversation back | Reassignment away from Captain | Alert sound and tab badge on handoff, then the Open queue | Documented |
| Front | Playbook-defined handoff | Unknown | Unknown without access | Documented for billing and agent setup |
| HubSpot | Customer Agent status moves to Awaiting Human Assignment, then Handed Off | Status change | A ticket status | Documented |
| Meta Business Agent | Business-defined triggers | The agent stops sending but keeps reading | The same thread in the app | Documented in outline, mechanics operator-reported |
| Manychat | Assignment rules or manual takeover | Pause action | Inbox folders | Documented, exact AI threshold unknown |

**Exception paths that recur.**

- The person picks up after the WhatsApp or Instagram window has closed. WhatsApp then needs a template and Instagram needs the Human Agent tag. Inbox vendors handle this unevenly. Zendesk blocks the composer until the customer writes again ([Zendesk](https://support.zendesk.com/hc/en-us/articles/5869718332954-Working-with-WhatsApp-template-messages)). Social Intents sends a configured re-engage template automatically ([Social Intents](https://app.socialintents.com/docs/whatsapp-sms/whatsapp-templates-media-sessions)). Some tools surface raw "re-engagement" errors ([DoubleTick](https://learn.doubletick.io/re-engagement-error-while-sending-a-message-in-the-open-reply-window)).
- No human is online. respond.io supports fallback chains. Elsewhere the outcome is unknown without access.
- The AI hands off while waiting for the customer. Chatwoot shipped a fix for exactly this in v4.20.1.
- An Outbound AI agent is on a call when assignment changes. respond.io ends the call and then assigns.

### From person back to AI

Chatwoot (assign to Captain) and respond.io (reassign to an AI agent) document this direction explicitly. Meta's policy adds a disclosure duty when a chat moves from human to automated where the law requires it ([policy](https://developers.facebook.com/documentation/business-messaging/messenger-platform/policy)). We found no product that inserts that disclosure automatically. **Unknown.**

### From a personal phone to a business number

**Documented coexistence path.** Meta's coexistence lets a number stay on the WhatsApp Business app while connecting to the Cloud API ([Meta onboarding](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users.md)).

- The app needs version 2.24.17 or later.
- Individual chats from the last 6 months can sync if the business taps Confirm within 24 hours of onboarding. Group chats never sync. Each sync runs once.
- Throughput is fixed at 20 messages per second.
- In the app, disappearing and view-once messages, live location and new broadcast lists are turned off.
- Linked companion devices are unlinked.
- Messages sent from the app are echoed to the API through `smb_message_echoes`. They stay free and do not open or extend Cloud API windows. A contact who wrote before onboarding can get only a template until they write again.
- Offboarding happens in the app. The Deregister API cannot be used on a coexistence number.
- HubSpot, respond.io, Wati, 360dialog and others build on this ([360dialog](https://docs.360dialog.com/docs/resources/phone-numbers/coexistence), [Wati](https://support.wati.io/en/articles/11822421)).

**Personal numbers are the hard case (operator-reported).** Vendor guides agree on these points ([TimelinesAI](https://timelines.ai/perspectives/personal-vs-company-numbers-pick-company), [Avila](https://avilaops.com/en/blog/dado-de-cliente-no-whatsapp-pessoal-do-funcionario)):

- When reps sell from personal WhatsApp accounts, the relationship leaves with the rep.
- Chats on a personal phone do not move to a business number.
- The usual fix is a parallel period of about 30 days, in which the personal number points customers to the company number.

Some vendors instead sync personal accounts into a company view, which leaves number ownership with the rep.

**Inference.** The 6-month, Confirm-within-24-hours sync is a one-time event. A team that skips it or onboards late loses history for good unless it offboards and repeats the flow. The first contact after migration also costs a template.

## Costs operators now carry

A single inbound WhatsApp support thread in late 2026 can include:

- the inbox seat or contact fee
- AI credits or a per-conversation AI fee (Front $0.39 to $0.89, Fin $0.99, Chatwoot credits, respond.io credits)
- Meta's service-message charge after 1,000 a month per number
- a utility template charge if a template is sent inside the window
- a template charge to reopen the thread after 24 hours
- for Meta's own agent, a token charge of about 4 to 5 cents per message
- any vendor markup, such as Front's 20% WhatsApp admin fee

US SMS adds about $0.012 to $0.013 per outbound segment once carrier fees are included (Twilio base plus AT&T or Verizon), plus 10DLC fees. **Inference:** usage costs from three parties (the vendor, Meta or the carriers, and the AI) now sit on one conversation. They are metered in different units: contacts, seats, messages, tokens and outcomes.

## Operator friction that recurs in public accounts

- **Setup and reconnection.** Reviewers of Manychat and Chatwoot describe Instagram and WhatsApp connections that fail or must be re-authorised after moves (Trustpilot, ToolsGavel).
- **Window errors at reply time.** Help desks still surface Meta's window rule as an error after a send fails (GoHighLevel, DoubleTick, Zendesk).
- **Broken automations.** The respond.io agency review on Capterra and the Manychat Trustpilot reviews say workflows break.
- **Unclear bot stop after handoff.** respond.io relies on prompt text, and Meta Business Agent keeps reading the thread.
- **Billing surprises.** Front's Autopilot list price rose about eightfold in November by tracker capture. Manychat's free tier dropped to 25 contacts. Meta moved service replies from free to paid with a payment-method cut-off.

## Adoption, enthusiasm and prominence kept apart

- **Adoption with a unit and date.** Meta says "more than one million businesses" use its Business Agent (WhatsApp Business blog, 3 June 2026, no definition of use). We found no 2026 adoption figures with a unit for respond.io, Manychat, Front, Chatwoot or Twilio messaging.
- **Review volume, a prominence signal.** As of December 2026: respond.io 470 G2 reviews at 4.8. Manychat 159 to 165 on G2 at 4.5 and 306 on Trustpilot at 2.1. Chatwoot is reported at 16 G2 ratings.
- **Enthusiasm.** Most 2026 web content on these tools is vendor or competitor SEO. Examples are Macha on Front, LeadResponse and Tidio on Manychat, and respond.io's own "best of" lists. We weighted it accordingly.
- **Emerging AI approaches.**
  - The AI agent as an assignee: respond.io and Chatwoot.
  - Outcome or per-conversation AI billing: Front, Fin and help desks.
  - External agents and MCP inside the inbox: Front's comparison table and Chatwoot's Captain MCP.
  - The channel owner selling its own agent: Meta.
  - Supervision signals for AI agents: Twilio, in beta.

## Limits of this chapter

- Several pages loaded only in part. Our fetch tool read about 40,000 characters of each long page, so the June to mid-November entries in the respond.io, Twilio and Chatwoot changelogs are incomplete. Chatwoot's mid-year entries are from a summary.
- Manychat's full price table, the Omdia analysis and Meta's WhatsApp terms were unavailable. Individual help articles were accessible.
- Page refresh dates often differ from event dates. Front's pricing page shows no date. PricingSaaS dates are capture dates. GitHub release dates show no year, and we inferred 2026.
- No signed-in tests were run. The web search found little first-hand discussion on Reddit. [The separate X sample](../field-notes.md) is strongest on email follow-up.

## What account access would settle

- In respond.io, whether the AI resumes after a human closes a conversation, and how assignment behaves when no one is online and the fallback chain is empty.
- In Front, the exact Autopilot handoff and resolution rules and invoice lines, and whether a late human reply after 24 hours on WhatsApp reclassifies a resolution.
- In Manychat, current plan limits, when active contacts are counted from comment automations, and how live chat pauses flows.
- In Chatwoot, Captain credit use per conversation, and what the composer does after the WhatsApp window closes.
- In Twilio, how Conversation Orchestrator routes between AI and Flex, and what the AI supervision beta flags in practice.
- In Meta, the WhatsApp terms clause on AI providers and its EEA scope, Business Agent's paid plan, and the invoice line items showing service, utility and Business Agent charges after 1 October 2026.
- Across all of them, whether one opt-out can suppress a contact on SMS, WhatsApp and Instagram together, keyed on phone number and BSUID.
