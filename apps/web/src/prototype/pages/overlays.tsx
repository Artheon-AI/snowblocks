// PROTOTYPE ONLY. The shell's dialogs: the block catalogue, invite, new workspace, and signing in
// again to an instance. Always mounted; it draws whichever one `overlay` names.
import { ArrowUpRight, Check, Laptop, Plus, Search, Server } from "lucide-react";
import { useId, useMemo, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { CATALOGUE, INSTANCES, KIND_LABEL, type Block, type Instance } from "../data";
import {
  addBlock,
  closeOverlay,
  go,
  openOverlay,
  openSettings,
  useBlocks,
  useDevice,
  useWorkspace,
} from "../nav";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { useProto } from "../state";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldLegend,
  FieldSet,
  FieldTitle,
} from "../ui/field";
import { Input } from "../ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { RadioGroup, RadioGroupItem } from "../ui/radio-group";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet";
import { Switch } from "../ui/switch";
import { MoveToServer } from "./move-server";
import { Segmented } from "./settings-parts";
import { nameWorkspace, restartFirstRun, useStart } from "./start-model";
import { InviteFields } from "./setup-parts";

export default function Overlays() {
  const overlay = useProto((s) => s.overlay);
  if (overlay === "start-result") return <StartResult />;
  if (overlay === "catalogue") return <Catalogue />;
  if (overlay === "invite") return <Invite />;
  if (overlay === "new-workspace") return <NewWorkspace />;
  if (overlay?.startsWith("sign-in:")) {
    const instance = INSTANCES.find((entry) => entry.id === overlay.slice("sign-in:".length));
    return instance ? <SignIn instance={instance} /> : null;
  }
  if (overlay === "move-server") return <MoveToServer />;
  return null;
}

const onOpenChange = (open: boolean) => {
  if (!open) closeOverlay();
};

// ---------------------------------------------------------------- block catalogue

const FILTERS = [
  { value: "all", label: "All" },
  { value: "native", label: "Native" },
  { value: "external", label: "External" },
  { value: "other", label: "Custom and community" },
];

const SECTIONS: { id: string; title: string; note: string; has: (block: Block) => boolean }[] = [
  {
    id: "native",
    title: "Native blocks",
    note: "Built and maintained by Snowblocks.",
    has: (block) => block.kind === "native",
  },
  {
    id: "external",
    title: "External blocks",
    note: "Apps you already use. They open in your browser and their data stays with the vendor.",
    has: (block) => block.kind === "external",
  },
  {
    id: "other",
    title: "Custom and community blocks",
    note: "Built by someone other than Snowblocks, for this workspace or published as a plugin.",
    has: (block) => block.kind === "custom" || block.kind === "community",
  },
];

