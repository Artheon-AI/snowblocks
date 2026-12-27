// PROTOTYPE ONLY. The windows of the CRM, opened with `openWindow` from actions.ts. The shell's
// overlay "crm/<name>" names the one that is open, so there is only ever one.
import { useState } from "react";

import { takeAsk } from "../actions";
import { ConnectWindow } from "../connect/window";
import { ImportWindow } from "../import";
import { NewRecordWindow } from "./create";
import { NewDealWindow } from "./deal";
import { ListWindow } from "./lists";
import { LostWindow, PauseWindow } from "./lost";
import { MergeWindow } from "./merge";
import { NewNoteWindow, NewTaskWindow } from "./quick";
import { PipelineWindow } from "./pipeline";
import { TrashWindow } from "./trash";
import { ViewWindow } from "./view";

/** One window can lead to another, which then starts from its own question. */
export default function CrmWindow({ name }: { name: string }) {
  return <Open key={name} name={name} />;
}

function Open({ name }: { name: string }) {
  // Read once, so that what the window starts from holds still while it is open.
  const [ask] = useState(takeAsk);
  switch (name) {
    case "new-company":
      return <NewRecordWindow kind="company" ask={ask} />;
    case "new-contact":
      return <NewRecordWindow kind="person" ask={ask} />;
    case "new-deal":
      return <NewDealWindow ask={ask} />;
    case "new-task":
      return <NewTaskWindow ask={ask} />;
    case "new-note":
      return <NewNoteWindow ask={ask} />;
    case "new-list":
    case "edit-list":
      return <ListWindow ask={ask} />;
    case "lost":
      return <LostWindow ask={ask} />;
    case "pipeline":
      return <PipelineWindow ask={ask} />;
    case "pause":
      return <PauseWindow ask={ask} />;
    case "merge":
      return <MergeWindow ask={ask} />;
    case "import":
      return <ImportWindow ask={ask} />;
    case "connect":
      return <ConnectWindow ask={ask} />;
    case "view":
      return <ViewWindow ask={ask} />;
    case "trash":
      return <TrashWindow />;
    default:
      return null;
  }
}
