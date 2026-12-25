import { CirclePlus, Pencil, Share2, Trash2 } from "lucide-react";
import { useId } from "react";

import { Centred } from "@/components/centred";
import { OutsideLink } from "@/components/outside";
import { Button, buttonVariants } from "@/components/ui/button";
import { useDesktop } from "@/lib/desktop";
import { useNarrow } from "@/lib/narrow";
import { cn } from "@/lib/utils";
import { BlockMark, OpensOutside } from "./block-mark";
import { progressNames } from "./catalog";
import type { WorkspaceBlocks } from "./use-blocks";

const card = "surface-card relative flex w-full flex-col gap-5 rounded-2xl p-5 text-left";
const tool = {
  variant: "outline",
  size: "lg",
  className: "w-(--ctl-lg) px-0 text-icon hover:text-foreground max-sm:size-11",
} as const;

/** Where a block leads. Only the person choosing Open goes there. */
export function BlockPage({
  id,
  list,
  home,
  back,
  edit,
  share,
  remove,
}: {
  id: string;
  list: WorkspaceBlocks;
  home: () => void;
  /** Put it back on this person's rail. */
  back: () => void;
  /** Missing for people who cannot change this block. */
  edit: (() => void) | undefined;
  /** Missing unless it is theirs and they may give it to everyone. */
  share: (() => void) | undefined;
  remove: (() => void) | undefined;
}) {
  const desktop = useDesktop();
  // At the top of a phone it is the title already.
  const Name = useNarrow() ? "p" : "h2";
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
          <div aria-hidden className={card}>
            <div className="flex items-center gap-3">
              <span className="skeleton size-11 rounded-xl" />
              <span className="skeleton h-4 w-32 rounded-xs" />
            </div>
            <span className="skeleton h-11 rounded-lg sm:h-(--ctl-lg)" />
          </div>
        </Centred>
      );
    return (
      <Centred role="alert">
        <div className="flex flex-col gap-1.5">
          <h2 className="type-title text-lg">Block unavailable</h2>
          <p className="text-pretty text-text-2">
            It may have been removed, or be in another workspace.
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
      <div className={card}>
        <div className="flex items-center gap-3">
          <BlockMark
            block={block}
            className="size-11 rounded-xl text-lg [--plate-zoom:1] [&_svg]:size-5"
          />
          <div className="relative min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <Name className="type-title min-w-0 text-base wrap-anywhere">{block.name}</Name>
              {block.personal && (
                <span className="shrink-0 rounded-md bg-(--wash-on) px-1.5 py-0.5 text-xs text-text-2">
                  Personal
                </span>
              )}
            </div>
            <p className="font-mono text-xs text-text-2 wrap-anywhere">{block.destination}</p>
            {block.progress && (
              // In the gap below, so that nothing moves when it comes and goes.
              <p className="absolute inset-x-0 top-full text-xs leading-5 text-text-2">
                {progressNames[block.progress]}
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-wrap gap-2 *:[[role=alert]]:order-last *:[[role=alert]]:basis-full">
          <OutsideLink
            key={block.destination}
            href={block.unsavedAddress ? undefined : block.destination}
            aria-describedby={help}
            className={cn(buttonVariants({ size: "lg" }), "w-0 flex-1 max-sm:h-11")}
          >
            <span className="truncate">Open {block.name}</span>
            <OpensOutside />
          </OutsideLink>
          {edit && remove && (
            <>
              <Button {...tool} aria-label="Edit" title="Edit" onClick={() => edit()}>
                <Pencil aria-hidden />
              </Button>
              <Button
                {...tool}
                aria-label={block.personal ? "Remove" : "Remove from workspace"}
                title={block.personal ? "Remove" : "Remove from workspace"}
                onClick={() => remove()}
              >
                <Trash2 aria-hidden />
              </Button>
            </>
          )}
        </div>
        {/* Below the card, so that nothing moves when it comes and goes. */}
        <div className="absolute inset-x-0 top-full flex flex-col items-center gap-2 pt-2">
          {/* The button has a sign for where it opens. */}
          {block.unsavedAddress ? (
            <p id={help} className="text-center text-xs text-text-2">
              You can open it once the new address is saved.
            </p>
          ) : (
            <p id={help} className="sr-only">
              Opens {desktop ? "in your browser" : "in a new tab"}.
            </p>
          )}
          {list.rail?.off.includes(id) && (
            <Button variant="ghost" className="text-text-2 max-sm:h-11" onClick={back}>
              <CirclePlus aria-hidden />
              Put back on my rail
            </Button>
          )}
          {share && (
            <Button variant="ghost" className="text-text-2 max-sm:h-11" onClick={() => share()}>
              <Share2 aria-hidden />
              Share with everyone
            </Button>
          )}
        </div>
      </div>
    </Centred>
  );
}
