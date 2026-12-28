import type { components } from "@snowblocks/api-client";
import type { ComponentProps } from "react";

import { Keys } from "@/components/keys";

type Role = components["schemas"]["Role"];

export function HelpPage({ shortcuts, role }: { shortcuts: boolean; role: Role }) {
  return (
    <article className="page-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-2xl px-5 py-6 sm:px-8 sm:py-(--space-10)">
        {shortcuts ? <Shortcuts /> : <GettingAround role={role} />}
      </div>
    </article>
  );
}

/** Enough to start. The documentation explains the rest. */
function GettingAround({ role }: { role: Role }) {
  const adds = role === "owner" || role === "admin";
  return (
    <div className="flex max-w-prose flex-col gap-(--space-4) text-base leading-relaxed text-pretty">
      <p>
        Blocks are the apps you already use, like a mailbox or wiki. They sit on the left, or in the
        menu on a phone. Pick one to see its page here, and Open takes you to the app in your
        browser.
      </p>
      <p>
        Drag blocks to arrange them, or drop one on another to make a folder. Right-click a block
        you never use to remove it from your rail. Nobody else sees any of this.{" "}
        {adds
          ? "The plus button below the blocks adds one for everyone, or just for you."
          : "The plus button below the blocks adds one just for you."}
      </p>
      <p>
        Search finds blocks, pages, settings, and other workspaces, and leads on to your contacts
        when nothing else matches. Home shows what you opened last. Each workspace is one business
        or team with its people and blocks. You can be in several, and switch or log out from your
        account menu at the bottom left, or in the phone menu.
      </p>
    </div>
  );
}

const groups: {
  title: string;
  note?: string;
  rows: [string, ComponentProps<typeof Keys>][];
}[] = [
  {
    title: "Anywhere",
    rows: [
      ["Search", { keys: ["mod", "K"] }],
      ["Settings", { keys: ["mod", ","] }],
      ["Home", { keys: ["G", "H"], between: "then" }],
      ["Back", { keys: ["mod", "["] }],
      ["Forward", { keys: ["mod", "]"] }],
      ["Close a window", { keys: ["Esc"] }],
    ],
  },
  {
    title: "In the CRM",
    rows: [
      ["Take back your last change", { keys: ["mod", "Z"] }],
      ["Next in the list, on a page", { keys: ["J"] }],
      ["Previous in the list, on a page", { keys: ["K"] }],
    ],
  },
  {
    title: "In a table of the CRM",
    note: "In a cell you can change, a letter starts typing. Shortcuts with one letter work on the name, and while no cell is selected.",
    rows: [
      ["New contact or company", { keys: ["N"] }],
      ["Filter", { keys: ["/"] }],
      ["Search the table", { keys: ["mod", "F"] }],
      ["Change the cell", { keys: ["↵"] }],
      ["Open the page", { keys: ["mod", "↵"] }],
      ["Select the row", { keys: ["X"] }],
      ["Select all rows", { keys: ["mod", "A"] }],
      ["More for the row", { keys: ["Shift", "F10"] }],
      ["First row", { keys: ["mod", "↑"] }],
      ["Last row", { keys: ["mod", "↓"] }],
      ["Leave the cell", { keys: ["Esc"] }],
    ],
  },
  {
    title: "On a tab",
    rows: [
      ["Go to the tab beside it", { keys: ["←", "→"], between: "or" }],
      ["Close it", { keys: ["Delete"] }],
    ],
  },
  {
    title: "On a block or folder in the rail",
    rows: [["Move it, and more", { keys: ["Shift", "F10"] }]],
  },
  {
    title: "On the edge of a page list",
    rows: [["Make the list wider or narrower", { keys: ["←", "→"], between: "or" }]],
  },
];
function Shortcuts() {
  return (
    <div className="flex flex-col gap-(--space-7)">
      {groups.map(({ title, note, rows }) => (
        <section key={title} aria-label={title} className="flex flex-col gap-1">
          <h2 className="font-semibold">{title}</h2>
          {note && <p className="max-w-prose text-pretty text-text-2">{note}</p>}
          <dl className="divide-y divide-hair">
            {rows.map(([label, keys]) => (
              <div key={label} className="flex min-h-(--line-h) items-center justify-between gap-4">
                <dt className="text-text-2">{label}</dt>
                <dd>
                  <Keys {...keys} />
                </dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
    </div>
  );
}
