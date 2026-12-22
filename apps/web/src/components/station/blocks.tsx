import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowUpRight,
  BookOpen,
  Building2,
  Calendar,
  ChartNoAxesColumn,
  CodeXml,
  Contact,
  FileText,
  Folder,
  Globe,
  LifeBuoy,
  ListChecks,
  Mail,
  Megaphone,
  MessageCircle,
  Pencil,
  Phone,
  ShoppingCart,
  Trash2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import {
  useLayoutEffect,
  useRef,
  useState,
  type FocusEvent,
  type ReactNode,
  type RefObject,
} from "react";

import { privateRequest } from "@/components/account";
import { OutsideLink } from "@/components/desktop/outside";
import { Button, buttonVariants } from "@/components/ui/button";
import { useDesktop } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { newest, useLive, type Snapshot } from "./live";
import { blockIn, type Place } from "./navigation";
import { places } from "./places";

export type Block = components["schemas"]["Block"];
export type Glyph = components["schemas"]["Glyph"];
export type Paint = components["schemas"]["Paint"];
type Change = components["schemas"]["BlockChange"];
/** Why a change did not finish. After "unknown" it may have been saved. */
export type Problem = components["schemas"]["Failure"]["error"] | "unknown";

export const paints: Record<Paint, string> = {
  blue: "Blue",
  teal: "Teal",
  green: "Green",
  amber: "Amber",
  orange: "Orange",
  red: "Red",
  pink: "Pink",
  violet: "Violet",
  slate: "Slate",
};
export const glyphs: Record<Glyph, { label: string; icon: LucideIcon }> = {
  contacts: { label: "Contacts", icon: Contact },
  building: { label: "Building", icon: Building2 },
  mail: { label: "Mail", icon: Mail },
  chat: { label: "Chat", icon: MessageCircle },
  phone: { label: "Phone", icon: Phone },
  calendar: { label: "Calendar", icon: Calendar },
  megaphone: { label: "Megaphone", icon: Megaphone },
  chart: { label: "Chart", icon: ChartNoAxesColumn },
  money: { label: "Money", icon: Wallet },
  cart: { label: "Cart", icon: ShoppingCart },
  document: { label: "Document", icon: FileText },
  folder: { label: "Folder", icon: Folder },
  book: { label: "Book", icon: BookOpen },
  tasks: { label: "Tasks", icon: ListChecks },
  code: { label: "Code", icon: CodeXml },
  support: { label: "Support", icon: LifeBuoy },
  globe: { label: "Globe", icon: Globe },
};

/** What this page's own changes left behind: a block, or null once anyone removed it. */
type Confirmed = Record<string, Block | null>;

/**
 * The blocks to show: the last complete read, with the changes confirmed to this
 * page that it does not cover yet. They stay apart from the list, because its
 * position promises every change up to it and there may be others in between. A
 * removed block never comes back, so no list brings it back either.
 */
function shown({ position, blocks }: Snapshot, confirmed: Confirmed): Block[] {
  const newer = Object.values(confirmed).flatMap((b) => (b && b.version > position ? [b] : []));
  return [
    ...blocks
      .filter((b) => confirmed[b.block_id] !== null)
      .map((b) => newer.find((n) => n.block_id === b.block_id) ?? b),
    ...newer.filter((n) => !blocks.some((b) => b.block_id === n.block_id)),
  ];
}

