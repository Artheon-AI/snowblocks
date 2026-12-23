import type { components } from "@snowblocks/api-client";

import { withArticle } from "@/lib/roles";

type Role = components["schemas"]["Role"];
/** What each role is there for, in the words of the settings. */
const abilities: Record<Role, string> = {
  owner:
    "You and the Admins add blocks and invite people. Only you can appoint Admins, hand the workspace over or delete it.",
  admin: "You can add blocks for everyone and invite Editors and Viewers.",
  editor: "You can open every block and arrange your own rail. The Owner and Admins add blocks.",
  viewer: "You can open every block and arrange your own rail. The Owner and Admins add blocks.",
};
export function HelpPage({
  shortcuts,
  workspace: { name, role },
}: {
  shortcuts: boolean;
  workspace: components["schemas"]["Workspace"];
}) {
  return (
    <article className="page-scroll mx-auto w-full max-w-2xl overflow-y-auto px-5 py-8 sm:px-10">
      <h2 className="type-title mb-5 text-xl">
        {shortcuts ? "Keyboard shortcuts" : "Getting around"}
      </h2>
      {shortcuts ? (
        <dl className="divide-y divide-hair">
          {[
            ["Search", "Ctrl / ⌘ K"],
            ["Settings", "Ctrl / ⌘ ,"],
            ["Home", "G then H"],
            ["Back / Forward", "Ctrl / ⌘ [ or ]"],
            ["Switch tabs", "← or → on a tab"],
            ["Close tab", "Delete on a tab"],
            ["Arrange a block or folder", "Shift F10 on it"],
            ["Resize page list", "← or → on its edge"],
            ["Dismiss a window", "Esc"],
          ].map(([label, keys]) => (
            <div key={label} className="flex items-center justify-between gap-4 py-3">
              <dt>{label}</dt>
              <dd className="text-right font-mono text-xs text-text-2">{keys}</dd>
            </div>
          ))}
        </dl>
      ) : (
        <div className="flex flex-col gap-5 text-base text-text-2">
          <p className="text-foreground wrap-anywhere">
            You are {role === "owner" ? "the Owner of" : `${withArticle(role)} in`} {name}.{" "}
            {abilities[role]}
          </p>
          <p>
            Choose the workspace name to switch workspaces. Each workspace remembers your tabs and
            theme on this device.
          </p>
          <p>
            Search by name to open a block or a page, find a setting or switch workspaces. Home
            keeps the places you opened last on this device. On a phone, open navigation at the top
            left to see Home, your blocks and your account.
          </p>
          <p>
            Choose a block to see where it leads, then open it in your browser. The Owner and Admins
            add, edit and remove blocks for everyone.
          </p>
          <p>
            Arrange your blocks as you like. Drag one to another place, or onto another block to
            make a folder. Move on a block’s page does the same without dragging. Your rail is the
            same on all your devices, and nobody else sees it.
          </p>
          <p>
            Open Settings to review active sessions and sign out a device. The Owner and Admins
            manage members under Workspace.
          </p>
        </div>
      )}
    </article>
  );
}
