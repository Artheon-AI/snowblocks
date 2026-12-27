// PROTOTYPE ONLY. The shell's windows: new workspace, and signing in again to an instance. The
// others have files of their own. Always mounted; it draws whichever one `overlay` names.
import { Laptop, Server } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import CrmWindow from "../blocks/crm/windows";
import { INSTANCES, type Instance } from "../data";
import {
  closeOverlay,
  everyoneHas,
  go,
  openOverlay,
  useBlocks,
  useManages,
  useWorkspace,
} from "../nav";
import { FormWindow, TextField } from "../shared/form-window";
import { useProto } from "../state";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "../ui/field";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { AddWindow } from "./add-window";
import { EditBlock, RemoveBlock, ShareBlock } from "./block-forms";
import { ChooseBlocks } from "./choose-blocks";
import { InviteWindow } from "./invite";
import { MoveToServer } from "./move-server";
import { EndSetup } from "./start";
import { nameWorkspace, restartFirstRun } from "./start-model";

export default function Overlays() {
  const overlay = useProto((s) => s.overlay);
  const blocks = useBlocks();
  const manages = useManages();
  if (overlay === "end-setup") return <EndSetup />;
  if (overlay === "invite") return <InviteWindow close={closeOverlay} />;
  if (overlay === "new-workspace") return <NewWorkspace />;
  if (overlay === "move-server") return <MoveToServer />;
  if (overlay === "choose-blocks") return manages ? <ChooseBlocks /> : null;
  const [window, at = ""] = overlay?.split("/") ?? [];
  if (window === "crm") return <CrmWindow key={at} name={at} />;
  if (window === "choose-apps") return manages ? <AddWindow setup at={at} /> : null;
  if (window === "add") return <AddWindow at={at} />;
  const [what, id] = overlay?.split(":") ?? [];
  if (what === "add") return <AddWindow at="" start={id} />;
  if (what === "sign-in") {
    const instance = INSTANCES.find((entry) => entry.id === id);
    return instance ? <SignIn instance={instance} /> : null;
  }
  const block = blocks.find((entry) => entry.id === id);
  // A personal block is its member's. Everything else is for the Owner and Admins.
  if (!block || !(manages || block.personal)) return null;
  if (what === "edit-block") return <EditBlock block={block} />;
  if (what === "share-block")
    return manages && block.personal && !everyoneHas(block, blocks) ? (
      <ShareBlock block={block} />
    ) : null;
  return what === "remove-block" && block.id !== "crm" ? <RemoveBlock block={block} /> : null;
}

const onOpenChange = (open: boolean) => {
  if (!open) closeOverlay();
};

// ---------------------------------------------------------------- new workspace

/** A radio option drawn as a bordered row. */
function Choice({
  id,
  value,
  title,
  description,
  media,
  disabled = false,
}: {
  id: string;
  value: string;
  title: ReactNode;
  description: ReactNode;
  media?: ReactNode;
  disabled?: boolean;
}) {
  return (
    <FieldLabel htmlFor={id}>
      <Field
        orientation="horizontal"
        className="items-center gap-3"
        {...(disabled ? { "data-disabled": true } : {})}
      >
        {media}
        <FieldContent>
          <FieldTitle>{title}</FieldTitle>
          <FieldDescription className="text-sm">{description}</FieldDescription>
        </FieldContent>
        <RadioGroupItem id={id} value={value} disabled={disabled} />
      </Field>
    </FieldLabel>
  );
}

function InstanceMark({ instance }: { instance: Instance }) {
  const Icon = instance.kind === "local" ? Laptop : Server;
  return (
    <span
      aria-hidden
      className="grid size-8 shrink-0 place-items-center rounded-lg border border-hair-2 bg-card text-icon"
    >
      <Icon className="size-4" />
    </span>
  );
}

/** The desktop app knows several instances, so there it also asks where. */
function NewWorkspace() {
  const { instance: current } = useWorkspace();
  const desktop = useTweak("host") === "app";
  const id = useId();
  const [name, setName] = useState("");
  const [invalid, setInvalid] = useState(false);
  const [where, setWhere] = useState(current.id);
  return (
    <FormWindow
      title="New workspace"
      submit="Create workspace"
      close={closeOverlay}
      onSubmit={() => {
        const typed = name.trim();
        if (!typed || typed.length > 100) return setInvalid(true);
        restartFirstRun();
        nameWorkspace(typed);
        go("start");
      }}
    >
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
      {desktop && (
        <FieldSet>
          <FieldLegend variant="label">Snowblocks instance</FieldLegend>
          <RadioGroup
            value={where}
            onValueChange={(next) => {
              if (typeof next === "string") setWhere(next);
            }}
          >
            {INSTANCES.map((instance) => {
              const signedOut = instance.status === "signed-out";
              return (
                <Choice
                  key={instance.id}
                  id={`${id}-${instance.id}`}
                  value={instance.id}
                  media={<InstanceMark instance={instance} />}
                  title={instance.kind === "local" ? "This machine" : instance.host}
                  description={
                    signedOut
                      ? "Logged out"
                      : instance.kind === "local"
                        ? "Nobody else can open it"
                        : instance.name
                  }
                  disabled={signedOut}
                />
              );
            })}
          </RadioGroup>
        </FieldSet>
      )}
    </FormWindow>
  );
}

// ---------------------------------------------------------------- sign in again

function SignIn({ instance }: { instance: Instance }) {
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Sign in to {instance.name} again</DialogTitle>
          <DialogDescription className="text-pretty">
            Your session there ended. Its workspaces open again once you sign in.
          </DialogDescription>
        </DialogHeader>
        <dl className="flex flex-col divide-y rounded-lg border px-3 text-sm">
          <div className="flex min-h-(--ctl-lg) items-center justify-between gap-4 py-(--space-1-5)">
            <dt className="text-muted-foreground">Instance</dt>
            <dd className="truncate font-medium">{instance.host}</dd>
          </div>
          <div className="flex min-h-(--ctl-lg) items-center justify-between gap-4 py-(--space-1-5)">
            <dt className="text-muted-foreground">Your account there</dt>
            <dd className="truncate font-medium">{instance.account.username}</dd>
          </div>
        </dl>
        <DialogFooter>
          <Button variant="outline" onClick={closeOverlay}>
            Cancel
          </Button>
          <Button onClick={() => openOverlay("entry/signin")}>Sign in</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
