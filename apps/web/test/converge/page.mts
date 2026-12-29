export type Look = {
  ended: boolean;
  /** Its name in the switcher. A phone has that only on Home. */
  workspace: string | undefined;
  rail: { id: string; name: string; inside?: string[]; count?: number }[];
  blocks: Record<string, { name: string; host: string; personal: boolean }>;
  tabs: string[];
  page: { name: string; destination: string } | undefined;
};
/** What a page shows. Runs there. */
export function look(): Look {
  const nameOf = (at: Element, end: RegExp) => at.getAttribute("aria-label")!.replace(end, "");
  const rail: Look["rail"] = [];
  const blocks: Look["blocks"] = {};
  for (const tile of Array.from(document.querySelectorAll<HTMLElement>("nav [data-drag]"))) {
    // A phone has another rail behind its drawer.
    if (!tile.checkVisibility()) continue;
    const id = tile.dataset["drag"]!;
    const expanded = tile.getAttribute("aria-expanded");
    if (expanded !== null) {
      const label = tile.getAttribute("aria-label")!;
      rail.push(
        expanded === "true"
          ? { id, name: nameOf(tile, /, close folder$/), inside: [] }
          : {
              id,
              name: nameOf(tile, /, folder of .*$/),
              count: Number(/(\d+) blocks?$/.exec(label)![1]),
            },
      );
      continue;
    }
    const label = /^(.*), opens (.*) outside Snowblocks(, personal)?$/;
    const [, name, host, personal] = label.exec(tile.getAttribute("aria-label")!)!;
    blocks[id] = { name: name!, host: host!, personal: !!personal };
    const folder = tile.closest<HTMLElement>("[data-folder]")?.dataset["folder"];
    const tray = folder && rail.find((one) => one.id === folder);
    if (tray) tray.inside!.push(id);
    else rail.push({ id, name: name! });
  }
  const address = document.querySelector("#sheet p.font-mono");
  const switcher = Array.from(document.querySelectorAll('[aria-label$=", Switch workspace"]')).find(
    (one) => one.checkVisibility(),
  );
  return {
    workspace: switcher && nameOf(switcher, /, Switch workspace$/),
    ended: /Your access to this workspace ended/.test(document.body.textContent ?? ""),
    ...{ rail, blocks },
    // A record has tabs of its own, without a title.
    tabs: Array.from(document.querySelectorAll('[role="tab"][title]'), (tab) =>
      tab.getAttribute("title")!,
    ),
    page: address
      ? {
          // Beside it stands whether it is personal.
          name: address.previousElementSibling!.firstElementChild!.textContent!,
          destination: address.textContent!,
        }
      : undefined,
  };
}

/** Everything a page showed of each block and of the name of the workspace, and whatever it told the person. Runs there. */
export function watch() {
  const shown: Watched["shown"] = {};
  const told: Watched["told"] = {};
  let telling = new Set<string>();
  const note = () => {
    const at = Date.now();
    const now = new Set<string>();
    const see = (id: string, name: string) => {
      const all = (shown[id] ??= []);
      if (all.at(-1)?.name !== name) all.push({ name, at });
    };
    const switcher = document.querySelector('[aria-label$=", Switch workspace"]');
    const open = switcher?.getAttribute("aria-label")!.replace(/, Switch workspace$/, "");
    // Not that of the other workspace.
    if (open?.startsWith("Run ")) see("workspace", open);
    for (const tile of Array.from(document.querySelectorAll<HTMLElement>("nav [data-drag]"))) {
      const [, name] = /^(.*), opens /.exec(tile.getAttribute("aria-label") ?? "") ?? [];
      if (name) see(tile.dataset["drag"]!, name);
    }
    for (const cell of Array.from(document.querySelectorAll('[id^="cell-"]'))) {
      const [, id, column] = /^cell-(.*)-(name|main_email)$/.exec(cell.id) ?? [];
      if (!id) continue;
      const input = cell.querySelector("input");
      const text = input?.value ?? cell.querySelector(".truncate")?.textContent ?? "";
      if (!input) see(column === "name" ? id : `${id} email`, text);
      if (cell.querySelector('[title="Not saved"]')) now.add(text);
    }
    // A phone has lines, and a name is changed on the page of its contact.
    for (const line of Array.from(document.querySelectorAll('#sheet [id^="line-"]')))
      see(line.id.slice(5), line.querySelector(".truncate")?.textContent ?? "");
    const title = document.querySelector("h2:has([aria-label='Change name'], input)");
    if (title?.querySelector('[title="Not saved"]'))
      now.add(
        title.querySelector("input")?.value ?? title.querySelector("button + span")!.textContent,
      );
    for (const notice of Array.from(document.querySelectorAll("[data-notices] section")))
      now.add(notice.getAttribute("aria-label")!.replace("Changes to ", ""));
    const form = document.querySelector('[role="dialog"] form');
    if (form?.querySelector('[role="alert"]'))
      now.add(form.querySelector<HTMLInputElement>("input")?.value ?? "");
    // One that has just gone was still there until now.
    for (const what of [...telling, ...now]) told[what] = at;
    telling = now;
  };
  // Before the browser paints, so no frame is missed.
  new MutationObserver(note).observe(document, {
    ...{ subtree: true, childList: true, attributes: true, characterData: true },
  });
  Object.assign(globalThis, { watched: () => (note(), { shown, told }) });
}
export type Watched = {
  /** By block or `WORKSPACE`, in the order they appeared, with when. */
  shown: Record<string, { name: string; at: number }[]>;
  /** What it told the person about, and when that was last on screen. */
  told: Record<string, number>;
};

