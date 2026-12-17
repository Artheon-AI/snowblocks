// PROTOTYPE ONLY. Pieces the five first-run flows share: the frame with "Leave setup", the block
// picker, the navigation preview, the invite fields and the last step that opens the workspace.
import { Home, Inbox, X } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { EXTERNAL_APPS, NATIVE_BLOCKS, type Block, type Instance, type Workspace } from "../data";
import { addBlock, closeOverlay, go, groupBlocks, useWorkspace } from "../nav";
import { BlockIcon, OpensOutside, WorkspaceAvatar } from "../shared/identity";
import { setTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Field,
  FieldContent,
  FieldDescription,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "../ui/field";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Pick } from "./settings-parts";

export const NATIVE = Object.values(NATIVE_BLOCKS);
export const EXTERNAL = Object.values(EXTERNAL_APPS);

export function blockOf(id: string): Block | undefined {
  return NATIVE_BLOCKS[id] ?? EXTERNAL_APPS[id];
}

/** One line each, used wherever the idea first appears in a flow. */
export const COPY = {
  workspace: "A workspace holds one business or team: its members, its data and its blocks.",
  block:
    "A block is an app in your workspace, such as CRM or Leads. Add or remove blocks whenever you like.",
  external:
    "An external block stands for an app you already use. It opens in your browser, and its data stays with its vendor.",
  agent:
    "Snowblocks has no assistant of its own. Your own agent, such as Claude Code or Codex, works here as you through Snowblocks MCP.",
  prompt:
    "Set up my Snowblocks workspace for a B2B software company. Add Leads, Outreach and CRM and import my contacts from Attio.",
};

/** Add the chosen blocks to an otherwise empty workspace and open its Home. */
export function finishSetup(blockIds: string[]): void {
  for (const id of blockIds) addBlock(id);
  setTweak("scenario", "first");
  closeOverlay();
  go("home");
}

/** What every flow collects. Each flow shows these in its own order. */
export function useSetupDraft() {
  const { workspace } = useWorkspace();
  const [name, setName] = useState(workspace.name);
  const [picked, setPicked] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  const [invite, setInvite] = useState("");
  const [role, setRole] = useState("member");
  const toggle = (id: string) =>
    setPicked((current) =>
      current.includes(id) ? current.filter((entry) => entry !== id) : [...current, id],
    );
  return {
    name,
    setName,
    picked,
    setPicked,
    toggle,
    copied,
    setCopied,
    invite,
    setInvite,
    role,
    setRole,
  };
}
export type SetupDraft = ReturnType<typeof useSetupDraft>;

// ---------------------------------------------------------------- frame

/** The full app area during setup. "Leave setup" is always in the top right corner. */
export function SetupFrame({ children }: { children: ReactNode }) {
  const { instance } = useWorkspace();
  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background">
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b px-4">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="shrink-0 text-sm font-semibold">New workspace</span>
          <span className="truncate text-[13px] text-muted-foreground">on {instance.host}</span>
        </div>
        <Button variant="ghost" size="sm" onClick={closeOverlay} className="-mr-1.5 shrink-0">
          <X data-icon="inline-start" />
          Leave setup
        </Button>
      </header>
      {children}
    </div>
  );
}

