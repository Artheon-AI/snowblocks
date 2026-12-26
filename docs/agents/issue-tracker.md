# Issue tracker

Maintainers track internal planning in Artheon’s **Issues** database in Notion, using workspace links from private agent instructions rather than public URLs. Read **Project management for agents** and **How we plan and build Snowblocks** before changing issues.

- Scope every lookup to the **Snowblocks** project. Search before creating. For an ID or URL, verify the project and read the body and comments.
- Use the Issue template. Set Project and Owner (named person or requester). Start in Backlog unless scheduled or already underway. Unsolicited suggestions go to Triage. Leave Cycle, Due and Estimate empty unless requested.
- Use **Parent issue** for hierarchy and **Blocked by** for prerequisites. Create issues first, then wire dependencies and verify them. Use named links under **Links** for context.
- Keep each decision, its top-level spec and the spec’s phases in the same milestone. Follow the map’s suggested order when choosing work. Use blockers only for actual prerequisites.

## Wayfinding operations

- Put `wayfinder:map` on a top-level issue and `wayfinder:grilling`, `wayfinder:prototype`, `wayfinder:research` or `wayfinder:task` on each child. Put these markers in the body. Leave triage labels off both.
- Given a child, follow its parent to the map and return to that question. Given only a map, query its children in creation order unless Notes specify another order. Take the first Backlog or Todo question whose blockers are Done or Canceled. Owner is prefilled, so **In progress** marks the claim. Set it and confirm Owner before working. Skip claimed questions.
- Resolve one question per session, except research. Record the answer and any agent choices in **Progress**, mark Done and append a linked gist to **Decisions so far**. Re-read before editing the map to preserve concurrent work. Update affected questions and dependencies.

## From decision to delivery

- `/to-spec` creates a separate top-level issue named `Spec: <topic>`. Keep the spec in **What to do**, acceptance checks in **Done when** and reciprocal links to the decision in **Links**. Local drafts belong in `.scratch/<feature>/spec.md`.
- `/to-tickets` creates phases, the tickets of the spec, under it. Each phase delivers one observable result and fits a fresh session. A phase that builds a feature includes its command in the CLI, in text and JSON, and its page in the feature map, and says so in **Done when**. Use `ready-for-agent` on agent-ready specs and phases. Track dependencies between specs separately from dependencies between decisions.
- The second-to-last build phase of every spec uses what the spec built from goals alone, and fixes what makes someone guess. An agent that has not read the code gets a goal, such as inviting a teammate, and the address or machine it needs. It reaches each goal once with the CLI and once with the tools of agents. After the fixes, another fresh agent repeats the goals that failed. A fix gets a test where one can hold it. It is one phase for both ways because both run the same [table of actions](../adr/0010-one-table-of-actions.md): side by side they show where one says less than the other, and a cause in the table is fixed once for both. It is blocked by all phases before it, because earlier there is not yet a whole to use.
- The last build phase of every spec verifies the integrated app, as [AGENTS.md](../../AGENTS.md) describes. It is blocked by all the others. Name a browser or Computer Use pass there, and only when the change calls for it. The session that runs `/implement-spec` does this phase itself, because it starts the reviewers and the verifier.
- Check the map and the project’s delivery guide for adoption requirements. They become a phase after the verification. Verify the outcome before closing the spec.
- Start `/implement-spec` from the spec link in a fresh session. A phase unblocks its dependents once verified on the integration branch. Record that commit in **Progress** and keep the phase In progress until merge. At merge, verify acceptance, close delivered phases and leave one summary on the spec with the change link, checks, deviations and limits. Close the spec when all its checks hold.
- When a bug shows up after its spec was verified, say in its issue in one line which check should have caught it. `/retro` reads these lines.
