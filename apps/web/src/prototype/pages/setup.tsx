// PROTOTYPE ONLY. The first screen inside a new workspace: it asks for its name and nothing else.
// After that the person lands on "Get started", whose tile sits above Home at the top of the rail.
import { X } from "lucide-react";
import { useState } from "react";

import { closeOverlay, go } from "../nav";
import { TextField } from "../shared/form-window";
import { useProto } from "../state";
import { Button } from "../ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "../ui/card";
import { nameWorkspace, useStart } from "./start-model";

export default function Setup() {
  const start = useStart();
  const overlay = useProto((s) => s.overlay);
  const [name, setName] = useState(start.named ?? "");
  const [invalid, setInvalid] = useState(false);

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-(--wash)">
      {overlay === "setup" && !start.unnamed && (
        <div className="flex justify-end px-(--space-4) pt-(--space-3)">
          <Button type="button" variant="ghost" onClick={closeOverlay}>
            <X data-icon="inline-start" />
            Close
          </Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1 overflow-y-auto px-(--space-4) py-(--space-10)">
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            const typed = name.trim();
            if (!typed || typed.length > 100) return setInvalid(true);
            nameWorkspace(typed);
            closeOverlay();
            go("start");
          }}
          className="m-auto w-full max-w-sm"
        >
          <Card>
            <CardHeader>
              <CardTitle className="text-lg">Name your workspace</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-(--space-4)">
              <TextField
                label="Workspace name"
                value={name}
                onChange={(next) => {
                  setName(next);
                  setInvalid(false);
                }}
                error={invalid && "Use 1 to 100 characters."}
                autoFocus
              />
              <Button type="submit" size="lg">
                Create workspace
              </Button>
            </CardContent>
          </Card>
        </form>
      </div>
    </div>
  );
}
