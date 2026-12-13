# Grok Bot and the shared computer

[Market survey](../README.md) · [Personal agents](personal-agents.md) · [Agent workspaces](../experience/agent-workspaces.md) · [Sandboxes](sandboxes.md)

A sales team wants an overnight check of tomorrow’s accounts, a morning list of exceptions, and a draft for each account owner. Grok Bot is interesting here because the product gives several jobs to objects that look very similar in conversation. The **Bot** owns a routine. A **skill** describes how to do work. A **trigger** decides when to start it. The **computer** belongs to the account. Those distinctions are visible when a job runs twice, a login disappears, or one Bot inherits another’s work. This is a reconstruction from the [product overview](https://docs.grok.com/grok-bot/overview), [computer guide](https://docs.grok.com/grok-bot/computer-and-apps) and [routines guide](https://docs.grok.com/grok-bot/skills-routines-and-automations).

## From demonstration to routine

1. **Show one pass.** Imagine opening tomorrow’s appointments, finding the associated account, then marking missing proposals. The teaching flow records visible interaction for up to ten minutes, without microphone audio. The result is a draft skill. A correct demonstration with a complete account gives little information about a missing customer, ambiguous name or inaccessible proposal. The guide calls out adding decisions and exception handling to the draft. [Teaching a skill](https://docs.grok.com/grok-bot/skills-routines-and-automations)
2. **Attach a clock.** The owner describes a recurring job in conversation. On mobile, *Add routine* starts a message. The saved schedule appears in words under *When to run*. The Bot timezone can follow the computer or stay fixed. Creating an 08:00 schedule at 08:05 leaves the first scheduled run until the next occurrence. *Test* starts a separate check. Closing the laptop leaves the cloud schedule intact. [Schedules and testing](https://docs.grok.com/grok-bot/skills-routines-and-automations)
3. **Replace a scan with an event.** A proposal arriving by email can trigger work. A new row on a site without native events can instead be watched. The initial check establishes what already exists, so it will miss yesterday’s unresolved rows by design. Subsequent checks default to ten-minute intervals. An initial audit and an ongoing watcher therefore answer different questions. [Routine triggers](https://docs.grok.com/grok-bot/routine-triggers)
4. **Return a decision.** A Bot can assemble a list, pass work to another Bot and ask for review. The campaign example in the [overview](https://docs.grok.com/grok-bot/overview) illustrates this sequence. It does not establish that each downstream operation is independently gated, that a handoff is atomic or that every account will be visited exactly once.

## Three places where one login is insufficient

| Task | Observable boundary | What can look like a broken routine |
| --- | --- | --- |
| React to a Slack message | Several event sources use a Grok Build connection separate from the Bot’s app connection. The app must be in the channel. Direct messages use polling. [Event routing](https://docs.grok.com/grok-bot/routine-triggers) | The Bot can read a channel on demand yet never wake for a new message. |
| Read an account’s files | A Workspace administrator can hold up the Google integration. Repeating consent cannot settle that review. [Computer and apps](https://docs.grok.com/grok-bot/computer-and-apps) | A connected trigger can lead to an inaccessible input. |
| Continue a browser session | The user can take control for an interactive login, finish and return control to the Bot. The desktop has a distinct setting for local execution. [Handoffs](https://docs.grok.com/grok-bot/approvals-security-and-privacy) | An unattended job can be waiting for a person despite a healthy cloud computer. |

A fourth case is particularly easy to misread in logs. A webhook can return HTTP 200 even when the request fails a narrowing filter. That response alone establishes neither that a run began nor that a draft exists. The guide directs the operator to chat for the outcome. A Gmail trigger or a watched app also has to stand alone on its routine. [Webhook and trigger restrictions](https://docs.grok.com/grok-bot/routine-triggers)

## What is actually shared?

Each Bot gets a screen. Bots can work in parallel, and a single screen takes one computer-use task at a time. Files, browser sessions and command-line credentials on the account’s computer are shared. A second Bot can pick up an exported report using the original login. Calling two Bots “Client A” and “Client B” confers no separate account boundary. This follows directly from the [documented sharing model](https://docs.grok.com/grok-bot/computer-and-apps).

That arrangement also affects recovery. The [troubleshooting guide](https://docs.grok.com/grok-bot/troubleshooting) distinguishes chats stored outside the computer, synced computer files that can be restored, and files that exist only on a user’s desktop. A conversation that still mentions a report is weak evidence that the file is accessible. The [service history](https://status.x.ai/history?incident=grok-bot%2F6y0yq43mvwg2) separately records an incident affecting access to Bot computers. It cannot establish the cause of any particular missed task.

## What does a yes mean?

The [review guide](https://docs.grok.com/grok-bot/approvals-security-and-privacy) describes model-based review and explicit *Ask first* rules. A card shows an operation and inputs. A one-time approval authorizes that operation. A persistent permission changes how similar actions are handled later. A denial holds until another user message. The distinction matters in a list of five drafts. Editing the wording of one item, granting permission for one send and changing the rule for future sends are three separate decisions. None withdraws a message already delivered.

A concrete counterexample comes from [the operator accounts](../fieldwork/operator-reports.md#what-happens-between-bots). One person reports a morning review routine. Another says that an audit repeatedly found a stale listing after the removal job went to the wrong Bot. An audit can be correct even while the work it initiated is still open. A [December 9 discussion of usage](https://www.reddit.com/r/GrokBot/comments/1ygk81h/my_grokbot_usage_is_consuming_way_too_fast/) includes users describing Bots rechecking each other’s results. Neither the thread nor the guides quantify how common that is or establish a change in metering.

## What the public material leaves open

The sources reviewed here do not specify a cross-Bot transaction, an ordering guarantee for competing updates, a way to export an in-flight routine to another host or a ledger proving the external effect of every tool call. Those are evidence gaps. Compare the explicit replay units in [durable workflows](durable-work.md), the host boundary in [remote clients](remote-clients.md) and what a person can see in [visual workflow histories](visual-automation.md).
