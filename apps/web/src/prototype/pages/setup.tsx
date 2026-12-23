// PROTOTYPE ONLY. First-run workspace naming screen.
//
// A brand-new workspace asks only for its name and Enter — no checklist preview on the name card.
// After naming, the person lands on the "Get started" page, whose tile sits above Home at the top
// of the rail.
import { X } from "lucide-react";
import { useId, useState } from "react";

import type { Workspace } from "../data";
import { closeOverlay, go, useWorkspace } from "../nav";
import { WorkspaceAvatar } from "../shared/identity";
import { useProto } from "../state";
import { Button } from "../ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "../ui/card";
import { Field, FieldDescription, FieldGroup, FieldLabel } from "../ui/field";
import { Input } from "../ui/input";
import { nameWorkspace, shortOf, useStart } from "./start-model";

export default function Setup() {
  const { workspace, instance } = useWorkspace();
  const start = useStart();
  const overlay = useProto((s) => s.overlay);
  const inputId = useId();
  const [name, setName] = useState(() => (start.named ? start.named : ""));
  const trimmed = name.trim();
  const valid = trimmed.length > 0;
  const preview: Workspace = {
    ...workspace,
    name: trimmed || "Your workspace",
    short: valid ? shortOf(trimmed) : "",
  };

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    if (!valid) return;
    nameWorkspace(trimmed);
    closeOverlay();
    go("start");
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-(--wash)">
      {overlay === "setup" && !start.unnamed && (
        <div className="flex justify-end px-(--space-4) pt-(--space-3)">
          <Button type="button" variant="ghost" size="sm" onClick={closeOverlay}>
            <X data-icon="inline-start" />
            Close
          </Button>
        </div>
      )}
      <div className="flex min-h-0 flex-1 overflow-y-auto px-(--space-4) py-(--space-10)">
        <form onSubmit={handleSubmit} className="m-auto w-full max-w-sm">
          <Card>
            <CardHeader className="gap-3">
              <div className="flex items-center gap-2.5">
                {valid ? (
                  <WorkspaceAvatar workspace={preview} size="md" />
                ) : (
                  <span
                    aria-hidden
                    className="size-7 shrink-0 rounded-md border border-dashed border-muted-foreground/40"
                  />
                )}
                <span className="truncate text-xs text-muted-foreground">on {instance.host}</span>
              </div>
              <div className="flex flex-col gap-1">
                <CardTitle className="text-lg">Name your workspace</CardTitle>
                <CardDescription className="text-pretty">
                  Keep each business or team in its own workspace.
                </CardDescription>
              </div>
            </CardHeader>
            <CardContent>
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor={inputId}>Workspace name</FieldLabel>
                  <Input
                    id={inputId}
                    value={name}
                    onChange={(event) => setName(event.target.value)}
                    placeholder="Tidewater Labs"
                    autoComplete="off"
                    autoFocus
                    className="h-9"
                  />
                  <FieldDescription>You can rename it later in Settings.</FieldDescription>
                </Field>
              </FieldGroup>
            </CardContent>
            <CardFooter>
              <Button type="submit" disabled={!valid} className="w-full">
                Enter
              </Button>
            </CardFooter>
          </Card>
        </form>
      </div>
    </div>
  );
}