/** The heading of a screen or a step: one question, one or two plain lines under it. */
export function Lead({
  title,
  children,
  className,
}: {
  title: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <h1 className="text-2xl font-semibold tracking-tight text-balance">{title}</h1>
      {children !== undefined && (
        <p className="max-w-[60ch] text-pretty text-muted-foreground">{children}</p>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- block picker

export function BlockPicker({
  blocks,
  picked,
  onToggle,
  dense = false,
  className,
}: {
  blocks: Block[];
  picked: string[];
  onToggle: (id: string) => void;
  /** Name and mark only, for long lists of external apps. */
  dense?: boolean;
  className?: string;
}) {
  const prefix = useId();
  return (
    <div className={cn("@container/picker", className)}>
      <FieldGroup
        className={cn(
          "grid gap-2",
          dense ? "grid-cols-2 @lg/picker:grid-cols-3" : "grid-cols-1 @lg/picker:grid-cols-2",
        )}
      >
        {blocks.map((block) => {
          const id = `${prefix}-${block.id}`;
          return (
            <FieldLabel key={block.id} htmlFor={id}>
              <Field orientation="horizontal" className="flex-1 items-center gap-2.5">
                <BlockIcon block={block} variant="tile" size={dense ? "sm" : "md"} />
                <FieldContent>
                  <FieldTitle className="gap-1">
                    {block.name}
                    {block.kind === "external" && <OpensOutside className="size-3" />}
                  </FieldTitle>
                  {!dense && (
                    <FieldDescription className="line-clamp-1 text-[13px]">
                      {block.about}
                    </FieldDescription>
                  )}
                </FieldContent>
                <Checkbox
                  id={id}
                  checked={picked.includes(block.id)}
                  onCheckedChange={() => onToggle(block.id)}
                />
              </Field>
            </FieldLabel>
          );
        })}
      </FieldGroup>
    </div>
  );
}

/** The marks of some blocks in a row, with their names for screen readers. */
export function BlockMarks({
  ids,
  size = "sm",
  className,
}: {
  ids: string[];
  size?: "sm" | "md";
  className?: string;
}) {
  const blocks = ids.flatMap((id) => blockOf(id) ?? []);
  if (blocks.length === 0) return null;
  return (
    <span className={cn("flex flex-wrap items-center gap-1", className)}>
      {blocks.map((block) => (
        <BlockIcon key={block.id} block={block} variant="tile" size={size} />
      ))}
      <span className="sr-only">{blocks.map((block) => block.name).join(", ")}</span>
    </span>
  );
}

// ---------------------------------------------------------------- navigation preview

function shortOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters =
    words.length > 1
      ? `${words[0]?.charAt(0) ?? ""}${words[1]?.charAt(0) ?? ""}`
      : (words[0] ?? "").slice(0, 2);
  return letters.toUpperCase();
}

/** The workspace's navigation as it will be: its name, Home and Inbox, then the chosen blocks. */
export function NavPreview({
  name,
  picked,
  className,
}: {
  name: string;
  picked: string[];
  className?: string;
}) {
  const { workspace } = useWorkspace();
  const blocks = picked.flatMap((id) => blockOf(id) ?? []);
  const groups = groupBlocks(blocks);
  const named = name.trim() !== "";
  const draft: Workspace = { ...workspace, name, short: shortOf(name) };
  const row = "flex h-8 items-center gap-2 rounded-md px-2 text-[13px]";
  return (
    <div
      aria-label="Preview of the workspace's navigation"
      className={cn(
        "flex w-60 flex-col gap-3 rounded-xl border bg-sidebar p-2 text-sidebar-foreground",
        className,
      )}
    >
      <div className="flex h-9 items-center gap-2 px-2">
        {named ? (
          <WorkspaceAvatar workspace={draft} />
        ) : (
          <span className="size-6 shrink-0 rounded-md border border-dashed" />
        )}
        <span className={cn("truncate text-sm font-semibold", !named && "text-muted-foreground")}>
          {named ? name : "Your workspace"}
        </span>
      </div>
      <div className="flex flex-col">
        <div className={cn(row, "text-muted-foreground")}>
          <Home className="size-4" />
          Home
        </div>
        <div className={cn(row, "text-muted-foreground")}>
          <Inbox className="size-4" />
          Inbox
        </div>
      </div>
      {blocks.length === 0 ? (
        <p className="rounded-lg border border-dashed px-3 py-2.5 text-xs text-pretty text-muted-foreground">
          The blocks you choose appear here.
        </p>
      ) : (
        groups.map(({ group, blocks: members }) => (
          <div key={group} className="flex flex-col">
            <span className="px-2 pb-1 text-xs font-medium text-muted-foreground">{group}</span>
            {members.map((block) => (
              <div key={block.id} className={row}>
                <BlockIcon block={block} />
                <span className="truncate">{block.name}</span>
                {block.kind === "external" && <OpensOutside className="ml-auto" />}
              </div>
            ))}
          </div>
        ))
      )}
    </div>
  );
}

// ---------------------------------------------------------------- invite

export const INVITE_ROLES = [
  { value: "admin", label: "Admin" },
  { value: "member", label: "Member" },
];

/** Who to invite and as what. One address in setup, several in the invite dialog. */
export function InviteFields({
  emails,
  onEmails,
  role,
  onRole,
  instance,
  workspaceName,
  several = false,
  invalid = false,
}: {
  emails: string;
  onEmails: (value: string) => void;
  role: string;
  onRole: (value: string) => void;
  instance: Instance;
  workspaceName: string;
  several?: boolean;
  invalid?: boolean;
}) {
  const id = useId();
  return (
    <FieldGroup>
      <Field {...(invalid ? { "data-invalid": true } : {})}>
        <FieldLabel htmlFor={`${id}-emails`}>{several ? "Email addresses" : "Email"}</FieldLabel>
        {several ? (
          <Textarea
            id={`${id}-emails`}
            rows={3}
            placeholder={"jonas@tidewater.example, priya@tidewater.example"}
            value={emails}
            onChange={(event) => onEmails(event.target.value)}
            aria-invalid={invalid}
          />
        ) : (
          <Input
            id={`${id}-emails`}
            type="email"
            placeholder="jonas@tidewater.example"
            autoComplete="off"
            value={emails}
            onChange={(event) => onEmails(event.target.value)}
            aria-invalid={invalid}
          />
        )}
        <FieldDescription>
          {invalid
            ? "Add at least one email address."
            : several
              ? "Separate addresses with commas or new lines."
              : `They get a user account on ${instance.host} and join ${workspaceName || "the workspace"}.`}
        </FieldDescription>
      </Field>
      <Field orientation="horizontal" className="gap-4">
        <FieldContent>
          <FieldLabel htmlFor={`${id}-role`}>Role</FieldLabel>
          <FieldDescription>
            {role === "admin"
              ? "Admins manage members, blocks and connections."
              : "Members work in the blocks. They cannot change the workspace."}
          </FieldDescription>
        </FieldContent>
        <Pick id={`${id}-role`} value={role} onChange={onRole} options={INVITE_ROLES} />
      </Field>
    </FieldGroup>
  );
}
