// PROTOTYPE ONLY. Home when the workspace has no blocks yet (first visit or an empty workspace).
import { Blocks } from "lucide-react";

import { openOverlay, openSettings, useWorkspace } from "../nav";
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

export default function HomeFirst() {
  const { workspace } = useWorkspace();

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
              Ask a workspace owner to add blocks. Each one gets a tile in the rail on the left.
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
            Each one gets a tile in the rail on the left.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button onClick={() => openOverlay("catalogue")}>Add your first block</Button>
        </EmptyContent>
      </Empty>
    </HomeCanvas>
  );
}
