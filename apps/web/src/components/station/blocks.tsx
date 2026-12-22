import type { SnowblocksApiClient, components } from "@snowblocks/api-client";
import { skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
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
import { cn } from "@/lib/utils";
import { newest, useLive, type Snapshot } from "./live";
import { blockIn, type Place } from "./navigation";
import {
  confirm,
  enqueue,
  fits,
  noWork,
  proven,
  refuse,
  saved,
  shown,
  workKey,
  type Block,
  type Change,
  type Details,
  type Edit,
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

/** How long an edit takes before the page says that it is still being saved. */
const SLOW = 300;
type Reply = { data?: Change; error?: { error?: Problem }; response: Response };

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
    applied: (changes) => changes.forEach(settle),
  });
  function refresh() {
    void list.refetch();
    retryNow();
  }
  const now = () => cache.getQueryData<Work>(ownKey) ?? noWork;
  /** Late answers change nothing once this work was dropped with the access to it. */
  const update = (change: (work: Work) => Work) =>
    cache.setQueryData<Work>(ownKey, (known) => known && change(known));
  const patch = (id: string, changes: Partial<Edit>) =>
    update((all) => ({
      ...all,
      edits: all.edits.map((e) => (e.id === id ? { ...e, ...changes } : e)),
    }));

  /** An operation is known to be saved. The next edit to the same block can go. */
  function settle(change: Change) {
    const position = cache.getQueryData<Snapshot>(queryKey)?.position ?? 0;
    const own = now().edits.find((e) => e.id === change.operation_id);
    update((all) => confirm(all, change, position));
    if (own) next(own.block_id);
  }
  function gone(id: string) {
    update((all) => ({ ...all, confirmed: { ...all.confirmed, [id]: null } }));
  }
  /** Send one change. The feed brings what it did, so nothing is read again for it. */
  async function send(request: Promise<Reply>): Promise<Change | Problem> {
    try {
      const { data, error, response } = await request;
      if (data) {
        settle(data);
        // The instance can be reached again, if it could not before.
        retryNow();
        return data;
      }
      if (response.status === 401) signedOut();
      if (error?.error === "forbidden") recheck();
      // A proxy can answer for a request the instance went on to finish. Only
      // the instance gives a reason.
      return (response.status < 500 && error?.error) || "unknown";
    } catch {
      return "unknown";
    }
  }
  /** Learn what is saved now, because nobody can decide without it. */
  const reread = () => cache.refetchQueries({ queryKey, exact: true });

  function next(block_id: string) {
    const edit = now().edits.find((e) => e.block_id === block_id && e.state !== "refused");
    if (edit?.state === "waiting") void start(edit);
  }
  async function start(edit: Edit) {
    const { id, block_id } = edit;
    const known = cache.getQueryData<Snapshot>(queryKey);
    const block = saved(known ?? { position: 0, blocks: [] }, now()).find(
      (b) => b.block_id === block_id,
    );
    // The edits before this one changed the block too. Compare with what they left
    // and not with the version they started from, but never pass over anyone else.
    if (block ? fits(edit, block) : !known) {
      patch(id, { state: "sending", ...(block && { version: block.version }) });
      return attempt(id);
    }
    update((all) => refuse(all, id, block ? "block_changed" : "block_unavailable"));
    next(block_id);
  }
  async function attempt(id: string) {
    const edit = now().edits.find((e) => e.id === id);
    if (!edit) return;
    const { block_id, version, set, retried } = edit;
    const slow = setTimeout(() => patch(id, { slow: true }), SLOW);
    const outcome = await send(
      client.POST("/api/workspaces/{workspace_id}/blocks/edit", {
        ...options(),
        body: { workspace: context, operation_id: id, block_id, version, set },
      }),
    );
    clearTimeout(slow);
    // Saved, or the feed said so before this answer came.
    if (typeof outcome !== "string" || !now().edits.some((e) => e.id === id)) return;
    // Authority is checked before anything else, so a retry refused for lack of it
    // says nothing about the attempt before.
    const refusedRetry = retried && (outcome === "unauthorized" || outcome === "forbidden");
    if (outcome === "unknown" || refusedRetry) {
      patch(id, { state: "unknown" });
      // The feed may already have the answer.
      return retryNow();
    }
    update((all) => refuse(all, id, outcome));
    if (outcome === "block_unavailable") gone(block_id);
    if (outcome === "block_changed") await reread();
    next(block_id);
  }
  const options = () => ({
    ...privateRequest,
    signal: AbortSignal.timeout(15000),
    params: { path: { workspace_id } },
  });
  const { data } = list;
  const [blocks, edits, done] = useMemo(() => {
    if (!data) return [undefined, work.edits, []];
    const now = saved(data, work);
    const done = work.edits.filter((e) => proven(e, now));
    const edits = done.length ? work.edits.filter((e) => !done.includes(e)) : work.edits;
    return [shown(now, edits), edits, done];
  }, [data, work]);
  const finish = useEffectEvent(() => {
    update((all) => ({ ...all, edits: all.edits.filter((e) => !done.some((d) => d.id === e.id)) }));
    for (const { block_id } of done) next(block_id);
  });
  useLayoutEffect(() => {
    if (done.length) finish();
  }, [done]);

  async function simple(request: Promise<Reply>, block_id?: string) {
    const outcome = await send(request);
    if (outcome === "block_unavailable" && block_id) gone(block_id);
    if (outcome === "block_changed") await reread();
    if (outcome === "unknown") retryNow();
    return outcome;
  }
  return {
    context,
    blocks,
    /** Edits that are not known to be saved, oldest first. */
    edits,
    /** Whether there is no such block. A list that could not be read again may lack a new one. */
    gone: (id: string) =>
      work.confirmed[id] === null ||
      (!!blocks && !list.isError && !blocks.some((b) => b.block_id === id)),
    /** Whether someone removed it, which is certain and for good. */
    removed: (id: string) => work.confirmed[id] === null,
    failed: list.isError,
    checking: list.isFetching,
    refresh,
    add: (body: components["schemas"]["AddBlock"]) =>
      simple(client.POST("/api/workspaces/{workspace_id}/blocks/add", { ...options(), body })),
    /**
     * Change some fields of a block, on every screen at once. Returns the name of
     * the edit, which stays in `edits` until it is saved or given up.
     */
    edit(before: Block, set: Partial<Details>, saw: Partial<Details>, replaces?: string) {
      const id = crypto.randomUUID();
      const { block_id, version } = before;
      const edit: Edit = { id, block_id, before, version, set, saw, state: "waiting" };
      update((all) => enqueue(all, edit, replaces));
      next(block_id);
      return id;
    },
    /** Repeat an edit whose outcome is unknown. It is saved once at most. */
    retry(id: string) {
      patch(id, { state: "sending", retried: true });
      void attempt(id);
    },
    /** Give up an edit that was refused, or stop asking about one. */
    discard(id: string) {
      const edit = now().edits.find((e) => e.id === id);
      update((all) => ({ ...all, edits: all.edits.filter((e) => e.id !== id) }));
      if (edit) next(edit.block_id);
    },
    remove: (body: components["schemas"]["RemoveBlock"]) =>
      simple(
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
  const help = useId();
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
