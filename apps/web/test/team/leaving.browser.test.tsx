import { createClientWith } from "@snowblocks/api-client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { expect, it } from "vitest";
import { page } from "vitest/browser";
import { render } from "vitest-browser-react";

import { TeamSettings } from "@/features/team/team-settings";
import type { Member, TeamProps } from "@/features/team/types";
import "@/styles/globals.css";

type Counts = Record<string, number>;
const member = (name: string, role: Member["role"], more: Partial<Member> = {}): Member => ({
  ...{ account_id: `${name}-account`, membership_id: `${name}-member` },
  ...{ username: name.toLowerCase(), name, email: `${name}@example.com`, photo: null, role },
  ...{ current: false, assignable_roles: ["editor", "viewer"], password_reset: null },
  ...more,
});

/** The team of an Admin, and an instance that hands over 500 at once. */
async function open({
  has = {},
  left = {},
}: {
  /** What Bea has, who is a member. */
  has?: Counts;
  /** What Cam has, who left. */
  left?: Counts;
} = {}) {
  let team = [
    member("Ada", "admin", { current: true, assignable_roles: [] }),
    member("Bea", "editor"),
    member("Dev", "editor"),
    member("Eva", "viewer"),
  ];
  const all: Record<string, Counts> = { "Bea-account": has, "Cam-account": left };
  const total = (counts: Counts = {}) => Object.values(counts).reduce((a, b) => a + b, 0);
  const asked: [string, Record<string, unknown>][] = [];
  /** What the instance says to the next one of these, instead of doing it. */
  const next: Record<string, (Response | "lost" | "late")[]> = {};
  let go = () => {};
  const client = createClientWith("https://north.example.test", async (request) => {
    const path = new URL(request.url).pathname.replace(/^.*\/workspaces\/north\//, "");
    const body = (await request.json()) as Record<string, string>;
    const { workspace: _, ...says } = body;
    if (!["members", "invitations", "records/left"].includes(path)) asked.push([path, says]);
    const instead = next[path]?.shift();
    if (instead instanceof Response) return instead;
    if (instead === "late") await new Promise<void>((resolve) => (go = resolve));
    const answer = () => {
      switch (path) {
        case "members":
          return Response.json(team);
        case "invitations":
          return Response.json({ invitations: [], count: 0 });
        case "records/assigned":
          return Response.json({ person: null, counts: all[body.member!] ?? {} });
        case "records/left":
          return Response.json(
            Object.entries(all).flatMap(([account_id, counts]) => {
              const name = account_id.replace("-account", "");
              const isHere = team.some((one) => one.account_id === account_id);
              return isHere || !total(counts)
                ? []
                : [{ account_id, name, username: name.toLowerCase(), counts }];
            }),
          );
        case "members/remove":
          team = team.filter((one) => one.membership_id !== body.membership_id);
          return new Response(null, { status: 204 });
        default: {
          const counts = all[body.from!]!;
          const moved: Counts = {};
          for (const kind of Object.keys(counts)) {
            const some = Math.min(counts[kind]!, 500 - total(moved));
            [moved[kind], counts[kind]] = [some, counts[kind]! - some];
          }
          return Response.json({ moved, left: { ...counts }, mark: null });
        }
      }
    };
    const is = answer();
    if (instead === "lost") throw new TypeError("Failed to fetch");
    return is;
  });
  const props = {
    client,
    actor: { instance_id: "one", account_id: "Ada-account" },
    workspace: { workspace_id: "north", membership_id: "Ada-member", name: "North", role: "admin" },
    ...{ signedOut: () => {}, recheck: () => {} },
  } as unknown as TeamProps;
  await page.viewport(900, 800);
  await render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <TeamSettings {...props} />
    </QueryClientProvider>,
  );
  await expect.element(button("Remove Bea")).toBeVisible();
  const of = (path: string) => asked.filter(([is]) => is === path).map(([, says]) => says);
  return { asked, next, of, go: () => go() };
}
const button = (name: string) => page.getByRole("button", { name, exact: true });
const box = page.getByRole("alertdialog");
const says = (text: string | RegExp) => expect.element(page.getByText(text)).toBeVisible();
const refusal = (error: string, status = 409) => Response.json({ error }, { status });

it("ends their access first, and then hands over all that they had", async () => {
  const { asked, of } = await open({ has: { contact: 740, task: 20 } });
  await button("Remove Bea").click();
  await expect.element(box.getByText("Their 760 records and open tasks go to")).toBeVisible();
  const to = box.getByRole("combobox");
  await expect.poll(() => to.element().textContent).toContain("Ada (you)");
  await to.click();
  // A Viewer could do nothing with them.
  const options = page.getByRole("option");
  await expect
    .poll(() => options.elements().map((one) => one.textContent.replace(/\W+$/, "")))
    .toEqual(["Ada (you", "Dev"]);
  await options.nth(1).click();
  await box.getByRole("button", { name: "Remove" }).click();
  await says("Bea no longer has access to North. Dev has their records now.");
  await expect.element(box).not.toBeInTheDocument();
  expect(asked.map(([path]) => path)).toEqual([
    "records/assigned",
    "members/remove",
    "records/hand-over",
    "records/hand-over",
  ]);
  expect(of("members/remove")).toEqual([
    { membership_id: "Bea-member", records_to: "Dev-account" },
  ]);
  const [first, second] = of("records/hand-over");
  expect(first).toMatchObject({ from: "Bea-account", to: "Dev-account" });
  expect(first!.operation_id).not.toBe(second!.operation_id);
  await expect.element(page.getByRole("list", { name: "Left" })).not.toBeInTheDocument();
});

