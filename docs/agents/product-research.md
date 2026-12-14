# Study a product through its users' work

Start with the decision this study could change. For example, can a founder move from a reply to a booked meeting without building an automation? Choose one to three products with strong evidence for the job. Consider a popular specialist, a promising AI-first product or a suite where the handoff crosses several tools. Explain why each earned a place. Check [existing studies](../../research/README.md) first.

## Explore before scripting

1. **Set up a fair comparison.** Use the same synthetic customer, task and success criteria in each product. Record date, plan, role, device and starting state. Use an authorized test account. If access is missing, record the gap and keep any public research separate.
2. **Map the app.** Start from first sign-in. Inventory the main destinations, what each page contains, how it is laid out and the primary action. Record which sections you entered, skipped or could not access. Cover the whole navigation at low detail, then follow the important journeys in depth.
3. **Work like a new user.** Try the job unaided. Capture the first useful result. Repeat with populated data and shortcuts. Interrupt the job, return, then try one realistic mistake or exception. Compare the manual path with available AI or automation features. Use drafts or test destinations for external actions.
4. **Follow one record.** When changing screens, accounts or tools, check what happened to the data, selection, permissions and next action. Identify which behavior was automatic, required setup or depended on the operator. Check the destination before trusting a success message.
5. **Check the evidence.** Look up the product site, official help, API and MCP docs after the walkthrough. Mark each claim observed, documented, inferred or untested. If a guide and the screen disagree, record the difference. Explain plausible design trade-offs as hypotheses.

## Leave evidence another session can use

Save numbered screenshots of meaningful states and a short log. One row per decision or transition is enough.

| Step | Goal and entry point | Action | Visible result and what carried over | Evidence |
| --- | --- | --- | --- | --- |
| 03 | Resume a call list after opening a deal | Go back | Same filters, next contact selected | 03-return.png |

Keep raw captures and logs in ignored `.scratch/` storage. Put sanitized evidence and the study under the Snowblocks project in Notion and link it from the issue. Exclude credentials, live customer data and session material. A shareable summary can go in the repo’s numbered research collection.

Compare products at the point where a user makes a decision. State the problem, which pattern helped, what it cost, and what Snowblocks should adopt, simplify, omit or prototype in its own design language. Name a result that would change the recommendation.

Use the shared browser for exploration. [Journey Capture](https://github.com/Cognivyn/agent-skills/blob/main/journey-capture/SKILL.md) illustrates a step log with screenshots. [Rea browser scenarios](https://github.com/morluto/rea/blob/main/docs/guides/web/browser-scenario-contract.md) can help replay a known sequence. Neither is required to observe a user journey.
