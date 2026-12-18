// PROTOTYPE ONLY. The place of an external block, reached by a link or a tab. External blocks
// always open outside Snowblocks, so this page only says where the app lives, how it is
// connected, and what Snowblocks shows from it.
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import { openBlock, openSettings, useDevice } from "../nav";
import { PageHeader } from "../shared/content";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { Button } from "../ui/button";
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from "../ui/empty";

const STATUS = {
  connected: { label: "Connected", dot: "bg-success" },
  expired: { label: "Expired", dot: "bg-warning" },
  "not-connected": { label: "Not connected", dot: "bg-muted-foreground/40" },
} as const;

export default function ExternalPage({ block }: { block: Block }) {
  const device = useDevice();
  const app = block.external;
  const where =
    device === "phone"
      ? app?.phoneApp
        ? `in the ${block.name} app`
        : "in your phone's browser"
      : "in your browser";
  return (
    <>
      <PageHeader title={block.name} icon={<BlockIcon block={block} />} />
      <div className="flex min-h-0 flex-1 overflow-y-auto">
        <Empty className="py-12">
          <EmptyHeader>
            <EmptyMedia>
              <BlockIcon block={block} variant="tile" size="lg" />
            </EmptyMedia>
            <EmptyTitle className="text-base">{block.name}</EmptyTitle>
            <EmptyDescription>
              {block.about} This is an external block: it opens outside Snowblocks, {where}.
            </EmptyDescription>
          </EmptyHeader>
          {app && (
            <EmptyContent className="max-w-xs gap-5">
              <dl className="w-full divide-y rounded-xl border text-left text-[13px]">
                <Fact label="Host">{app.host}</Fact>
                <Fact label="Account">{app.account}</Fact>
                <Fact label="Connection">
                  <span className="flex items-center gap-2">
                    <span
                      className={cn("size-1.5 shrink-0 rounded-full", STATUS[app.status].dot)}
                      aria-hidden
                    />
                    {STATUS[app.status].label}
                    {app.status !== "connected" && (
                      <Button
                        variant="outline"
                        size="xs"
                        className="ml-1"
                        onClick={() => openSettings("workspace/connections")}
                      >
                        {app.status === "expired" ? "Reconnect" : "Connect"}
                      </Button>
                    )}
                  </span>
                </Fact>
              </dl>
              <Button onClick={() => openBlock(block)}>
                Open {block.name}
                <OpensOutside className="text-current" />
              </Button>
              <p className="text-xs/relaxed text-muted-foreground">{shows(app)}</p>
            </EmptyContent>
          )}
        </Empty>
      </div>
    </>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-h-10 items-center gap-3 px-3.5 py-2">
      <dt className="w-20 shrink-0 text-muted-foreground">{label}</dt>
      <dd className="flex min-w-0 flex-1 items-center truncate">{children}</dd>
    </div>
  );
}

/** What Snowblocks itself shows from the app, in the words the Home cards use. */
function shows(app: NonNullable<Block["external"]>): string {
  if (!app.suppliesData) return "A link to the app. Nothing from it is shown in Snowblocks.";
  if (app.status === "connected") return "Its records show up in search and on linked records.";
  if (app.status === "expired") {
    return "Reconnect and its records show up again in search and on linked records.";
  }
  return "Connect it and its records show up in search and on linked records.";
}