it("asks nothing where there is nothing to hand on, and never takes a failure for that", async () => {
  const { next, of } = await open();
  next["records/assigned"] = [refusal("unavailable", 503)];
  await button("Remove Bea").click();
  await expect
    .element(box.getByText("Could not count their records and open tasks."))
    .toBeVisible();
  const remove = box.getByRole("button", { name: "Remove" });
  await expect.element(remove).toHaveAttribute("aria-disabled", "true");
  await box.getByRole("button", { name: "Retry" }).click();
  await expect.element(remove).not.toHaveAttribute("aria-disabled", "true");
  expect(box.getByRole("combobox").query()).toBeNull();
  await remove.click();
  await says("Bea no longer has access to North.");
  expect(of("members/remove")).toEqual([{ membership_id: "Bea-member" }]);
  expect(of("records/hand-over")).toEqual([]);
});

it("goes on after the connection broke off in the middle", async () => {
  const { next, of } = await open({ has: { contact: 1200 } });
  await button("Remove Bea").click();
  await expect.element(box.getByRole("combobox")).toBeVisible();
  next["records/hand-over"] = ["lost"];
  await box.getByRole("button", { name: "Remove" }).click();
  await expect
    .element(box.getByRole("alert"))
    .toHaveTextContent("700 records are left. The connection broke off. Go on once it is back.");
  await box.getByRole("button", { name: "Go on" }).click();
  await says("Bea no longer has access to North. You have their records now.");
  const [lost, again, last] = of("records/hand-over").map((one) => one.operation_id);
  expect(again).toBe(lost);
  expect(last).not.toBe(again);
});

it("finds out that the last part went over although nobody heard of it", async () => {
  const { next, of } = await open({ has: { contact: 300 } });
  await button("Remove Bea").click();
  await expect.element(box.getByRole("combobox")).toBeVisible();
  next["records/hand-over"] = ["lost"];
  // Nobody can be asked how much is left either.
  next["records/assigned"] = [refusal("unavailable", 503)];
  await box.getByRole("button", { name: "Remove" }).click();
  await expect.element(box.getByText("Could not count what is left.")).toBeVisible();
  await box.getByRole("button", { name: "Retry" }).click();
  await expect.element(box.getByText("Nothing is left. All of it went over.")).toBeVisible();
  await box.getByRole("button", { name: "Done" }).click();
  await says("Bea no longer has access to North. You have their records now.");
  expect(of("records/hand-over")).toHaveLength(1);
});

it("stops with its window, and whoever comes later hands over the rest", async () => {
  const { next, of, go } = await open({ has: { contact: 1200 } });
  await button("Remove Bea").click();
  await expect.element(box.getByRole("combobox")).toBeVisible();
  next["records/hand-over"] = ["late"];
  await box.getByRole("button", { name: "Remove" }).click();
  await expect.element(box.getByText("0 of 1,200 went to Ada")).toBeVisible();
  await box.getByRole("button", { name: "Close" }).click();
  await expect.element(box).not.toBeInTheDocument();
  go();
  await says("700 records are still theirs");
  expect(of("records/hand-over")).toHaveLength(1);
  await button("Hand over what Bea left").click();
  await expect.element(box.getByText("Their 700 records go to")).toBeVisible();
  await box.getByRole("button", { name: "Hand over" }).click();
  await says("You have the records of Bea now.");
  await expect.element(page.getByRole("list", { name: "Left" })).not.toBeInTheDocument();
  // Nobody is removed twice.
  expect(of("members/remove")).toHaveLength(1);
});

it("lets somebody choose another one when the first can no longer take them", async () => {
  const { next, of } = await open({ has: { task: 1 } });
  next["members/remove"] = [refusal("recipient_unavailable")];
  await button("Remove Bea").click();
  await expect.element(box.getByText("Their 1 open task goes to")).toBeVisible();
  await box.getByRole("button", { name: "Remove" }).click();
  await expect.element(box.getByText(/Choose somebody else\.$/)).toBeVisible();
  await box.getByRole("button", { name: "Remove" }).click();
  await says("Bea no longer has access to North. You have their records now.");
  expect(of("members/remove")).toHaveLength(2);
});

it("leaves what somebody has who joined again", async () => {
  const { next } = await open({ left: { deal: 3 } });
  next["records/hand-over"] = [refusal("access_changed")];
  await button("Hand over what Cam left").click();
  await expect.element(box.getByRole("combobox")).toBeVisible();
  await box.getByRole("button", { name: "Hand over" }).click();
  await expect
    .element(box.getByText(/They are a member again, so this stays with them\.$/))
    .toBeVisible();
  expect(box.getByRole("button", { name: /Hand over|Go on/ }).query()).toBeNull();
  await box.getByRole("button", { name: "Close" }).click();
  await expect.element(box).not.toBeInTheDocument();
});