function Catalogue() {
  const phone = useDevice() === "phone";
  const { workspace } = useWorkspace();
  const installed = useBlocks();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("all");
  /** The external app whose second step is open. */
  const [adding, setAdding] = useState<string | null>(null);

  const sections = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return SECTIONS.filter((section) => filter === "all" || filter === section.id)
      .map((section) => ({
        ...section,
        blocks: CATALOGUE.filter(
          (block) =>
            section.has(block) &&
            (needle === "" || `${block.name} ${block.about}`.toLowerCase().includes(needle)),
        ),
      }))
      .filter((section) => section.blocks.length > 0);
  }, [query, filter]);

  const body = (
    <>
      <div className="flex shrink-0 flex-col gap-(--space-2-5) border-b px-(--space-4) pb-(--space-3) sm:px-(--space-5)">
        <InputGroup className="h-(--ctl-lg)">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            aria-label="Search the catalogue"
            placeholder="Search blocks and apps"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            autoFocus={!phone}
          />
        </InputGroup>
        <div className="-mx-(--space-4) overflow-x-auto px-(--space-4) no-scrollbar sm:mx-0 sm:px-0">
          <Segmented label="Kind of block" value={filter} onChange={setFilter} options={FILTERS} />
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-(--space-4) pb-(--space-4) sm:px-(--space-5)">
        {sections.length === 0 ? (
          <Empty className="py-14">
            <EmptyHeader>
              <EmptyTitle>Nothing matches “{query.trim()}”</EmptyTitle>
              <EmptyDescription>
                Try the name of an app you use, or build the block yourself.
              </EmptyDescription>
            </EmptyHeader>
            <Button variant="outline" size="sm" onClick={() => setQuery("")}>
              Clear the search
            </Button>
          </Empty>
        ) : (
          sections.map((section) => (
            <section key={section.id} className="flex flex-col pt-(--space-5)">
              <div className="flex flex-col gap-0.5 pb-(--space-2)">
                <h3 className="text-sm font-semibold">{section.title}</h3>
                <p className="text-sm text-pretty text-muted-foreground">{section.note}</p>
              </div>
              <ul className="flex flex-col divide-y border-y">
                {section.blocks.map((block) => (
                  <CatalogueRow
                    key={block.id}
                    block={block}
                    added={installed.some((entry) => entry.id === block.id)}
                    open={adding === block.id}
                    onOpen={(open) => setAdding(open ? block.id : null)}
                    workspaceName={workspace.name}
                  />
                ))}
              </ul>
            </section>
          ))
        )}
        <div className="pt-(--space-5)">
          <Button variant="link" className="h-auto p-0 text-muted-foreground">
            Build your own block
            <ArrowUpRight data-icon="inline-end" />
          </Button>
        </div>
      </div>
    </>
  );

  const title = "Add a block";
  const description = `A block is an app in ${workspace.name}: one that Snowblocks builds, a tool you already use, or one somebody built for you.`;

  if (phone) {
    return (
      <Sheet open onOpenChange={onOpenChange}>
        <SheetContent side="bottom" className="gap-0 rounded-t-xl p-0 data-[side=bottom]:h-[90dvh]">
          <SheetHeader className="pr-12 pb-(--space-3)">
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription className="text-pretty">{description}</SheetDescription>
          </SheetHeader>
          {body}
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(84dvh,44rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-2xl">
        <DialogHeader className="gap-1.5 px-(--space-5) pt-(--space-5) pr-12 pb-(--space-4)">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription className="text-pretty">{description}</DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}

function CatalogueRow({
  block,
  added,
  open,
  onOpen,
  workspaceName,
}: {
  block: Block;
  added: boolean;
  open: boolean;
  onOpen: (open: boolean) => void;
  workspaceName: string;
}) {
  const id = useId();
  const [connect, setConnect] = useState(block.external?.suppliesData ?? false);
  const external = block.kind === "external";
  const add = () => {
    addBlock(block.id);
    onOpen(false);
    toast(`${block.name} added to ${workspaceName}`, {
      description: external
        ? connect
          ? "It opens in your browser. Finish connecting it under Settings, Connections."
          : "It opens in your browser."
        : "It is in the navigation now.",
    });
  };
  return (
    <li className="flex flex-col py-(--space-2-5)">
      <div className="flex items-center gap-3">
        <BlockIcon block={block} variant="tile" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate font-medium">{block.name}</span>
            {external && <OpensOutside className="size-3 shrink-0" />}
            <Badge variant={block.kind === "native" ? "secondary" : "outline"}>
              {KIND_LABEL[block.kind]}
            </Badge>
          </div>
          <span className="text-sm leading-snug text-pretty text-muted-foreground">
            {block.about}
            {block.author ? ` ${block.author}.` : ""}
          </span>
        </div>
        {added ? (
          <span className="flex h-(--ctl-sm) shrink-0 items-center gap-1 px-1 text-sm text-muted-foreground">
            <Check className="size-3.5" />
            Added
          </span>
        ) : open ? null : (
          <Button
            variant="outline"
            size="sm"
            className="shrink-0"
            onClick={() => (external ? onOpen(true) : add())}
            aria-label={`Add ${block.name}`}
          >
            <Plus data-icon="inline-start" />
            Add
          </Button>
        )}
      </div>
      {open && !added && external && (
        <div
          ref={(node) => node?.scrollIntoView({ block: "nearest" })}
          className="mt-2.5 ml-11 flex scroll-mb-4 flex-col gap-(--space-3) rounded-lg border bg-(--wash) p-(--space-3)"
        >
          <p className="text-sm text-pretty">
            {block.name} opens in your browser at {block.external?.host ?? "its own address"} and
            its data stays with {block.external?.vendor ?? block.name}.
          </p>
          <Field orientation="horizontal" className="gap-3">
            <FieldContent>
              <FieldLabel htmlFor={id}>Connect to search and peek its records</FieldLabel>
              <FieldDescription className="text-sm">
                Optional. You sign in to {block.name} once, after adding it.
              </FieldDescription>
            </FieldContent>
            <Switch id={id} checked={connect} onCheckedChange={setConnect} />
          </Field>
          <div className="flex justify-end gap-2">
            <Button variant="ghost" size="sm" onClick={() => onOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" onClick={add}>
              {connect ? "Add and connect" : "Add"}
            </Button>
          </div>
        </div>
      )}
    </li>
  );
}

// ---------------------------------------------------------------- invite

function Invite() {
  const { workspace, instance } = useWorkspace();
  const [emails, setEmails] = useState("");
  const [role, setRole] = useState("member");
  const [tried, setTried] = useState(false);
  const list = emails
    .split(/[\s,;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            if (list.length === 0) {
              setTried(true);
              return;
            }
            closeOverlay();
            toast(
              list.length === 1
                ? `Invite sent to ${list[0] ?? ""}`
                : `${String(list.length)} invites sent`,
              { description: `To join ${workspace.name} on ${instance.host}.` },
            );
          }}
        >
          <DialogHeader>
            <DialogTitle>Invite people to {workspace.name}</DialogTitle>
            <DialogDescription className="text-pretty">
              Each person gets a user account on {instance.host} and joins this workspace only. Your
              other workspaces stay closed to them.
            </DialogDescription>
          </DialogHeader>
          <InviteFields
            several
            emails={emails}
            onEmails={(value) => {
              setEmails(value);
              setTried(false);
            }}
            role={role}
            onRole={setRole}
            instance={instance}
            workspaceName={workspace.name}
            invalid={tried && list.length === 0}
          />
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeOverlay}>
              Cancel
            </Button>
            <Button type="submit">
              {list.length > 1 ? `Send ${String(list.length)} invites` : "Send invites"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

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

function StartResult() {
  const { closed } = useStart();
  const { workspace } = useWorkspace();
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>
            {closed === "finished" ? "You’re all set" : "Onboarding skipped"}
          </DialogTitle>
          <DialogDescription>
            Your progress is saved. To reopen Get started, go to Settings → {workspace.name} →
            General.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={() => openSettings("workspace/general")}>
            Open settings
          </Button>
          <Button onClick={closeOverlay}>Got it</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function NewWorkspace() {
  const { instance: current } = useWorkspace();
  const id = useId();
  const [name, setName] = useState("");
  const [where, setWhere] = useState(current.status === "online" ? current.id : "tidewater");
  const [start, setStart] = useState("empty");
  const target = INSTANCES.find((entry) => entry.id === where) ?? current;
  const named = name.trim() !== "";
  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        <form
          className="contents"
          onSubmit={(event) => {
            event.preventDefault();
            if (!named) return;
            if (start === "setup") {
              restartFirstRun();
              nameWorkspace(name);
              go("start");
              return;
            }
            closeOverlay();
            toast(`${name.trim()} created on ${target.host}`, {
              description: "In the prototype nothing is really created.",
            });
          }}
        >
          <DialogHeader>
            <DialogTitle>New workspace</DialogTitle>
            <DialogDescription className="text-pretty">
              A workspace has its own members, data, blocks and automations. Nothing is shared with
              your other workspaces.
            </DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor={`${id}-name`}>Name</FieldLabel>
              <Input
                id={`${id}-name`}
                value={name}
                onChange={(event) => setName(event.target.value)}
                placeholder="Your company, a client or a side project"
                autoComplete="off"
                autoFocus
              />
            </Field>
            <FieldSet>
              <FieldLegend variant="label">Instance</FieldLegend>
              <FieldDescription>Where the workspace and its data will live.</FieldDescription>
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
                      title={instance.name}
                      description={
                        signedOut
                          ? "Signed out. Sign in again to use it."
                          : instance.kind === "local"
                            ? "Stays on this machine, for you alone."
                            : instance.host
                      }
                      disabled={signedOut}
                    />
                  );
                })}
              </RadioGroup>
            </FieldSet>
            <Field>
              <FieldTitle>Start with</FieldTitle>
              <Segmented
                label="Start with"
                value={start}
                onChange={setStart}
                options={[
                  { value: "empty", label: "An empty workspace" },
                  { value: "setup", label: "Setup" },
                ]}
              />
              <FieldDescription>
                {start === "setup"
                  ? "Choose blocks, connect your agent and invite a teammate now."
                  : "Add blocks from the catalogue when you need them."}
              </FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={closeOverlay}>
              Cancel
            </Button>
            <Button type="submit" disabled={!named}>
              {start === "setup" ? "Continue to setup" : "Create"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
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
            You were signed out of this instance. Its workspaces stay closed until you sign in.
          </DialogDescription>
        </DialogHeader>
        <dl className="flex flex-col divide-y rounded-lg border px-3 text-sm">
          <div className="flex min-h-(--ctl-lg) items-center justify-between gap-4 py-(--space-1-5)">
            <dt className="text-muted-foreground">Instance</dt>
            <dd className="truncate font-medium">{instance.host}</dd>
          </div>
          <div className="flex min-h-(--ctl-lg) items-center justify-between gap-4 py-(--space-1-5)">
            <dt className="text-muted-foreground">Your account there</dt>
            <dd className="truncate font-medium">{instance.account.email}</dd>
          </div>
        </dl>
        <p className="text-sm text-pretty text-muted-foreground">
          Every instance has its own user account. Signing in here does not change the account you
          use on your other instances.
        </p>
        <DialogFooter className="flex-col sm:flex-row-reverse sm:justify-between">
          <Button onClick={() => openOverlay("entry/signin")}>Sign in</Button>
          <Button
            variant="ghost"
            className="text-destructive hover:text-destructive"
            onClick={() => {
              closeOverlay();
              toast(`${instance.name} would be removed from this client`, {
                description: "The instance and its data are not touched. Prototype only.",
              });
            }}
          >
            Remove this instance
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
