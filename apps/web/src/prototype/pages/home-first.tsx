// PROTOTYPE ONLY. Home when the workspace has no blocks yet (first visit or an empty workspace).
// When the onboarding tweak puts the checklist on Home, StartHomeCard is the entire view so we
// never draw a duplicate checklist underneath it.
import { Blocks, Flag } from "lucide-react";

import { go, openOverlay, openSettings, useWorkspace } from "../nav";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";
import { HomeCanvas } from "./home-parts";
import { START_NAME, useStart } from "./start-model";

export default function HomeFirst() {
  const { workspace } = useWorkspace();
  const start = useStart();
  const onboarding = useTweak("onboarding");

  // StartHomeCard already renders the full interactive checklist in "home" onboarding mode.
  if (start.showing && onboarding === "home") {
    return <HomeCanvas maxWidth="max-w-[44rem]">{null}</HomeCanvas>;
  }

  // Member of an empty workspace cannot install blocks themselves.
  if (workspace.role !== "Owner") {
    return (
      <HomeCanvas maxWidth="max-w-[40rem]">
        <Empty className="my-8 border">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Blocks />
            </EmptyMedia>
            <EmptyTitle>{workspace.name} has no blocks yet</EmptyTitle>
            <EmptyDescription>
              Ask a workspace owner to add blocks. Once they do, your overview and recent work will
              show up here.
            </EmptyDescription>
          </EmptyHeader>
          <EmptyContent>
            <Button variant="outline" size="sm" onClick={() => openSettings("workspace/members")}>
              View members
            </Button>
          </EmptyContent>
        </Empty>
      </HomeCanvas>
    );
  }

  return (
    <HomeCanvas maxWidth="max-w-[42rem]">
      <Empty className="my-6 border">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <Blocks />
          </EmptyMedia>
          <EmptyTitle>{workspace.name} has no blocks yet</EmptyTitle>
          <EmptyDescription>
            Add a native block such as CRM, Leads or Knowledge, or connect a tool you already use.
            Once a block is added, Home brings together its numbers, tasks and activity.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent className="flex-row flex-wrap justify-center">
          <Button onClick={() => openOverlay("catalogue")}>Add your first block</Button>
          {start.showing && (
            <Button variant="outline" onClick={() => go("start")}>
              <Flag data-icon="inline-start" />
              {START_NAME}
            </Button>
          )}
        </EmptyContent>
      </Empty>
    </HomeCanvas>
  );
}
