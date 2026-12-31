import limit from "@catalog/file-limit.json";
import { expect, it } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { kinds, partsOfRecord } from "@/features/shell/joined";
import { createRecords } from "@/sync/records/records";
import type { Added, Adding, RecordData, Requests } from "@/sync/records/types";
import type { Transfers } from "@/sync/transfers/types";
import "@/styles/globals.css";
import { InCrm } from "../crm/in-crm";

const uuid = (at: number) => `00000000-0000-4000-8000-00000000000${String(at)}`;
const company = { kind: "company", id: uuid(9), version: 1, name: "Berg Interiors" };
const file = (at: number, name: string, media_type: string, size = 412_300) => ({
  ...{ kind: "file", id: uuid(at), version: 1, name, media_type, size, added_by: "nora" },
  ...{ about: [{ kind: "company", id: company.id }], created_at: new Date().toISOString() },
});
/** Both would say so if any of it ran. */
const runs = "<script>window.ran=1;parent.ran=1</script>";
const drawing = `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30" onload="parent.ran=1">${runs}<rect width="40" height="30"/></svg>`;

type Given = {
  canEdit?: boolean;
  files?: RecordData[];
  transfers?: Partial<Transfers>;
  add?: Requests["add"];
};
/** The tab with the files of a company, on a server that has these. */
async function open({ canEdit = true, files = [], transfers, add }: Given = {}) {
  let all = files;
  const point = { revision: 5, mark: "five" };
  const nothing = () => Promise.resolve(undefined);
  const added: Adding[] = [];
  const records = createRecords(
    kinds,
    {
      ...{ ids: nothing, hits: nothing, board: nothing, column: nothing, similar: nothing },
      ...{ change: nothing, option: nothing, put: nothing, save: nothing, move: nothing },
      ...{ keepRun: nothing, mentions: nothing, stays: nothing, subjects: nothing, erase: nothing },
      ...{ history: nothing, run: nothing, undo: nothing, fields: () => Promise.resolve([]) },
      list({ kind }) {
        const those = [...all, company].filter((one) => one.kind === kind);
        const list = { records: those, count: those.length, next: null, depends_on: [kind] };
        return Promise.resolve({ ...point, linked: [], people: [], ...list });
      },
      read: (ids) =>
        Promise.resolve({
          ...{ ...point, linked: [], people: [] },
          records: [...all, company].filter(({ id }) => ids.includes(id)),
        }),
      add(operation, records) {
        added.push(...records);
        if (add) return add(operation, records);
        const [{ id, add: says }] = records as [Adding];
        all = [{ ...file(1, String(says.name), "text/plain"), id }, ...all];
        point.revision++;
        return Promise.resolve({ ...point, also: [] } as Added);
      },
    },
    {
      ...{ restored: () => {}, unsaved: () => {} },
      transfers: {
        send: () => Promise.resolve({ upload: "up" }),
        fetch: () => Promise.reject(new Error("Nobody asks for this content")),
        save: () => Promise.resolve({}),
        ...transfers,
      },
    },
  );
  records.show([company.id]);
  await expect.poll(() => records.get(company.id)).toBeDefined();
  await page.viewport(1000, 700);
  const { Shows, Everywhere } = partsOfRecord.find(({ name }) => name === "Files")!;
  const here = (isThere: boolean) => (
    <InCrm
      {...{ records, canEdit }}
      members={[{ name: "Nora Berg", username: "nora", account_id: "nora", role: "admin" }]}
      more={[{ name: "Files", Count: () => null, Shows, ...(Everywhere && { Everywhere }) }]}
    >
      {isThere && (
        <div className="page-scroll h-150 w-150 overflow-y-auto">
          <Shows id={company.id} />
        </div>
      )}
    </InCrm>
  );
  const { rerender } = await render(here(true));
  return { records, added, leave: () => rerender(here(false)), back: () => rerender(here(true)) };
}
const button = (name: string | RegExp) =>
  page.getByRole("button", { name, exact: typeof name === "string" });
const choose = (...files: File[]) => userEvent.upload(page.getByLabelText("Files to add"), files);
const answers = (content: string) => () => Promise.resolve({ content: new Blob([content]) });

