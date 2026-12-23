import type { components } from "@snowblocks/api-client";
import { Fragment, type ComponentProps, type ReactNode } from "react";

import { Keys } from "@/components/keys";
import { withArticle } from "@/lib/roles";

type Role = components["schemas"]["Role"];
/** What each role is there for, in the words of the settings. */
const abilities: Record<Role, string> = {
  owner: "You manage blocks, people and the workspace itself.",
  admin: "You add blocks for everyone, and invite Editors and Viewers.",
  editor: "You can open every block. The Owner and Admins add them.",
  viewer: "You can open every block. The Owner and Admins add them.",
};

export function HelpPage({ shortcuts, role }: { shortcuts: boolean; role: Role }) {
  return (
    <article className="page-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto w-full max-w-2xl px-5 py-6 sm:px-8 sm:py-10">
        {shortcuts ? <Shortcuts /> : <Terms role={role} />}
      </div>
    </article>
  );
}

function Terms({ role }: { role: Role }) {
  const terms: [string, ReactNode][] = [
    [
      "Workspace",
      "One business or team, with its own people and blocks. Switch in your account menu.",
    ],
    [
      "Your role",
      `You are ${role === "owner" ? "the Owner" : withArticle(role)}. ${abilities[role]}`,
    ],
    ["Block", "An app your team uses. It opens outside Snowblocks."],
    ["Rail", "Home and your blocks, on the left. Its order is yours alone, on all your devices."],
    [
      "Arranging",
      "Drag a block to move it. Right-click it for every move. On a phone, hold it instead.",
    ],
    ["Folder", "Blocks you keep together. Drop one block on another to make one."],
    ["Home", "The places you opened last on this device."],
    ["Search", "Finds blocks, pages, settings and other workspaces."],
    ["Settings", "Your theme, password and devices, and the people in this workspace."],
  ];
  return (
    <dl className="grid gap-y-4 text-base sm:grid-cols-[8rem_1fr] sm:gap-x-6">
      {terms.map(([term, text]) => (
        <Fragment key={term}>
          <dt className="font-semibold max-sm:-mb-3.5">{term}</dt>
          <dd className="text-pretty text-text-2">{text}</dd>
        </Fragment>
      ))}
    </dl>
  );
}

const groups: { title: string; rows: [string, ComponentProps<typeof Keys>][] }[] = [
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
    <div className="flex flex-col gap-7">
      {groups.map(({ title, rows }) => (
        <section key={title} aria-label={title} className="flex flex-col gap-1">
          <h2 className="font-semibold">{title}</h2>
          <dl className="divide-y divide-hair">
            {rows.map(([label, keys]) => (
              <div key={label} className="flex min-h-10 items-center justify-between gap-4">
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
