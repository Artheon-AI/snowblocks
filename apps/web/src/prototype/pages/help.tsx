// PROTOTYPE ONLY. Help: a place with a list of its own pages, see shells/rail-list.tsx.
import type { ComponentProps } from "react";

import { useManages, type HelpPage as Page, HELP_PAGES } from "../nav";
import { ShellHeader } from "../shared/content";
import { Keys } from "../ui/kbd";

export default function HelpPage({ page }: { page: Page }) {
  return (
    <>
      <ShellHeader always title={HELP_PAGES.find((entry) => entry.id === page)?.title ?? "Help"} />
      <article className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-2xl px-5 py-6 sm:px-8 sm:py-(--space-10)">
          {page === "shortcuts" ? <Shortcuts /> : page === "new" ? <New /> : <GettingAround />}
        </div>
      </article>
    </>
  );
}

const PROSE = "flex max-w-prose flex-col gap-(--space-4) text-base leading-relaxed text-pretty";

/** Enough to start. The documentation explains the rest. */
function GettingAround() {
  const manages = useManages();
  return (
    <div className={PROSE}>
      <p>
        Blocks are the apps Snowblocks brings itself, like a CRM or a wiki, and the ones you already
        use. They sit on the left, or in the menu on a phone. Pick one to see its pages here. An app
        you already use has one page, and Open takes you to it in its own app or your browser.
      </p>
      <p>
        Drag blocks to arrange them, or drop one on another to make a folder. Right-click a block
        you never use to remove it from your rail. Nobody else sees any of this.
      </p>
      <p>
        {manages
          ? "The plus below the blocks adds one for everyone, or an app just for you. It also brings back what you removed from your rail."
          : "The plus below the blocks adds an app just for you, and brings back what you removed from your rail. The Owner and Admins add blocks for everyone."}
      </p>
      <p>
        Search finds blocks, records, pages, settings, and other workspaces, while Home shows what
        you opened last. Each workspace is one business or team with its people and blocks. You can
        be in several, and switch or log out from your account menu at the bottom left, or in the
        phone menu.
      </p>
    </div>
  );
}

type Row = [label: string, keys: ComponentProps<typeof Keys>];
/** What the live app has, and after it what comes with records and the Inbox. */
const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: "Anywhere",
    rows: [
      ["Search", { keys: ["⌘", "K"] }],
      ["Settings", { keys: ["⌘", ","] }],
      ["Home", { keys: ["G", "H"], between: "then" }],
      ["Inbox", { keys: ["G", "I"], between: "then" }],
      ["Back", { keys: ["⌘", "["] }],
      ["Forward", { keys: ["⌘", "]"] }],
      ["Close a window", { keys: ["Esc"] }],
    ],
  },
  {
    title: "In the search",
    rows: [
      ["Open it in a new tab", { keys: ["⌘", "↵"] }],
      ["See what you can do with it", { keys: ["Tab"] }],
      ["Search everywhere", { keys: ["⌫"] }],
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
    title: "On the edge of a page list or the side view",
    rows: [["Make it wider or narrower", { keys: ["←", "→"], between: "or" }]],
  },
  {
    title: "In a list of records",
    rows: [
      ["Move down and up", { keys: ["J", "K"], between: "or" }],
      ["Open the page of the selected record", { keys: ["↵"] }],
      ["Open or close it beside the list", { keys: ["Space"] }],
      ["Go back to the list", { keys: ["Esc"] }],
    ],
  },
  {
    title: "In the CRM",
    rows: [
      ["Search the page", { keys: ["⌘", "F"] }],
      ["Filter the page", { keys: ["/"] }],
      ["Add a company, contact or deal", { keys: ["N"] }],
      ["Select a row", { keys: ["X"] }],
      ["Select every row", { keys: ["⌘", "A"] }],
      ["Change the selected cell", { keys: ["↵"] }],
      ["Copy the selected cells", { keys: ["⌘", "C"] }],
      ["Paste into cells", { keys: ["⌘", "V"] }],
      ["Fill the cells below", { keys: ["⌘", "D"] }],
      ["Move a deal to the next stage", { keys: ["Shift", "→"] }],
      ["Add a task", { keys: ["T"] }],
      ["Write a note", { keys: ["C"] }],
      ["Write an email", { keys: ["E"] }],
      ["Finish the task you are at", { keys: ["D"] }],
      ["Undo", { keys: ["⌘", "Z"] }],
    ],
  },
  {
    title: "On a filter",
    rows: [
      ["Go to its field, condition or value", { keys: ["←", "→"], between: "or" }],
      ["Change the part you are at", { keys: ["↵"] }],
      ["Remove the filter", { keys: ["⌫"] }],
    ],
  },
  {
    title: "Between blocks and workspaces",
    rows: [
      ["The next or previous block", { keys: ["⌘", "⌥", "↓"] }],
      ["The next or previous page", { keys: ["⌥", "↓"] }],
      ["The first workspace, the second, and so on", { keys: ["⌃", "1"] }],
    ],
  },
];

function Shortcuts() {
  return (
    <div className="flex flex-col gap-(--space-7)">
      {GROUPS.map(({ title, rows }) => (
        <section key={title} aria-label={title} className="flex flex-col gap-1">
          <h2 className="font-semibold">{title}</h2>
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

/** Planned: what an update brought. */
function New() {
  return (
    <div className={PROSE}>
      <h2 className="type-title text-lg">Version 1.0.3</h2>
      <p>
        Blocks can be arranged in folders, and every device you use shows the same arrangement.
        Search finds the places you opened last before you type.
      </p>
      <p>
        An administrator can put Snowblocks at a domain of its own in Settings, under Snowblocks
        instance.
      </p>
    </div>
  );
}