export function useBlocks({
  client,
  actor,
  workspace,
  signedOut,
  recheck,
  denied,
}: {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  workspace: components["schemas"]["Workspace"];
  /** The session ended. */
  signedOut: () => void;
  /** This person's own access may have changed. */
  recheck: () => void;
  /** This membership ended. */
  denied: () => void;
}) {
  const { workspace_id, membership_id } = workspace;
  const context = { actor, workspace_id, membership_id };
  const [confirmed, setConfirmed] = useState<Confirmed>({});
  const cache = useQueryClient();
  const queryKey = ["blocks", context];
  const list = useQuery({
    queryKey,
    gcTime: 0,
    networkMode: "always",
    refetchOnWindowFocus: true,
    structuralSharing: newest,
    queryFn: async ({ signal }): Promise<Snapshot> => {
      const asked = cache.getQueryData<Snapshot>(queryKey)?.position;
      const { response, data, error } = await client.POST("/api/workspaces/{workspace_id}/blocks", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        params: { path: { workspace_id } },
        body: context,
      });
      if (response.status === 401 && !signal.aborted) signedOut();
      // Every role may read the list. Only the instance gives a reason.
      if (error?.error === "forbidden" && !signal.aborted) denied();
      if (!data) throw new Error("Blocks unavailable");
      return { ...data, asked };
    },
  });
  const retryNow = useLive({
    queryKey,
    read: async () => !(await list.refetch({ cancelRefetch: false })).isError,
    ask: async (after, wait, leaving) => {
      const { response, data, error } = await client.POST(
        "/api/workspaces/{workspace_id}/blocks/changes",
        {
          ...privateRequest,
          // The instance answers within 8 seconds. After sleep it never may.
          signal: AbortSignal.any([leaving, AbortSignal.timeout(14000)]),
          params: { path: { workspace_id } },
          body: { workspace: context, after, wait },
        },
      );
      if (!leaving.aborted && response.status === 401) signedOut();
      if (!leaving.aborted && error?.error === "forbidden") denied();
      if (error?.error === "history_unavailable") return "refused";
      if (!data) throw new Error("Changes unavailable");
      return data;
    },
    removed: (id) => confirm(id, null),
  });
  function refresh() {
    void list.refetch();
    retryNow();
  }
  function confirm(id: string, block: Block | null) {
    setConfirmed((all) => {
      const known = all[id];
      // A retry answers with what it did at the time, which may be old news.
      const old = known === null || (known && block && known.version >= block.version);
      return old ? all : { ...all, [id]: block };
    });
  }
  async function settle(
    request: Promise<{ data?: Change; error?: { error?: Problem }; response: Response }>,
    target?: string,
  ): Promise<Change | Problem> {
    let problem: Problem;
    try {
      const { data, error, response } = await request;
      if (data) {
        if ("removed" in data) confirm(data.removed, null);
        else confirm(data.block.block_id, data.block);
        // Replaces any read that began before the change.
        refresh();
        return data;
      }
      // A proxy can answer for a request the instance went on to finish. Only
      // the instance gives a reason.
      problem = (response.status < 500 && error?.error) || "unknown";
    } catch {
      problem = "unknown";
    }
    if (problem === "block_unavailable" && target) confirm(target, null);
    if (problem === "unauthorized") signedOut();
    else if (problem === "forbidden") recheck();
    // The list says what is saved now. A conflict needs it before anyone can decide.
    else if (problem === "block_changed") await list.refetch();
    else if (problem !== "invalid_name" && problem !== "invalid_destination") void list.refetch();
    return problem;
  }
  const options = () => ({
    ...privateRequest,
    signal: AbortSignal.timeout(15000),
    params: { path: { workspace_id } },
  });
  const blocks = list.data && shown(list.data, confirmed);
  return {
    context,
    blocks,
    /** Whether there is no such block. A list that could not be read again may lack a new one. */
    gone: (id: string) =>
      confirmed[id] === null ||
      (!!blocks && !list.isError && !blocks.some((b) => b.block_id === id)),
    /** Whether someone removed it, which is certain and for good. */
    removed: (id: string) => confirmed[id] === null,
    failed: list.isError,
    checking: list.isFetching,
    refresh,
    add: (body: components["schemas"]["AddBlock"]) =>
      settle(client.POST("/api/workspaces/{workspace_id}/blocks/add", { ...options(), body })),
    edit: (body: components["schemas"]["EditBlock"]) =>
      settle(
        client.POST("/api/workspaces/{workspace_id}/blocks/edit", { ...options(), body }),
        body.block_id,
      ),
    remove: (body: components["schemas"]["RemoveBlock"]) =>
      settle(
        client.POST("/api/workspaces/{workspace_id}/blocks/remove", { ...options(), body }),
        body.block_id,
      ),
  };
}
export type WorkspaceBlocks = ReturnType<typeof useBlocks>;

/**
 * Send one change a person asked for. While its outcome is unknown, trying again
 * repeats the same operation, whatever has changed on screen since. Authority is
 * checked before anything else, so a retry refused for lack of it says nothing
 * about the attempt before. Any other refusal means that nothing was saved.
 */
export function useOperation<Body>(
  send: (body: Body) => Promise<Change | Problem>,
  setPending: (pending: boolean) => void,
) {
  const unanswered = useRef<Body>(undefined);
  const [problem, setProblem] = useState<Problem>();
  return {
    problem,
    run: async (prepare: () => Body) => {
      const retry = unanswered.current !== undefined;
      const body = (unanswered.current ??= prepare());
      setPending(true);
      setProblem(undefined);
      let outcome = await send(body);
      if (retry && (outcome === "unauthorized" || outcome === "forbidden")) outcome = "unknown";
      setPending(false);
      if (outcome !== "unknown") unanswered.current = undefined;
      if (typeof outcome === "string") setProblem(outcome);
      return outcome;
    },
  };
}

/** Give the keyboard to `container` when the control that had it goes away. */
export function useHeldFocus(container: RefObject<HTMLElement | null>) {
  const last = useRef<Element>(null);
  useLayoutEffect(() => {
    if (last.current?.isConnected === false && document.activeElement === document.body)
      container.current?.focus();
  });
  return (event: FocusEvent) => {
    // Open menus are inside only for React. They return the keyboard themselves.
    if (event.currentTarget.contains(event.target)) last.current = event.target;
  };
}

