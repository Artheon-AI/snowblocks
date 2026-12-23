// PROTOTYPE ONLY. Home: a place of its own, the way direct messages are in Discord. It has no
// page list. Its header is the workspace's name and opens the workspace switcher, and the page
// stays quiet because an agent is going to live here later. It has one view: a greeting, search,
// what you opened last and your blocks (home-views.tsx). An empty workspace shows HomeFirst.
import { ChevronDown } from "lucide-react";

import { useBlocks, useWorkspace } from "../nav";
import { PageHeader } from "../shared/content";
import { WorkspaceAvatar } from "../shared/identity";
import { WorkspaceMenu } from "../shared/workspace-menu";
import HomeFirst from "./home-first";
import { HomeView } from "./home-views";

export default function HomePage() {
  const blocks = useBlocks();
  return (
    <>
      <PageHeader title={<span className="sr-only">Home</span>} inline={<WorkspaceTitle />} />
      <div className="flex min-h-0 flex-1 flex-col">
        {blocks.length === 0 ? <HomeFirst /> : <HomeView />}
      </div>
    </>
  );
}

/** Discord's server header, on Home's own page: the workspace's name opens the switcher. */
function WorkspaceTitle() {
  const { workspace } = useWorkspace();
  return (
    <WorkspaceMenu
      alignOffset={-4}
      trigger={
        <button
          type="button"
          aria-label={`${workspace.name}, switch workspace`}
          className="press -ml-4 flex h-(--ctl) min-w-0 items-center gap-2 rounded-lg px-2 text-base font-semibold tracking-tight outline-none hover:bg-(--wash-on) focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-(--wash-on)"
        >
          <WorkspaceAvatar workspace={workspace} size="sm" />
          <span className="truncate">{workspace.name}</span>
          <ChevronDown className="size-3.5 shrink-0 text-icon" />
        </button>
      }
    />
  );
}