it("goes by what the server says a file is, and runs nothing of it", async () => {
  const shows = (type: string, name: string, content: string) =>
    open({ files: [file(1, name, type)], transfers: { fetch: answers(content) } });
  await shows("image/svg+xml", "logo.svg", drawing);
  await button(/^logo\.svg/).click();
  const picture = page.getByRole("img", { name: "logo.svg" });
  await expect.poll(() => (picture.element() as HTMLImageElement).naturalWidth).toBe(40);
  // No address leads to it that a browser would open as a page.
  expect(picture.element().getAttribute("src")).toMatch(/^data:image\/svg\+xml;base64,/);
  expect(document.querySelector("iframe, object, embed")).toBeNull();
  expect(window).not.toHaveProperty("ran");
});

it("asks for no content that it does not draw, whatever the name says", async () => {
  await open({ files: [file(1, "page.png", "text/plain"), file(2, "a.html", "text/plain")] });
  await button(/^page\.png Nora Berg, just now 412 KB/).click();
  await expect.element(page.getByText("There is no preview for this kind of file.")).toBeVisible();
  await expect.element(button("Download")).toHaveFocus();
  await userEvent.keyboard("{Escape}");
  await expect.element(button(/^page\.png/)).toHaveFocus();
});

it("lets a Viewer look and download, and add nothing", async () => {
  const saved: unknown[] = [];
  await open({
    canEdit: false,
    files: [file(1, "offer.zip", "application/octet-stream")],
    transfers: { save: (one) => (saved.push(one), Promise.resolve({})) },
  });
  await button(/^offer\.zip/).click();
  await button("Download").click();
  expect(saved).toEqual([{ id: uuid(1), name: "offer.zip" }]);
  await button("Close").click();
  expect(button("Add a file").elements()).toHaveLength(0);
});

it("says in the desktop app where the file is, and shows it there", async () => {
  const shown: string[] = [];
  await open({
    files: [file(1, "offer.zip", "application/octet-stream")],
    transfers: {
      save: () => Promise.resolve({ savedAs: "offer (1).zip" }),
      show: (name) => Promise.resolve(shown.push(name) < 2),
    },
  });
  await button(/^offer\.zip/).click();
  await button("Download").click();
  await expect.element(page.getByText("offer (1).zip is in Downloads")).toBeVisible();
  await button("Show").click();
  expect(shown).toEqual(["offer (1).zip"]);
  // The window is still there, with what they look at.
  await expect.element(page.getByRole("dialog", { name: "offer.zip" })).toBeVisible();
});

it("keeps a file that did not get there, with the reason, also for whoever left", async () => {
  let fail = () => {};
  const p = await open({
    transfers: {
      send: () => new Promise((done) => (fail = () => done({ problem: "lost" }))),
    },
  });
  await expect.element(page.getByText("No files yet")).toBeVisible();
  await choose(new File(["hello"], "offer.pdf"));
  await expect.element(page.getByText("Uploading…")).toBeVisible();
  await p.leave();
  fail();
  await expect.element(page.getByText(/^offer.pdf was not added to Berg Interiors/)).toBeVisible();
  await p.back();
  await expect.element(page.getByRole("alert")).toHaveTextContent("The connection was lost.");
  await expect.poll(() => page.getByText(/was not added to/).elements().length).toBe(0);
  await button("Try again").click();
  await expect.element(page.getByText("Uploading…")).toBeVisible();
  fail();
  await button("Dismiss offer.pdf").click();
  expect(p.records.uploads.unsaved()).toBe(0);
});

it("names what is too large, and adds the others", async () => {
  const p = await open();
  await expect.element(page.getByText("No files yet")).toBeVisible();
  const large = new File([], "film.mp4");
  Object.defineProperty(large, "size", { value: limit + 1 });
  const input = page.getByLabelText("Files to add").element() as HTMLInputElement;
  Object.defineProperty(input, "files", {
    configurable: true,
    value: [large, new File(["a"], "offer.txt")],
  });
  input.dispatchEvent(new Event("change", { bubbles: true }));
  await expect.element(page.getByText("It has 26 MB, and 25 MB is the most.")).toBeVisible();
  await expect.poll(() => p.records.uploads.unsaved()).toBe(1);
  expect(p.added).toMatchObject([
    { kind: "file", upload: "up", add: { name: "offer.txt", about: [{ id: company.id }] } },
  ]);
});