export function BlockMark({
  block: { name, paint, glyph },
  className,
}: {
  block: Pick<Block, "name" | "paint" | "glyph">;
  className?: string;
}) {
  const Icon = glyph && glyphs[glyph].icon;
  return (
    <span
      aria-hidden
      data-c={paint}
      className={cn(
        "tile grid size-4 shrink-0 place-items-center rounded-xs text-[9px] leading-none font-semibold uppercase [&_svg]:size-2.5",
        className,
      )}
    >
      {Icon ? <Icon /> : Array.from(name.trim())[0]}
    </span>
  );
}

export function OpensOutside({ className }: { className?: string }) {
  return <ArrowUpRight aria-hidden className={cn("size-3.5 shrink-0", className)} />;
}

/** The host a block leads to, which tells apart blocks with the same name. */
export function hostOf({ destination }: Block) {
  return URL.parse(destination)?.host ?? destination;
}

/** How a place is named in a tab and in the phone's list of tabs. */
export function placeLook(
  place: Place,
  blocks: Block[] | undefined,
): { title: string; icon: ReactNode } {
  const id = blockIn(place);
  if (!id) {
    const { title, icon: Icon } = places[place as keyof typeof places];
    return { title, icon: <Icon aria-hidden /> };
  }
  const block = blocks?.find((b) => b.block_id === id);
  if (block) return { title: block.name, icon: <BlockMark block={block} /> };
  return {
    title: blocks ? "Unavailable block" : "Block",
    icon: <span aria-hidden className="size-4 shrink-0 rounded-xs bg-(--wash-press)" />,
  };
}

export function Centred({ children, ...props }: { children: ReactNode; role?: "alert" }) {
  return (
    <div className="flex min-h-0 flex-1 overflow-y-auto">
      <div
        {...props}
        className="m-auto flex w-full max-w-sm flex-col items-center gap-5 px-6 pt-10 pb-[14vh] text-center"
      >
        {children}
      </div>
    </div>
  );
}

/** Where a block leads. Only the person choosing Open goes there. */
export function BlockPage({
  id,
  list,
  home,
  edit,
  remove,
}: {
  id: string;
  list: WorkspaceBlocks;
  home: () => void;
  /** Missing for people who cannot change blocks. */
  edit: (() => void) | undefined;
  remove: (() => void) | undefined;
}) {
  const desktop = useDesktop();
  const block = list.blocks?.find((b) => b.block_id === id);
  const retry = (
    <Button
      variant="outline"
      className="max-sm:h-11"
      disabled={list.checking}
      focusableWhenDisabled
      onClick={list.refresh}
    >
      Retry
    </Button>
  );
  if (!block) {
    if (list.failed && !list.gone(id))
      return (
        <Centred role="alert">
          <p>Could not load this block. Check your connection and try again.</p>
          {retry}
        </Centred>
      );
    if (!list.blocks && !list.gone(id))
      return (
        <Centred>
          <p role="status" className="sr-only">
            Loading this block…
          </p>
          <span aria-hidden className="skeleton size-14 rounded-2xl" />
          <span aria-hidden className="skeleton h-4 w-32 rounded-xs" />
          <span aria-hidden className="skeleton h-9 w-36 rounded-lg" />
        </Centred>
      );
    return (
      <Centred role="alert">
        <div className="flex flex-col gap-1.5">
          <h2 className="type-title text-lg">Block unavailable</h2>
          <p className="text-pretty text-text-2">
            This workspace has no block at this address. It may have been removed, or belong to
            another workspace.
          </p>
        </div>
        <Button variant="outline" className="max-sm:h-11" onClick={home}>
          Go Home
        </Button>
      </Centred>
    );
  }
  return (
    <Centred>
      <BlockMark block={block} className="size-14 rounded-2xl text-xl [&_svg]:size-6" />
      <div className="flex max-w-full flex-col gap-1.5">
        <h2 className="type-title text-lg wrap-anywhere">{block.name}</h2>
        <p className="font-mono text-xs text-text-2 wrap-anywhere">{block.destination}</p>
      </div>
      <OutsideLink
        key={block.destination}
        href={block.destination}
        className={cn(buttonVariants({ size: "lg" }), "max-w-full max-sm:h-11")}
      >
        <span className="truncate">Open {block.name}</span>
        <OpensOutside />
      </OutsideLink>
      <p className="text-xs text-pretty text-text-2">
        Opens {desktop ? "in your browser" : "in a new tab"}, outside Snowblocks. Check the address
        and the account you use there.
      </p>
      {edit && remove && (
        <div className="flex gap-1">
          <Button variant="ghost" className="max-sm:h-11" onClick={edit}>
            <Pencil aria-hidden />
            Edit
          </Button>
          <Button variant="ghost" className="max-sm:h-11" onClick={remove}>
            <Trash2 aria-hidden />
            Remove
          </Button>
        </div>
      )}
      {list.failed && (
        <div role="alert" className="flex flex-col items-center gap-3">
          <p className="text-pretty">
            Could not check this workspace’s blocks. This address may be out of date.
          </p>
          {retry}
        </div>
      )}
    </Centred>
  );
}
