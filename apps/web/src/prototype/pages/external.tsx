// PROTOTYPE ONLY. The page of an external block. It always opens outside Snowblocks, so its page is
// one card: what it is, a button that opens it, and the ways to change it for whoever may. That is
// an Owner or Admin, or the member whose personal block it is.
import { FileInput, Pencil, Share2, Trash2 } from "lucide-react";
import { useId } from "react";

import { appOf } from "../apps";
import { openWindow } from "../blocks/crm/actions";
import type { Block } from "../data";
import {
  addressOf,
  everyoneHas,
  handOff,
  openOverlay,
  useBlocks,
  useDevice,
  useManages,
} from "../nav";
import { ShellHeader } from "../shared/content";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { useTweak } from "../tweaks";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";

export default function ExternalPage({ block }: { block: Block }) {
  const manages = useManages();
  const blocks = useBlocks();
  const desktop = useTweak("host") === "app";
  // At the top of a phone it is the title already.
  const Name = useDevice() === "phone" ? "p" : "h2";
  const help = useId();
  return (
    <>
      <ShellHeader title={block.name} />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="flex min-h-full">
          <div className="m-auto flex w-full max-w-sm flex-col items-center gap-5 px-6 pt-10 pb-[14vh]">
            <div className="surface-card flex w-full flex-col gap-5 rounded-2xl p-5">
              <div className="flex items-center gap-3">
                <BlockIcon block={block} variant="tile" size="lg" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Name className="type-title min-w-0 text-base wrap-anywhere">{block.name}</Name>
                    {block.personal && <Badge variant="secondary">Personal</Badge>}
                  </div>
                  <p className="font-mono text-xs wrap-anywhere text-text-2">{addressOf(block)}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <Button
                  size="lg"
                  aria-describedby={help}
                  className="w-0 flex-1"
                  onClick={() => handOff(block)}
                >
                  <span className="truncate">Open {block.name}</span>
                  <OpensOutside className="text-current" />
                </Button>
                {(manages || block.personal) && (
                  <>
                    <Button
                      variant="outline"
                      size="icon-lg"
                      aria-label="Edit"
                      title="Edit"
                      className="text-icon hover:text-foreground"
                      onClick={() => openOverlay(`edit-block:${block.id}`)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="outline"
                      size="icon-lg"
                      aria-label="Remove"
                      title="Remove"
                      className="text-icon hover:text-foreground"
                      onClick={() => openOverlay(`remove-block:${block.id}`)}
                    >
                      <Trash2 />
                    </Button>
                  </>
                )}
              </div>
              <p id={help} className="sr-only">
                Opens in {desktop ? "your browser" : "a new tab"}.
              </p>
            </div>
            {appOf(block.app)?.job === "crm" && blocks.some((one) => one.id === "crm") && (
              // Both can stay. Whoever wants to move, or to compare, brings a file over.
              <Button
                variant="ghost"
                className="text-text-2"
                onClick={() => openWindow("import", { kind: "company" })}
              >
                <FileInput data-icon="inline-start" />
                Import from {block.name} into CRM
              </Button>
            )}
            {block.personal && manages && !everyoneHas(block, blocks) && (
              <Button
                variant="ghost"
                className="text-text-2"
                onClick={() => openOverlay(`share-block:${block.id}`)}
              >
                <Share2 data-icon="inline-start" />
                Share with everyone
              </Button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
