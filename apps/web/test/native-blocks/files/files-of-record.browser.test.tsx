import limit from "@catalog/file-limit.json";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { page, userEvent } from "vitest/browser";
import { render } from "vitest-browser-react";

import { guardDrops } from "@/lib/drops";
import { kinds, partsOfRecord } from "@/features/shell/joined";
import { createRecords } from "@/sync/records/records";
import type { Added, Adding, Named, RecordData, Requests, Undone } from "@/sync/records/types";
import type { Transfers } from "@/sync/transfers/types";
import "@/styles/globals.css";
import { InCrm, type Opened } from "../crm/in-crm";

const uuid = (at: number) => `00000000-0000-4000-8000-00000000000${String(at)}`;
const company = { kind: "company", id: uuid(9), version: 1, name: "Berg Interiors" };
const other = { ...company, id: uuid(8), name: "Lake Works" };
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
  move?: Requests["move"];
};
/** The tab with the files of a company, on a server that has these. */
async function open({ canEdit = true, files = [], transfers, add, move }: Given = {}) {
  let all = files;
  let on: RecordData[] = [company, other];
  let revision = 5;
  const now = () => ({ revision, mark: `mark ${String(revision)}` });
  /** What to take back, by the mark of its change. */
  const undos = new Map<string, () => void>();
  /** Put some of them in the trash, or bring them back. */
  const moves = (ids: string[], isTrash: boolean) => {
    const trashed_at = isTrash ? new Date().toISOString() : null;
    const moved = (one: RecordData) => (ids.includes(one.id) ? { ...one, trashed_at } : one);
    [all, on] = [all.map(moved), on.map(moved)];
    revision++;
  };
  const nothing = () => Promise.resolve(undefined);
  const added: Adding[] = [];
  const records = createRecords(
    kinds,
    {
      ...{ ids: nothing, hits: nothing, board: nothing, column: nothing, similar: nothing },
      ...{ change: nothing, option: nothing, field: nothing, put: nothing, save: nothing },
      ...{
        keepRun: nothing,
        large: nothing,
        job: nothing,
        stopJob: nothing,
        trashedFields: nothing,
        countedFields: nothing,
        mentions: nothing,
        stays: nothing,
        subjects: nothing,
        erase: nothing,
      },
      ...{ history: nothing, run: nothing, fields: () => Promise.resolve([]) },
      list({ kind }) {
        const those = [...all, ...on].filter((one) => one.kind === kind && !one.trashed_at);
        const list = { records: those, count: those.length, next: null, depends_on: [kind] };
        return Promise.resolve({ ...now(), linked: [], people: [], ...list });
      },
      read: (ids) =>
        Promise.resolve({
          ...{ ...now(), linked: [], people: [] },
          records: [...all, ...on].filter(({ id }) => ids.includes(id)),
        }),
      move(operation, records, to) {
        if (move) return move(operation, records, to);
        const ids = records.map(({ id }) => id);
        moves(ids, to === "trash");
        undos.set(now().mark, () => moves(ids, to !== "trash"));
        return Promise.resolve({ ...now(), taken: [] });
      },
      undo(undo, change) {
        undos.get(change)!();
        const count = { changes: 1, records: 1, left: 0, stayed: [], stayed_count: 0 };
        const said = { ...count, options: [], linked: [], people: [] };
        return Promise.resolve({ undo, ...said, ...now() } as unknown as Undone);
      },
      add(operation, records) {
        added.push(...records);
        if (add) return add(operation, records);
        const [{ id, add: says }] = records as [Adding];
        all = [{ ...file(1, String(says.name), "text/plain"), id }, ...all];
        revision++;
        return Promise.resolve({ ...now(), also: [] } as Added);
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
  records.show([company.id, other.id]);
  await expect.poll(() => records.get(company.id)).toBeDefined();
  await page.viewport(1000, 700);
  const { Shows, Everywhere } = partsOfRecord.find(({ name }) => name === "Files")!;
  const opened: Opened[] = [];
  const here = (...ids: string[]) => (
    <InCrm
      {...{ records, canEdit, opened }}
      members={[{ name: "Nora Berg", username: "nora", account_id: "nora", role: "admin" }]}
      more={[{ name: "Files", Count: () => null, Shows, ...(Everywhere && { Everywhere }) }]}
    >
      {ids.map((id, place) => (
        <div key={place} className="page-scroll h-150 w-100 overflow-y-auto">
          <Shows id={id} />
        </div>
      ))}
    </InCrm>
  );
  const { rerender } = await render(here(company.id));
  /** Somebody else did something, and this page hears of it. */
  const elsewhere = async (does: () => void) => {
    does();
    revision++;
    const changed = [...all, company].map(({ kind, id }) => ({ kind, id }));
    records.hear(records.point(), { ...now(), known: true, changed, many: [] });
    await Promise.resolve();
  };
  const colleague = {
    trashes: (id: string) => elsewhere(() => moves([id], true)),
    restores: (id: string) => elsewhere(() => moves([id], false)),
    erases: () => elsewhere(() => (on = [other])),
    adds: (one: RecordData) => elsewhere(() => (all = [one, ...all])),
  };
  return {
    records,
    added,
    opened,
    colleague,
    leave: () => rerender(here()),
    back: () => rerender(here(company.id)),
    /** The pages of these are open, such as one and another beside it. */
    shows: (...ids: string[]) => rerender(here(...ids)),
  };
}
/** The page has it from its start. */
let unguard = () => {};
beforeEach(() => void (unguard = guardDrops()));
afterEach(() => {
  unguard();
  vi.restoreAllMocks();
});
const tab = () => document.querySelector(".page-scroll")!;
/** What a browser does while somebody drags that over something and lets go of it there. */
function drag(target: Element, what: { files?: File[]; text?: string; folder?: string }) {
  const dataTransfer = new DataTransfer();
  for (const file of what.files ?? []) dataTransfer.items.add(file);
  if (what.folder) {
    dataTransfer.items.add(new File([], what.folder));
    vi.spyOn(DataTransferItem.prototype, "webkitGetAsEntry").mockImplementation(function (
      this: DataTransferItem,
    ) {
      const { name } = this.getAsFile()!;
      return { name, isDirectory: name === what.folder } as FileSystemEntry;
    });
  }
  if (what.text) dataTransfer.setData("text/uri-list", what.text);
  const fire = (name: string) => {
    const event = new DragEvent(name, { bubbles: true, cancelable: true, dataTransfer });
    target.dispatchEvent(event);
    // Otherwise the browser does with it what it wants, such as opening it in place of the page.
    return event.defaultPrevented;
  };
  return { over: () => [fire("dragenter"), fire("dragover")], drop: () => fire("drop") };
}
const names = (added: Adding[]) => added.map(({ add }) => add.name);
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
  await button(/^page\.png Nora Berg, today/).click();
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
  await expect
    .element(page.getByRole("progressbar", { name: "Uploading offer.pdf" }))
    .toBeVisible();
  await p.leave();
  fail();
  await expect.element(page.getByText(/^offer.pdf was not added to Berg Interiors/)).toBeVisible();
  await p.back();
  await expect.element(page.getByRole("alert")).toHaveTextContent("The connection was lost.");
  await expect.poll(() => page.getByText(/was not added to/).elements().length).toBe(0);
  await button("Try again").click();
  await expect
    .element(page.getByRole("progressbar", { name: "Uploading offer.pdf" }))
    .toBeVisible();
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
  await expect.element(page.getByText("It has 25.1 MB, and 25 MB is the most.")).toBeVisible();
  await expect.poll(() => p.records.uploads.unsaved()).toBe(1);
  expect(p.added).toMatchObject([
    { kind: "file", upload: "up", add: { name: "offer.txt", about: [{ id: company.id }] } },
  ]);
});

it("takes files anywhere on the tab, and only files", async () => {
  const p = await open({ files: [file(1, "offer.zip", "application/zip")] });
  await expect.element(page.getByText("1 file")).toBeVisible();
  // The empty room below the list.
  const dragged = drag(tab(), { files: [new File(["a"], "a.txt"), new File(["b"], "b.txt")] });
  expect(dragged.over()).toEqual([true, true]);
  expect(tab()).toHaveAttribute("data-dropping");
  expect(dragged.drop()).toBe(true);
  expect(tab()).not.toHaveAttribute("data-dropping");
  await expect.poll(() => names(p.added)).toEqual(["a.txt", "b.txt"]);
  expect(p.added.map(({ add }) => add.about)).toEqual(
    Array(2).fill([{ kind: "company", id: company.id }]),
  );
  const link = drag(button(/^offer/).element(), { text: "https://example.com/" });
  expect([...link.over(), link.drop()]).toEqual([true, true, true]);
  expect(tab()).not.toHaveAttribute("data-dropping");
  // A picture that is dragged from the page itself comes as a file too.
  tab().dispatchEvent(new DragEvent("dragstart", { bubbles: true }));
  const own = drag(tab(), { files: [new File(["c"], "c.png")] });
  expect([...own.over(), own.drop()]).toEqual([true, true, true]);
  tab().dispatchEvent(new DragEvent("dragend", { bubbles: true }));
  expect(p.added).toHaveLength(2);
});

it("puts files on the record that they were dropped on, whatever comes after it", async () => {
  const p = await open();
  await p.shows(company.id, other.id);
  await expect.poll(() => page.getByText("No files yet").elements()).toHaveLength(2);
  const [left, right] = document.querySelectorAll(".page-scroll");
  const one = drag(right!, { files: [new File(["a"], "a.txt")] });
  one.over();
  expect(left).not.toHaveAttribute("data-dropping");
  one.drop();
  // The same place shows another record in the same moment.
  drag(left!, { files: [new File(["b"], "b.txt")] }).drop();
  await p.shows(other.id);
  drag(left!, { files: [new File(["c"], "c.txt")] }).drop();
  await expect.poll(() => p.added).toHaveLength(3);
  expect(p.added.map(({ add }) => [add.name, (add.about as Named[])[0]!.id])).toEqual([
    ["a.txt", other.id],
    ["b.txt", company.id],
    ["c.txt", other.id],
  ]);
});

it("opens no file that is dropped beside the tab or by a Viewer", async () => {
  const p = await open({ canEdit: false });
  await expect.element(page.getByText("No files yet")).toBeVisible();
  for (const place of [tab(), document.body]) {
    const dragged = drag(place, { files: [new File(["a"], "a.html")] });
    expect([...dragged.over(), dragged.drop()]).toEqual([true, true, true]);
  }
  expect(tab()).not.toHaveAttribute("data-dropping");
  expect([p.added, p.records.uploads.unsaved()]).toEqual([[], 0]);
  expect(button("Drop a file here, or choose one").elements()).toHaveLength(0);
});

it("says of a folder that it is one, and takes the files beside it", async () => {
  const p = await open();
  await expect.element(button("Drop a file here, or choose one")).toBeVisible();
  drag(tab(), { files: [new File(["a"], "a.txt")], folder: "Plans" }).drop();
  await expect
    .element(page.getByRole("alert"))
    .toHaveTextContent("This is a folder. Add the files in it instead.");
  await expect.poll(() => names(p.added)).toEqual(["a.txt"]);
  expect(button("Try again").elements()).toHaveLength(0);
});

it("stops one that goes up, and nothing of it is left", async () => {
  let signal: AbortSignal | undefined;
  const p = await open({
    transfers: {
      send: (_, how) => {
        signal = how.signal;
        how.sent(2);
        return new Promise((done) =>
          how.signal.addEventListener("abort", () => done({ problem: "stopped" })),
        );
      },
    },
  });
  await choose(new File(["hello"], "offer.pdf"));
  const bar = page.getByRole("progressbar", { name: "Uploading offer.pdf" });
  await expect.element(bar).toHaveAttribute("aria-valuenow", "40");
  await button("Stop offer.pdf").click();
  expect(signal?.aborted).toBe(true);
  expect([p.added, p.records.uploads.unsaved()]).toEqual([[], 0]);
  await expect.element(button("Drop a file here, or choose one")).toBeVisible();
});

it("removes a file at once, goes on to the next one, and brings it back", async () => {
  const all = ["a.txt", "b.txt", "c.txt"].map((name, at) => file(at + 1, name, "text/plain"));
  const p = await open({ files: all });
  await expect.element(page.getByText("3 files")).toBeVisible();
  await button("Remove b.txt").click();
  await expect.element(page.getByText("b.txt is removed")).toBeVisible();
  await expect.element(page.getByText("2 files")).toBeVisible();
  expect(button(/^b\.txt/).elements()).toHaveLength(0);
  await expect.element(button(/^c\.txt/)).toHaveFocus();
  await button("Undo").click();
  await expect.element(page.getByText("Undone: removed a file")).toBeVisible();
  await expect.element(button(/^b\.txt/)).toBeVisible();
  // Somebody else can bring it back too, and then it is there again for whoever removed it.
  await button("Remove b.txt").click();
  await expect.element(page.getByText("2 files")).toBeVisible();
  await expect.poll(() => p.records.get(uuid(2))?.trashed_at).toBeTruthy();
  await p.colleague.restores(uuid(2));
  await expect.element(page.getByText("3 files")).toBeVisible();
});

it("says that a file is gone to whoever looks at it, and shows it again", async () => {
  const p = await open({
    files: [file(1, "a.txt", "text/plain")],
    transfers: { fetch: answers("Dear Nora") },
  });
  await button(/^a\.txt/).click();
  await expect.element(page.getByText("Dear Nora")).toBeVisible();
  await p.colleague.trashes(uuid(1));
  await expect.element(page.getByText("This file is not there any more.")).toBeVisible();
  await p.colleague.restores(uuid(1));
  await expect.element(page.getByText("Dear Nora")).toBeVisible();
});

it("shows a text as letters, and says where the rest is", async () => {
  const saved: unknown[] = [];
  await open({
    files: [file(1, "a.csv", "text/plain"), file(2, "b.txt", "text/plain")],
    transfers: {
      fetch: (id) =>
        answers(
          id === uuid(1)
            ? `=cmd|' /C calc'!A0;<img onerror=parent.ran=1>${runs}`
            : "a".repeat(20_001),
        )(),
      save: (one) => (saved.push(one), Promise.resolve({})),
    },
  });
  await button(/^a\.csv/).click();
  await expect
    .element(page.getByText(/^=cmd\|' \/C calc'!A0;<img onerror=parent\.ran=1><script>/))
    .toBeVisible();
  expect(page.getByText("The rest is in the file").elements()).toHaveLength(0);
  expect(window).not.toHaveProperty("ran");
  await userEvent.keyboard("{Escape}");
  await button(/^b\.txt/).click();
  const sheet = page.getByRole("region", { name: "b.txt" });
  await expect.element(sheet.getByText("The rest is in the file")).toBeVisible();
  await sheet.getByRole("button", { name: "Download" }).click();
  expect(saved).toEqual([{ id: uuid(2), name: "b.txt" }]);
});

it("shows what a file is also where its name is cut, and turns no letters around", async () => {
  const long = `offer ${"for the new office ".repeat(8)}.pdf.exe`;
  await open({
    files: [file(1, long, "text/plain"), file(2, "offer\u202efdp.exe", "text/plain")],
  });
  const ending = page.getByText(".exe", { exact: true });
  await expect.element(ending.first()).toBeVisible();
  const { right } = ending.first().element().getBoundingClientRect();
  expect(right).toBeLessThan(button(`Remove ${long}`).element().getBoundingClientRect().left + 1);
  await expect.element(button(/^offerfdp\.exe/)).toBeVisible();
});

it("says that a record is in the trash, and offers the way back", async () => {
  let refuse = () => {};
  const p = await open({
    add: () =>
      new Promise((done) => {
        const problems = [{ reason: "missing", field: "about" }];
        refuse = () => done({ problem: "invalid", problems } as unknown as Added);
      }),
  });
  await choose(new File(["hello"], "offer.pdf"));
  await expect.poll(() => p.records.uploads.of(company.id)[0]?.state).toBe("saving");
  await p.leave();
  await p.colleague.trashes(company.id);
  refuse();
  await expect.element(page.getByText("This company is in the trash.")).toBeVisible();
  expect(button("Show").elements()).toHaveLength(0);
  await button("Restore").click();
  await expect.poll(() => p.records.get(company.id)?.trashed_at).toBeFalsy();
  await expect.poll(() => page.getByText(/was not added to/).elements()).toHaveLength(0);
  expect(p.opened).toHaveLength(1);
  await p.back();
  await expect.element(page.getByText("This company was in the trash.")).toBeVisible();
  await button("Try again").click();
  await expect.poll(() => p.records.uploads.of(company.id)[0]?.state).toBe("saving");
  await p.leave();
  await p.colleague.erases();
  refuse();
  await expect.element(page.getByText("This company is not there any more.")).toBeVisible();
  expect(button("Show").elements()).toHaveLength(0);
  await page.getByLabelText("Dismiss").click();
  // Nothing of it can ever be added, and nobody could find it to say so.
  await expect.poll(() => p.records.uploads.unsaved()).toBe(0);
});
