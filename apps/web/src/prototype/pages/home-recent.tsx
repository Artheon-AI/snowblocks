// PROTOTYPE ONLY. Home variation "recent" ("Recents"): Notion-style jump-back-in workspace home
// with featured recent cards, earlier history, pinned shortcuts and urgent Inbox items.
import { ArrowRight, Pin } from "lucide-react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import { go, useBlocks, useInbox, usePinned } from "../nav";
import { BlockIcon } from "../shared/identity";
import { useProto } from "../state";
import { RECENTS, type Recent } from "./home-data";
import {
  BlockDirectory,
  HomeCanvas,
  jump,
  Lead,
  NeedsYouStrip,
  QuietWorkspaceFallback,
  RowButton,
  SectionHead,
} from "./home-parts";

export default function HomeRecent() {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const pinned = usePinned();
  const { needsYou } = useInbox();

  const installed = new Set(blocks.map((block) => block.id));
  const blockById = new Map(blocks.map((block) => [block.id, block]));
  const recents = (RECENTS[ws] ?? []).filter((item) => installed.has(item.block));

  const featured = recents.slice(0, 4);
  const earlier = recents.slice(4);
  const externalBlocks = blocks.filter((block) => block.kind === "external");
  const hasContent = recents.length > 0 || pinned.length > 0 || needsYou.length > 0;

  return (
    <HomeCanvas maxWidth="max-w-[74rem]">
      <Lead />

      {!hasContent ? (
        <QuietWorkspaceFallback
          blocks={blocks}
          reason={
            blocks.every((block) => block.kind === "external")
              ? "Snowblocks does not track which pages you visited inside external apps. Open any of your connected tools below."
              : "Pages and records you open in this workspace will show up here so you can pick up where you left off."
          }
        />
      ) : (
        <div className="flex flex-col gap-8">
          {featured.length > 0 && (
            <section className="flex flex-col gap-3">
              <SectionHead title="Jump back in" count={recents.length} />
              <ul
                className={cn(
                  "grid gap-3",
                  featured.length === 1
                    ? "max-w-[22rem] grid-cols-1"
                    : featured.length === 2
                      ? "grid-cols-1 @md:grid-cols-2"
                      : featured.length === 3
                        ? "grid-cols-1 @md:grid-cols-3"
                        : "grid-cols-1 @md:grid-cols-2 @4xl:grid-cols-4",
                )}
              >
                {featured.map((item) => (
                  <li key={`${item.block}-${item.title}`} className="flex">
                    <RecentCard item={item} block={blockById.get(item.block)} />
                  </li>
                ))}
              </ul>
            </section>
          )}

          <div
            className={cn(
              "grid gap-x-10 gap-y-8",
              pinned.length > 0 || needsYou.length > 0
                ? "grid-cols-1 @4xl:grid-cols-[minmax(0,1fr)_22rem]"
                : "grid-cols-1",
            )}
          >
            <div className="flex min-w-0 flex-col gap-8">
              {earlier.length > 0 && (
                <section className="flex flex-col gap-1.5">
                  <SectionHead title="Earlier" count={earlier.length} />
                  <ul className="flex flex-col">
                    {earlier.map((item) => {
                      const block = blockById.get(item.block);
                      return (
                        <li key={`${item.block}-${item.title}`}>
                          <RowButton onClick={() => jump(item.jump)} className="items-center">
                            {block && <BlockIcon block={block} variant="tile" size="sm" />}
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span className="truncate text-[13px] font-medium">{item.title}</span>
                              <span className="truncate text-xs text-muted-foreground">
                                {item.where} · {item.note}
                              </span>
                            </span>
                            <time className="shrink-0 text-xs text-muted-foreground tabular-nums">
                              {item.when}
                            </time>
                          </RowButton>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              )}

              <NeedsYouStrip limit={3} />
            </div>

            {pinned.length > 0 && (
              <aside className="flex flex-col gap-6">
                <section className="flex flex-col gap-2">
                  <SectionHead title="Pinned" count={pinned.length} />
                  <ul className="flex flex-col">
                    {pinned.map((pin) => {
                      const block = blockById.get(pin.block);
                      return (
                        <li key={`${pin.at}-${pin.label}`}>
                          <RowButton
                            onClick={() => go(pin.at, { peek: pin.peek ?? null })}
                            className="items-center py-2"
                          >
                            {block && <BlockIcon block={block} variant="tile" size="sm" />}
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                              <span className="truncate text-[13px] font-medium">{pin.label}</span>
                              {block && (
                                <span className="truncate text-xs text-muted-foreground">
                                  {block.name}
                                </span>
                              )}
                            </span>
                            <Pin
                              className="size-3.5 shrink-0 text-muted-foreground/70"
                              aria-hidden
                            />
                          </RowButton>
                        </li>
                      );
                    })}
                  </ul>
                </section>
              </aside>
            )}
          </div>

          {externalBlocks.length > 0 && (
            <BlockDirectory blocks={externalBlocks} title="Connected apps" />
          )}
        </div>
      )}
    </HomeCanvas>
  );
}

function RecentCard({ item, block }: { item: Recent; block: Block | undefined }) {
  return (
    <button
      type="button"
      onClick={() => jump(item.jump)}
      className="group flex w-full flex-col justify-between gap-4 rounded-xl bg-card p-4 text-left text-card-foreground ring-1 ring-foreground/10 outline-none hover:bg-muted/40 focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-center justify-between gap-2">
        {block ? <BlockIcon block={block} variant="tile" size="sm" /> : <span />}
        <time className="text-xs text-muted-foreground tabular-nums">{item.when}</time>
      </div>

      <div className="flex flex-col gap-1">
        <span className="line-clamp-2 text-[13px] leading-snug font-medium">{item.title}</span>
        <span className="truncate text-xs text-muted-foreground">{item.where}</span>
      </div>

      <div className="flex items-center justify-between gap-2 border-t pt-2.5 text-xs text-muted-foreground">
        <span className="truncate">{item.note}</span>
        <ArrowRight
          className="size-3.5 shrink-0 opacity-60 transition-opacity group-hover:opacity-100"
          aria-hidden
        />
      </div>
    </button>
  );
}
