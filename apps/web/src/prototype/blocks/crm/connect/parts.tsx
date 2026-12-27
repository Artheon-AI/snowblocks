// PROTOTYPE ONLY. The pieces every place with a connection is made of: its line in a list, the
// select in which a block or an automation chooses one, and who can use it.
import { ChevronRight, Inbox, Plug, Plus, Settings2, Unplug, Workflow } from "lucide-react";
import type { ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { appOf } from "../../../apps";
import { openSettings, useBlocks } from "../../../nav";
import { useMembers } from "../../../pages/people";
import { AppIcon, BlockIcon } from "../../../shared/identity";
import { getTweak } from "../../../tweaks";
import { Button } from "../../../ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../../ui/dropdown-menu";
import { openWindow } from "../actions";
import { firstName, SelectChevron } from "../marks";
import { MY_ID } from "../model";
import { isYours, nameOf, type Connection, type Use } from "./store";

export const ALL = "connections/all";
export const APP = "connections/app";
export const IN_CRM = "blocks/crm/connections";
export const pageOf = (one: Pick<Connection, "id">): string => `${ALL}/${one.id}`;

/** Connect the account the CRM reads, there or on the page of connections, as the tweak says. */
export function connectForCrm(): void {
  if (getTweak("crmConnect") === "page") openSettings(`${ALL}/for-crm`);
  else openWindow("connect");
}

export function ConnectionIcon({
  app,
  size,
  className,
}: {
  app: string;
  size?: "xs" | "sm" | "md" | "lg";
  className?: string;
}) {
  const known = appOf(app);
  if (known)
    return (
      <AppIcon app={known} {...(size ? { size } : {})} {...(className ? { className } : {})} />
    );
  return (
    <span
      className={cn(
        "plate grid shrink-0 place-items-center rounded-lg",
        size === "xs" ? "size-5 rounded-(--r-md)" : "size-(--mark-md)",
        className,
      )}
    >
      <Plug aria-hidden className={size === "xs" ? "size-3 text-icon" : "size-4 text-icon"} />
    </span>
  );
}

// ---------------------------------------------------------------- what uses it

const USES: Use[] = ["crm", "inbox", "outreach", "booking"];
type User = { id: Use | "automations"; name: string; mark: ReactNode };

/** The blocks that can use an account in this workspace, with name and mark. */
export function useUses(): User[] {
  const blocks = useBlocks();
  return USES.flatMap((id): User[] => {
    if (id === "inbox")
      return [{ id, name: "Inbox", mark: <Inbox aria-hidden className="size-4 text-icon" /> }];
    const block = blocks.find((entry) => entry.id === id && entry.kind === "native");
    return block ? [{ id, name: block.name, mark: <BlockIcon block={block} /> }] : [];
  });
}
export function useAutomationsMark(): ReactNode {
  const block = useBlocks().find((entry) => entry.id === "automations" && entry.kind === "native");
  return block ? (
    <BlockIcon block={block} />
  ) : (
    <Workflow aria-hidden className="size-4 text-icon" />
  );
}
/** Everything that uses a connection, in words. */
export function useUsedBy(one: Connection): string {
  const names = [
    ...useUses().flatMap((use) => (one.uses.includes(use.id as Use) ? [use.name] : [])),
    ...one.automations,
  ];
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} and ${names.at(-1) ?? ""}`
    : (names[0] ?? "");
}

// ---------------------------------------------------------------- one line

/** Repair it, in the hands of whoever signed in. Others can only ask them. */
export function Again({ one, size }: { one: Connection; size?: "sm" }) {
  if (one.by !== MY_ID)
    return (
      <Button
        variant="outline"
        {...(size ? { size } : {})}
        onClick={() =>
          toast(`${firstName(one.by)} was asked`, {
            id: one.id,
            description: "It is in their Inbox, with the button to connect again.",
          })
        }
      >
        Ask {firstName(one.by)}
      </Button>
    );
  return (
    <Button
      variant="outline"
      {...(size ? { size } : {})}
      onClick={() =>
        openWindow("connect", {
          name: one.uses.includes("crm") ? "again" : `again:${one.id}`,
        })
      }
    >
      Connect again
    </Button>
  );
}

/** The app, the account, and what uses it. All else is on its own page, one click away. */
export function ConnectionLine({ one }: { one: Connection }) {
  const uses = useUses().filter((use) => one.uses.includes(use.id as Use));
  const automations = useAutomationsMark();
  const used = useUsedBy(one);
  const name = nameOf(one.app);
  return (
    <li className="group relative -mx-(--space-4) flex min-h-(--item-h) items-center gap-3 px-(--space-4) py-(--space-2-5) first:rounded-t-xl last:rounded-b-xl hover:bg-(--wash-hover)">
      <ConnectionIcon app={one.app} />
      <button
        type="button"
        onClick={() => openSettings(pageOf(one))}
        className="flex min-w-0 flex-1 flex-col text-left outline-none after:absolute after:inset-0 after:rounded-[inherit] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring focus-visible:after:outline-solid"
      >
        <span className="font-medium">{name}</span>
        <span className="truncate text-text-2">
          {one.name}
          {one.by !== MY_ID && `, shared by ${firstName(one.by)}`}
        </span>
        {one.state === "lost" && <span className="text-destructive">Permission lost</span>}
        {used && <span className="sr-only">, used by {used}</span>}
      </button>
      {one.state === "lost" ? (
        <span className="relative z-1 flex">
          <Again one={one} size="sm" />
        </span>
      ) : (
        <span aria-hidden title={used} className="flex items-center gap-1.5 max-sm:hidden">
          {uses.map((use) => (
            <span key={use.id} className="flex">
              {use.mark}
            </span>
          ))}
          {one.automations.length > 0 && automations}
        </span>
      )}
      <ChevronRight aria-hidden className="size-4 shrink-0 text-icon" />
    </li>
  );
}

// ---------------------------------------------------------------- choosing one

/**
 * The select in which something chooses its account: yours first, then what the team shares, and the
 * way to one that is not there yet.
 */
export function AccountSelect({
  id,
  label,
  from,
  value,
  none = "Choose an account",
  onChange,
  onConnect,
  onStop,
}: {
  id?: string;
  label: string;
  from: Connection[];
  value: Connection | undefined;
  none?: string;
  onChange: (one: Connection) => void;
  onConnect: () => void;
  /** Use none of them here. */
  onStop?: () => void;
}) {
  const yours = from.filter(isYours);
  const shared = from.filter((one) => !isYours(one));
  const item = (one: Connection) => (
    <DropdownMenuRadioItem key={one.id} value={one.id} closeOnClick>
      <ConnectionIcon app={one.app} size="xs" />
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{one.name}</span>
        {one.by !== MY_ID && (
          <span className="text-xs text-text-2">Shared by {firstName(one.by)}</span>
        )}
      </span>
    </DropdownMenuRadioItem>
  );
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            {...(id ? { id } : {})}
            variant="outline"
            aria-label={`${label}: ${value?.name ?? none}`}
            className="max-w-full min-w-0 shrink justify-start gap-2 pr-2 pl-2 font-normal"
          />
        }
      >
        {value && <ConnectionIcon app={value.app} size="xs" />}
        <span className={cn("truncate", !value && "pl-0.5 text-text-2")}>
          {value?.name ?? none}
        </span>
        {value?.state === "lost" && (
          <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-mark-red" />
        )}
        <span className="ml-auto flex shrink-0">
          <SelectChevron />
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-64">
        <DropdownMenuRadioGroup
          value={value?.id ?? ""}
          onValueChange={(next: string) => {
            const one = from.find((entry) => entry.id === next);
            if (one && one.id !== value?.id) onChange(one);
          }}
        >
          {yours.length > 0 && shared.length > 0 && (
            <DropdownMenuLabel className="font-normal">Yours</DropdownMenuLabel>
          )}
          {yours.map(item)}
          {shared.length > 0 && (
            <DropdownMenuLabel className="font-normal">Shared</DropdownMenuLabel>
          )}
          {shared.map(item)}
        </DropdownMenuRadioGroup>
        {from.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuGroup>
          <DropdownMenuItem onClick={onConnect}>
            <Plus />
            {from.length > 0 ? "Connect another account" : "Connect an account"}
          </DropdownMenuItem>
          {value && (
            <DropdownMenuItem onClick={() => openSettings(pageOf(value))}>
              <Settings2 />
              Open the connection
            </DropdownMenuItem>
          )}
          {value && onStop && (
            <DropdownMenuItem onClick={onStop}>
              <Unplug />
              Use none
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

// ---------------------------------------------------------------- who can use it

const opened = (open: Connection["open"], by: string): string => {
  if (open === "all") return "Everyone";
  if (open === "me") return by === MY_ID ? "Only you" : `Only ${firstName(by)}`;
  return open.map((id) => (id === MY_ID ? "You" : firstName(id))).join(", ");
};
/** Only whoever signed in, everyone, or some of the members. */
export function WhoCan({
  one,
  locked,
  onChange,
}: {
  one: Connection;
  locked: boolean;
  onChange: (open: Connection["open"]) => void;
}) {
  const members = useMembers().map((member) => member.person);
  const { open, by } = one;
  const text = opened(open, by);
  if (locked) return <span className="text-text-2">{text}</span>;
  const chosen = open === "all" ? members : open === "me" ? [by] : open;
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="outline"
            aria-label={`Who can use it: ${text}`}
            className="min-w-32 justify-between font-normal"
          />
        }
      >
        {text}
        <SelectChevron />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-52">
        <DropdownMenuRadioGroup
          value={typeof open === "string" ? open : ""}
          onValueChange={(next: string) => onChange(next as "me" | "all")}
        >
          <DropdownMenuRadioItem value="me" closeOnClick>
            {by === MY_ID ? "Only you" : `Only ${firstName(by)}`}
          </DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="all" closeOnClick>
            Everyone
          </DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel className="font-normal">These members</DropdownMenuLabel>
          {members
            .filter((id) => id !== by)
            .map((id) => (
              <DropdownMenuCheckboxItem
                key={id}
                checked={open !== "me" && chosen.includes(id)}
                onCheckedChange={(on) => {
                  const next = on ? [...chosen, id] : chosen.filter((entry) => entry !== id);
                  onChange(
                    next.length === 1 ? "me" : next.length === members.length ? "all" : next,
                  );
                }}
              >
                {firstName(id)}
              </DropdownMenuCheckboxItem>
            ))}
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
