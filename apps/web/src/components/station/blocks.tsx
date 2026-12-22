import { Menu } from "@base-ui/react/menu";
import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { notifyManager, skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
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
  Move,
  Pencil,
  Phone,
  ShoppingCart,
  Trash2,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import {
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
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
import { useWhileShown } from "@/lib/while-shown";
import { cn } from "@/lib/utils";
import { FolderSubmenu, MenuSurface, MoveItems, type Arrange } from "./arrange";
import { folderOf, shownLayout } from "./layout";
import { newest, Struggling, useLive, type Point, type Snapshot } from "./live";
import { useKeeping, type Reopened } from "./reopen";
import { blockIn, type Place } from "./navigation";
import {
  noWork,
  relied,
  saved,
  savedLayout,
  shown,
  workKey,
  workQueue,
  type Block,
  type Change,
  type Problem,
  type Shown,
  type Work,
} from "./pending";
import { places } from "./places";

export type Glyph = components["schemas"]["Glyph"];
export type Paint = components["schemas"]["Paint"];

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

type Reply = { data?: Change; error?: { error?: Problem }; response: Response };

export function useBlocks({
  client,
  actor,
  workspace,
  device,
  ...access
}: {
  client: SnowblocksApiClient;
  actor: components["schemas"]["AccountContext"];
  workspace: components["schemas"]["Workspace"];
  /** What this device kept of the workspace, and may keep. */
  device: RefObject<Reopened>;
  /** The session ended. */
  signedOut: () => void;
  /** This person's own access may have changed. */
  recheck: () => void;
  /** This membership ended. */
  denied: () => void;
  /** The instance answered this membership, also after it could not be reached. */
  reached: () => void;
}) {
  // An answer can arrive after this page is gone. It then says nothing about the
  // account or the membership that is on screen now.
  const whileShown = useWhileShown();
  const signedOut = () => whileShown(access.signedOut);
  const recheck = () => whileShown(access.recheck);
  const denied = () => whileShown(access.denied);
  const reached = () => whileShown(access.reached);
  const { workspace_id, membership_id, role } = workspace;
  const context = { actor, workspace_id, membership_id };
  const cache = useQueryClient();
  const queryKey = ["blocks", context];
  const ownKey = workKey(context);
  const { data: work = noWork } = useQuery<Work>({
    queryKey: ownKey,
    queryFn: skipToken,
    initialData: noWork,
    staleTime: Infinity,
    gcTime: Infinity,
    structuralSharing: false,
  });
  /** Who is here, as this page last heard, see `BlockChanges.people`. */
  const people = useRef<string>(undefined);
  /** Read the lists of people again when one of them changed. */
  function heardOf(now: string) {
    if (people.current === now) return;
    people.current = now;
    recheck();
    for (const list of ["members", "invitations"])
      void cache.invalidateQueries({ queryKey: [list] });
  }
  const list = useQuery({
    queryKey,
    gcTime: 0,
    networkMode: "always",
    // `useLive` asks what changed when someone returns.
    refetchOnWindowFocus: false,
    // The instance has just confirmed what it starts with, if it starts with anything.
    initialData: () => device.current.first,
    refetchOnMount: false,
    structuralSharing: newest,
    queryFn: async ({ signal }): Promise<Snapshot> => {
      const { seen, answered } = queue.asking();
      const { response, data, error } = await client.POST("/api/workspaces/{workspace_id}/blocks", {
        ...privateRequest,
        signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
        params: { path: { workspace_id } },
        body: { workspace: context, seen },
      });
      if (signal.aborted) throw signal.reason;
      if (response.status === 401) signedOut();
      // Every role may read the list. Only the instance gives a reason.
      if (error?.error === "forbidden") denied();
      if (!data) throw new Struggling();
      reached();
      const { people: here, ...read } = data;
      people.current ??= here;
      // Nobody sees one of them without the other.
      notifyManager.batch(() => {
        if (data.restored) cache.setQueryData<Snapshot>(queryKey, read);
        answered(data);
      });
      if (data.restored) {
        // No window may keep what is gone.
        device.current.keeper?.renew();
        // So are names, roles and members. They are read elsewhere.
        recheck();
        for (const people of ["members", "invitations"])
          void cache.invalidateQueries({ queryKey: [people] });
      }
      return { ...read, restored: false };
    },
  });
  const { behind, retry: retryNow } = useLive({
    queryKey,
    read: async () => {
      const { isError, error } = await list.refetch({ cancelRefetch: false });
      if (isError) throw error;
    },
    ask: async (after, wait, leaving) => {
      const before = queue.history();
      const { seen, answered } = queue.asking();
      const { response, data, error } = await client.POST(
        "/api/workspaces/{workspace_id}/blocks/changes",
        {
          ...privateRequest,
          signal: leaving,
          params: { path: { workspace_id } },
          body: { workspace: context, after, seen, wait, role, people: people.current ?? null },
        },
      );
      if (leaving.aborted) throw leaving.reason;
      if (response.status === 401) signedOut();
      if (error?.error === "forbidden") denied();
      // It is about a history that this page has left since.
      if (queue.history() !== before) return "again";
      if (error?.error === "history_unavailable") return "refused";
      if (!data) throw new Struggling();
      reached();
      if (data.role !== role) recheck();
      heardOf(data.people);
      const applied = () => {
        answered(data);
        data.changes.forEach(queue.applied);
      };
      return { ...data, applied };
    },
  });
  /** Send one change. The feed brings what it did, so nothing is read again for it. */
  async function send(request: () => Promise<Reply>): Promise<Change | Problem> {
    try {
      const { data, error, response } = await request();
      if (data) {
        // The instance can be reached again, if it could not before.
        reached();
        retryNow();
        return data;
      }
      if (response.status === 401) signedOut();
      if (error?.error === "forbidden") recheck();
      // A proxy can answer for a request the instance went on to finish. Only
      // the instance gives a reason.
      if (response.status < 500 && error?.error) return error.error;
    } catch {
      // Nobody answered.
    }
    // The feed may already have the answer.
    retryNow();
    return "unknown";
  }
  const options = () => ({
    ...privateRequest,
    signal: AbortSignal.timeout(15000),
    params: { path: { workspace_id } },
  });
  /** Nobody can decide about a refusal without what is saved now. Later changes bring the rest. */
  async function reread() {
    await cache.refetchQueries({ queryKey, exact: true });
    // Another read took its place, and is as good because it began later.
    while (cache.isFetching({ queryKey, exact: true }))
      await cache.refetchQueries({ queryKey, exact: true }, { cancelRefetch: false });
  }
  const queue = workQueue({
    work: () => cache.getQueryData<Work>(ownKey),
    // Late answers change nothing once this work was dropped with the access to it.
    update: (change) => cache.setQueryData<Work>(ownKey, (known) => known && change(known)),
    snapshot: () => cache.getQueryData<Snapshot>(queryKey),
    send: ({ id, block_id, version, seen, set }) =>
      send(() =>
        client.POST("/api/workspaces/{workspace_id}/blocks/edit", {
          ...options(),
          body: { workspace: context, operation_id: id, seen, block_id, version, set },
        }),
      ),
    arrange: ({ id, version, seen, layout }) =>
      send(() =>
        client.POST("/api/workspaces/{workspace_id}/layout", {
          ...options(),
          body: { workspace: context, operation_id: id, seen, version, layout: layout! },
        }),
      ),
    reread,
  });
  const { data } = list;
  const now = useMemo(() => data && saved(data, work), [data, work]);
  const blocks = useMemo(() => now && shown(now, work.edits), [now, work.edits]);
  // Fitted to the very blocks beside it, so that no view ever has one without the other.
  const rail = useMemo(
    () => data && now && shownLayout(savedLayout(data, work), work.rail, now),
    [data, now, work],
  );
  useKeeping(device, data, { membership_id, role });
  const { look } = queue;
  const onList = useEffectEvent(look);
  useLayoutEffect(() => {
    if (data) onList();
  }, [data]);

  type Asking = { operation_id: string; seen: Point[] };
  async function simple<Body extends Asking>(
    body: Body,
    request: (body: Body) => Promise<Reply>,
    block_id?: string,
  ) {
    const outcome = await queue.ask(body.operation_id, body.seen, (seen) =>
      send(() => request({ ...body, seen })),
    );
    if (outcome === "block_unavailable" && block_id) queue.gone(block_id);
    if (outcome === "block_changed" || outcome === "restored") await reread();
    return outcome;
  }
  const seen = useMemo(() => relied(work), [work]);
  // A page without a list keeps saying so while it tries again.
  const failed = data ? behind : list.errorUpdateCount > 0;
  return {
    context,
    /** What the blocks here rely on. A change made from them says so. */
    seen,
    /** The instance went back to an earlier state, and the person was not told yet. */
    restored: work.restored,
    /** What they had finished here that this undid. */
    undone: work.undone,
    noted: queue.noted,
    /** The blocks as every view shows them, with this person's unfinished edits. */
    blocks,
    /** The same blocks as they are known to be saved. */
    saved: now,
    /** How this person arranged them, with what they did last. Every block is there once. */
    rail,
    /** What they did to it that is not known to be saved, oldest first. */
    arranging: work.rail.acts,
    /** Arrange their own rail, try that again, or give it up. */
    arrange: queue.layouts,
    /** Edits that are not known to be saved, oldest first. */
    edits: work.edits,
    /** Whether there is no such block. A list that could not be read again may lack a new one. */
    gone: (id: string) =>
      work.confirmed[id] === null ||
      (!!blocks && !failed && !blocks.some((b) => b.block_id === id)),
    /** Whether someone removed it, which is certain and for good. */
    removed: (id: string) => work.confirmed[id] === null,
    failed,
    checking: list.isFetching,
    /** Try again now. */
    refresh: retryNow,
    add: (asked: components["schemas"]["AddBlock"]) =>
      simple(asked, (body) =>
        client.POST("/api/workspaces/{workspace_id}/blocks/add", { ...options(), body }),
      ),
    /**
     * Change some fields of a block, on every screen at once. The edit stays in
     * `edits` until it is saved or given up.
     */
    edit: queue.edit,
    /** Repeat an edit whose outcome is unknown. It is saved once at most. */
    retry: queue.retry,
    /** Give up an edit that was refused, or stop asking about one. */
    discard: queue.discard,
    remove: async (asked: components["schemas"]["RemoveBlock"]) => {
      const { block_id } = asked;
      const outcome = await simple(
        asked,
        (body) =>
          client.POST("/api/workspaces/{workspace_id}/blocks/remove", { ...options(), body }),
        block_id,
      );
      if (typeof outcome !== "string") queue.removed(block_id);
      return outcome;
    },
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

/** Says in words what a dashed tile shows. */
export const progressNames = { saving: "Saving…", unconfirmed: "Not confirmed" };

export function BlockMark({
  block: { name, paint, glyph, progress },
  className,
}: {
  block: Pick<Shown, "name" | "paint" | "glyph" | "progress">;
  className?: string;
}) {
  const Icon = glyph && glyphs[glyph].icon;
  return (
    <span
      aria-hidden
      data-c={paint}
      data-progress={progress}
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
  blocks: Shown[] | undefined,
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
    <div className="page-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="flex min-h-full">
        <div
          {...props}
          className="m-auto flex w-full max-w-sm flex-col items-center gap-5 px-6 pt-10 pb-[14vh] text-center"
        >
          {children}
        </div>
      </div>
    </div>
  );
}

/** Where a block leads. Only the person choosing Open goes there. */
export function BlockPage({
  id,
  list,
  home,
  arrange,
  edit,
  remove,
}: {
  id: string;
  list: WorkspaceBlocks;
  home: () => void;
  /** Everyone arranges their own rail. */
  arrange: Arrange;
  /** Missing for people who cannot change blocks. */
  edit: (() => void) | undefined;
  remove: (() => void) | undefined;
}) {
  const desktop = useDesktop();
  const help = useId();
  const block = list.blocks?.find((b) => b.block_id === id);
  const folder = folderOf(arrange.rail, id);
  const mover = useRef<HTMLButtonElement>(null);
  // The menu is gone by the time a window that it opened closes.
  const here: Arrange = {
    ...arrange,
    settings: (folder) => arrange.settings(folder, mover.current),
  };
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
      <div className="relative flex max-w-full flex-col gap-1.5">
        <h2 className="type-title text-lg wrap-anywhere">{block.name}</h2>
        <p className="font-mono text-xs text-text-2 wrap-anywhere">{block.destination}</p>
        {block.progress && (
          // In the gap below, so that nothing moves when it comes and goes.
          <p className="absolute inset-x-0 top-full text-xs leading-5 text-text-2">
            {progressNames[block.progress]}
          </p>
        )}
      </div>
      <OutsideLink
        key={block.destination}
        href={block.unsavedAddress ? undefined : block.destination}
        aria-describedby={help}
        className={cn(buttonVariants({ size: "lg" }), "max-w-full max-sm:h-11")}
      >
        <span className="truncate">Open {block.name}</span>
        <OpensOutside />
      </OutsideLink>
      {/* Both take the same room, so that nothing moves when the address is saved. */}
      <div id={help} className="grid text-xs text-pretty text-text-2 *:col-start-1 *:row-start-1">
        <p className={cn(block.unsavedAddress && "invisible")}>
          Opens {desktop ? "in your browser" : "in a new tab"}, outside Snowblocks. Check the
          address and the account you use there.
        </p>
        <p className={cn(!block.unsavedAddress && "invisible")}>
          This address is not saved yet. You can open it as soon as it is.
        </p>
      </div>
      <div className="flex gap-1">
        <Menu.Root>
          <Menu.Trigger ref={mover} render={<Button variant="ghost" className="max-sm:h-11" />}>
            <Move aria-hidden />
            Move
          </Menu.Trigger>
          <Menu.Portal>
            <Menu.Positioner sideOffset={4} collisionPadding={8}>
              <MenuSurface>
                <MoveItems id={id} arrange={here} />
                {folder && <FolderSubmenu folder={folder} arrange={here} />}
              </MenuSurface>
            </Menu.Positioner>
          </Menu.Portal>
        </Menu.Root>
        {edit && remove && (
          <>
            <Button variant="ghost" className="max-sm:h-11" onClick={edit}>
              <Pencil aria-hidden />
              Edit
            </Button>
            <Button variant="ghost" className="max-sm:h-11" onClick={remove}>
              <Trash2 aria-hidden />
              Remove
            </Button>
          </>
        )}
      </div>
    </Centred>
  );
}
