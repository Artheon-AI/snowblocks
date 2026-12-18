// PROTOTYPE ONLY. Home variation "cards": one actionable status card per block, showing what is
// happening inside each block right now and the single next thing to do there — well beyond what
// the sidebar shows.
import { ArrowRight } from "lucide-react";

import { cn } from "@/lib/utils";

import { KIND_LABEL, type Block } from "../data";
import { go, openBlock, openSettings, useBlocks, useInbox } from "../nav";
import { BlockIcon, OpensOutside } from "../shared/identity";
import { useProto } from "../state";
import { Button } from "../ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../ui/card";
import { BLOCK_NOW, type BlockNow } from "./home-data";
import { CONNECTION_STATUS, HomeCanvas, jump, Lead, SectionHead } from "./home-parts";

export default function HomeCards() {
  const ws = useProto((s) => s.ws);
  const blocks = useBlocks();
  const nowByBlock = BLOCK_NOW[ws] ?? {};

  const nativeBlocks = blocks.filter((block) => block.kind !== "external");
  const externalBlocks = blocks.filter((block) => block.kind === "external");
  const singleBlock = blocks.length === 1;

  return (
    <HomeCanvas maxWidth="max-w-[78rem]">
      <Lead />

      {nativeBlocks.length > 0 && (
        <section className="flex flex-col gap-3">
          {externalBlocks.length > 0 && <SectionHead title="Blocks" count={nativeBlocks.length} />}
          <ul
            className={cn(
              "grid gap-3.5",
              singleBlock
                ? "max-w-[28rem] grid-cols-1"
                : "grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-3",
            )}
          >
            {nativeBlocks.map((block) => (
              <li key={block.id} className="flex">
                <NativeBlockCard block={block} now={nowByBlock[block.id]} />
              </li>
            ))}
          </ul>
        </section>
      )}

      {externalBlocks.length > 0 && (
        <section className="flex flex-col gap-3">
          <SectionHead
            title={nativeBlocks.length > 0 ? "Connected apps" : "Your apps"}
            count={externalBlocks.length}
          />
          <ul
            className={cn(
              "grid gap-3.5",
              singleBlock
                ? "max-w-[28rem] grid-cols-1"
                : "grid-cols-1 @xl:grid-cols-2 @4xl:grid-cols-3",
            )}
          >
            {externalBlocks.map((block) => (
              <li key={block.id} className="flex">
                <AppCard block={block} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </HomeCanvas>
  );
}

function CardBlockTitle({ block }: { block: Block }) {
  return (
    <CardTitle>
      <button
        type="button"
        onClick={() => openBlock(block)}
        className="flex items-center gap-2.5 rounded-md text-sm font-medium outline-none hover:underline hover:underline-offset-3 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <BlockIcon block={block} variant="tile" size="sm" />
        <span className="truncate">{block.name}</span>
      </button>
    </CardTitle>
  );
}

function NativeBlockCard({ block, now }: { block: Block; now: BlockNow | undefined }) {
  const { needsYou } = useInbox();
  const waiting = needsYou.filter((item) => item.block === block.id).length;

  return (
    <Card size="sm" className="w-full">
      <CardHeader>
        <CardBlockTitle block={block} />
        {block.kind !== "native" && (
          <CardDescription className="text-xs">{block.author}</CardDescription>
        )}
        {waiting > 0 && (
          <CardAction className="row-span-1">
            <button
              type="button"
              onClick={() => go("inbox")}
              className="flex h-6 items-center gap-1.5 rounded-md px-1.5 text-xs text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="size-1.5 rounded-full bg-warning" aria-hidden />
              {waiting === 1 ? "1 needs you" : `${String(waiting)} need you`}
            </button>
          </CardAction>
        )}
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-3">
        {now ? (
          <>
            <p className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
              {now.figure && (
                <span className="text-lg leading-tight font-semibold tracking-tight tabular-nums">
                  {now.figure}
                </span>
              )}
              <span
                className={cn(
                  "text-[13px] leading-snug",
                  now.figure ? "text-muted-foreground" : "font-medium text-foreground",
                )}
              >
                {now.headline}
              </span>
            </p>
            {now.facts.length > 0 && (
              <ul className="flex flex-col gap-1.5">
                {now.facts.map((fact) => (
                  <li
                    key={fact.text}
                    className="flex items-start gap-2 text-xs leading-relaxed text-muted-foreground"
                  >
                    <span
                      aria-hidden
                      className={cn(
                        "mt-[6px] size-1.5 shrink-0 rounded-full",
                        fact.tone === "critical"
                          ? "bg-destructive"
                          : fact.tone === "warning"
                            ? "bg-warning"
                            : "bg-muted-foreground/40",
                      )}
                    />
                    <span
                      className={cn(
                        fact.tone === "critical" && "text-foreground",
                        fact.tone === "warning" && "text-foreground/90",
                      )}
                    >
                      {fact.text}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </>
        ) : (
          <p className="text-[13px] leading-relaxed text-muted-foreground">{block.about}</p>
        )}
      </CardContent>

      <CardFooter className="gap-1 py-1.5 pr-1.5 pl-1.5">
        {now ? (
          <Button
            variant="ghost"
            size="sm"
            className="w-full justify-between font-medium"
            onClick={() => jump(now.next.jump)}
          >
            <span className="truncate">{now.next.label}</span>
            <ArrowRight data-icon="inline-end" />
          </Button>
        ) : (
          <>
            {block.sections.slice(0, 2).map((section) => (
              <Button
                key={section.id}
                variant="ghost"
                size="sm"
                onClick={() => go(`b/${block.id}/${section.id}`)}
              >
                {section.name}
              </Button>
            ))}
            <Button
              variant="ghost"
              size="icon-sm"
              className="ml-auto"
              aria-label={`Open ${block.name}`}
              onClick={() => openBlock(block)}
            >
              <ArrowRight />
            </Button>
          </>
        )}
      </CardFooter>
    </Card>
  );
}

function AppCard({ block }: { block: Block }) {
  const app = block.external;
  if (!app) return null;
  const status = CONNECTION_STATUS[app.status];
  return (
    <Card size="sm" className="w-full">
      <CardHeader>
        <CardBlockTitle block={block} />
        <CardDescription className="text-xs">
          {KIND_LABEL[block.kind]} block · {app.host}
        </CardDescription>
        <CardAction>
          <OpensOutside className="mt-1" />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-1.5 text-[13px]">
        <p className="flex items-center gap-2">
          <span className={cn("size-1.5 shrink-0 rounded-full", status?.dot)} aria-hidden />
          <span className="font-medium">{status?.label}</span>
          {app.status === "connected" && (
            <span className="truncate text-muted-foreground">as {app.account}</span>
          )}
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {app.status === "expired"
            ? "Its records are paused in Snowblocks until you reconnect."
            : app.status === "connected" && app.suppliesData
              ? "Its records appear in search and on linked records."
              : "Opens in your browser. Its data stays with the vendor."}
        </p>
      </CardContent>
      <CardFooter className="gap-1 py-1.5 pr-1.5 pl-1.5">
        <Button variant="ghost" size="sm" onClick={() => openBlock(block)}>
          Open {block.name}
          <OpensOutside className="text-current" />
        </Button>
        {app.status !== "connected" && (
          <Button
            variant="ghost"
            size="sm"
            className="ml-auto"
            onClick={() => openSettings("workspace/connections")}
          >
            {app.status === "expired" ? "Reconnect" : "Connect"}
          </Button>
        )}
      </CardFooter>
    </Card>
  );
}
