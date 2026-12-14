# When is “Send to Attio” worth building?

13 December 2026 · First-party documentation review. No live CRM writes.

**Use the official MCP servers for occasional requests. Build a direct connection when people need to review, repeat or resume a transfer from a Snowblocks selection.** Share the selection and results across destinations. Leave the meaning of a match and the rules for linking records to each CRM.

## What an agent can already do

Suppose a founder selects 20 leads and wants a company and a contact for each. If Snowblocks MCP exposes those rows, the founder’s agent could read them and use a second connection to write to the CRM.

- [Attio MCP](https://docs.attio.com/mcp/overview) offers search, field definitions, creation, updates and an `upsert-record` tool that matches by attributes such as email or domain. Its documented record writes operate one record at a time. [Attio’s examples](https://attio.com/help/reference/how-to-guides/attio-mcp-prompts-and-best-practices) already cover finding prospects in another tool and adding missing companies.
- [HubSpot’s remote MCP tools](https://developers.hubspot.com/docs/apps/developer-platform/build-apps/remote-mcp-server-tools.md) can create, edit and associate records. The write tool previews changes and requires confirmation for creates and updates. [HubSpot](https://developers.hubspot.com/docs/apps/developer-platform/build-apps/integrate-with-the-remote-hubspot-mcp-server) directs bulk imports and unattended work to its APIs.

That route saves Snowblocks from maintaining a second CRM client. The agent still has to reconcile each result with the original selection. Neither tool catalog promises a resumable transfer tied to Snowblocks rows.

## What a direct connection would own

**Before sending**, connect the destination account, check read and write access, and map the selected columns to work email, company domain, name and title. Group people at the same company. Hold rows with missing identifiers, ambiguous matches or conflicting details for one email. Preview which records would be created, reused or linked. Keep existing values by default.

**In Attio**, [people](https://docs.attio.com/docs/standard-objects/standard-objects-people) can have several unique emails and [companies](https://docs.attio.com/docs/standard-objects/standard-objects-companies) several unique domains. A person’s company and the company’s team are opposite sides of one relationship. Check the existing employer before linking. A blind [upsert](https://docs.attio.com/rest-api/endpoint-reference/records/upsert-a-record) can replace a supplied email list and lose alternate addresses. Prefer [create](https://docs.attio.com/rest-api/endpoint-reference/records/create-a-record) for new people and recheck conflicts.

Attio can [match or create the referenced company](https://docs.attio.com/rest-api/guides/linking-referenced-records) by domain while creating the person. A matched company stays untouched. If the person fails, a newly created company survives. Retrying with the same domain reuses it.

**In HubSpot**, [API creation can duplicate a company domain](https://knowledge.hubspot.com/records/deduplication-of-records). Look up the company first and retain its ID. [Contacts](https://developers.hubspot.com/docs/api-reference/latest/crm/objects/contacts/guide) support batch reads by email, but email-based upserts cannot apply partial changes. Read existing contacts and update only approved fields by ID. Check [associations](https://developers.hubspot.com/docs/api-reference/latest/crm/associations/associate-records/guide) separately so adding a link preserves the primary company. For batch creates, [a unique trace ID per input](https://developers.hubspot.com/docs/api-reference/error-handling) lets Snowblocks identify individual failures in a mixed response.

**After sending**, keep the original selection, returned IDs and outcomes for each company, contact and link. If both records exist and linking failed, offer “Retry link.” After a timeout, check the destination before creating anything again.

Try sending two people at the same new company. Interrupt the transfer after the first person succeeds. On resuming, expect one company with both people linked. Sending the same selection again should create nothing, even if someone has edited a title in the CRM since the first send.

The useful shared action is **Send selected rows**. A generic “upsert lead” would hide the choices that matter most when two CRMs treat the same domain differently. Start with Attio if repeat sends justify it. Add HubSpot when there is demand for that same review and recovery experience.