/**
 * Settle what the page asks the person about, as someone would who wants their changes
 * saved and accepts what is refused. Runs in the page. Returns what is still open.
 */
export function tidy() {
  const press = (at: Element, ...names: string[]) => {
    const all = Array.from(at.querySelectorAll("button"));
    const button = names.flatMap((n) => all.filter((b) => b.textContent.trim() === n))[0];
    if (button && !button.disabled && button.getAttribute("aria-disabled") !== "true")
      button.click();
  };
  const asking = document.querySelector('[role="alertdialog"]');
  if (asking) {
    press(
      asking,
      "Try changes again",
      "Try again",
      "Remove anyway",
      "Share anyway",
      "Cancel",
      "Close",
    );
    return "a question";
  }
  const form = document.querySelector('[role="dialog"] form');
  if (form) {
    press(form, "Try again", "Close", "Cancel");
    return "a form";
  }
  const notices = Array.from(document.querySelectorAll("[data-notices] section"));
  for (const notice of notices) press(notice, "Try again", "Discard", "Dismiss");
  if (notices.length) return notices.map((n) => n.textContent).join(" / ");
  if (document.querySelector("[data-notices] p, [data-progress]")) return "something unsaved";
  return "";
}

/**
 * The same for the contacts, where a question is about a cell. Afterwards no cell is selected, and
 * no contact is open over the table.
 */
export function tidyContacts() {
  const press = (button: HTMLButtonElement | null | undefined) => button?.click();
  const named = (box: Element, ...names: string[]) =>
    Array.from(box.querySelectorAll("button")).find((b) => names.includes(b.textContent.trim()));
  const answerIn = (box: Element) => named(box, "Use saved", "Discard", "Try again");
  const sheet = document.querySelector<HTMLElement>("#sheet")!;
  // A phone has the page of one.
  const isPage = sheet.querySelector('header [aria-label="Back"]');
  const open = isPage ? sheet : document.querySelector("[data-peek]");
  if (open) {
    const answer = answerIn(open);
    if (answer) {
      press(answer);
      return "a question about a contact";
    }
    if (open.querySelector('[title="Saving…"]')) return "something unsaved";
    press(
      open.querySelector<HTMLButtonElement>('header [aria-label="Back"], [aria-label="Close"]'),
    );
    return "a contact";
  }
  const grid = sheet.querySelector<HTMLElement>('[role="grid"]');
  // A phone has lines, and questions are at the contact.
  if (!grid && !sheet.querySelector('[id^="line-"]')) return "no table";
  const asked = document.querySelector('section[aria-label="Not saved"]');
  if (asked) {
    press((grid && answerIn(grid)) ?? answerIn(asked) ?? asked.querySelector("button"));
    return asked.textContent;
  }
  if (sheet.querySelector('[title="Saving…"]')) return "something unsaved";
  // Whoever changed something keeps their rows until they ask for the order of now.
  const update = named(document.body, "Update rows");
  if (update) {
    press(update);
    return "an order of before";
  }
  if (!grid?.querySelector('[aria-selected="true"]')) return "";
  grid.focus();
  grid.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  return "a cell";
}
