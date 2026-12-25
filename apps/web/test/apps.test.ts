import { expect, it } from "vitest";

import { addressFrom, answersTo, appOf, nextName, offered } from "@/features/blocks/apps";

const found = (words: string) =>
  offered.filter((app) => answersTo(app, words)).map(({ name }) => name);
const app = (id: string) => appOf(id)!;

// The same examples as in crates/local/src/catalog.rs, so that the window and the command line
// find the same apps and build the same address.
it("finds an app by another name or its job", () => {
  expect(found("GoHighLevel")).toEqual(["HighLevel"]);
  expect(found("sales nav")).toEqual(["LinkedIn Sales Navigator"]);
  const crms = ["Attio", "HubSpot", "Salesforce", "Pipedrive", "HighLevel", "Twenty"];
  expect(found("CRM")).toEqual(crms);
  expect(found("crm agency")).toEqual(["HighLevel"]);
  expect(found("nothing like it")).toEqual([]);
  expect(found("")).toHaveLength(offered.length);
});

it("makes the whole address from a part, also when all of it is pasted", () => {
  const ask = (id: string) => app(id).ask!;
  for (const typed of [
    ...["acme", " Acme ", "acme.atlassian.net"],
    "https://acme.atlassian.net/wiki/spaces/X",
  ])
    expect(addressFrom(ask("confluence"), typed), typed).toBe("https://acme.atlassian.net/wiki");
  expect(addressFrom(ask("salesforce"), "acme--test")).toBe("https://acme--test.my.salesforce.com");
  for (const typed of ["", " ", "-acme", "a b", "acme.example.com", "a@b", ".atlassian.net"])
    expect(addressFrom(ask("jira"), typed), typed).toBeUndefined();
  // A whole address is one at the vendor, or somewhere else. It is never a part.
  for (const typed of ["http://localhost", "https://n8n/home"])
    expect(addressFrom(ask("n8n"), typed), typed).toBeUndefined();
  const cloud = addressFrom(ask("n8n"), "acme");
  expect(addressFrom(ask("n8n"), "https://acme.app.n8n.cloud/home")).toBe(cloud);
});

it("gives the next one of an app a name that nothing else has", () => {
  expect(nextName(app("notion"), ["Slack"])).toBe("Notion");
  expect(nextName(app("notion"), ["Notion", "Slack"])).toBe("Notion 2");
  expect(nextName(app("notion"), ["notion ", "Notion 2", "Notion 4"])).toBe("Notion 3");
});
