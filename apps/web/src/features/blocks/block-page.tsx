import { Pencil, Trash2 } from "lucide-react";
import { useId, type ReactNode } from "react";

import { Centred } from "@/components/centred";
import { OutsideLink } from "@/components/outside";
import { Button, buttonVariants } from "@/components/ui/button";
import { useDesktop } from "@/lib/desktop";
import { cn } from "@/lib/utils";
import { BlockMark, OpensOutside } from "./block-mark";
import { progressNames } from "./catalog";
import type { WorkspaceBlocks } from "./use-blocks";

/** Where a block leads. Only the person choosing Open goes there. */
export function BlockPage({
  id,
  list,
  home,
  move,
  edit,
  remove,
}: {
  id: string;
  list: WorkspaceBlocks;
  home: () => void;
  /** The menu that moves it in the rail. Everyone arranges their own. */
  move: ReactNode;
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
      <div className="flex gap-1">
        {move}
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
