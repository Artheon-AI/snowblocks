// PROTOTYPE ONLY. Home as block cards: what is going on in each block, and a way into it.
import { ArrowRight } from "lucide-react";

import { cn } from "@/lib/utils";

import { KIND_LABEL, type Block } from "../data";
import { go, openBlock, openSettings, useBlocks, useInbox } from "../nav";
import { BlockIcon, OpensOutside } from "../shared/identity";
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
import { Lead } from "./home-parts";

export default function HomeWidgets() {
  const blocks = useBlocks();
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <div className="mx-auto flex w-full max-w-[78rem] flex-col gap-7 px-6 py-8">
        <Lead />
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(17rem,1fr))] gap-3">
          {blocks.map((block) => (
            <li key={block.id} className="flex">
              {block.external ? <AppCard block={block} /> : <BlockCard block={block} />}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Title({ block }: { block: Block }) {
  return (
    <CardTitle>
      <button
        type="button"
        onClick={() => openBlock(block)}
        className="flex items-center gap-2.5 rounded-md text-sm font-medium outline-none hover:underline hover:underline-offset-3 focus-visible:ring-2 focus-visible:ring-ring"
      >
        <BlockIcon block={block} variant="tile" size="sm" />
        {block.name}
      </button>
    </CardTitle>
  );
}

function BlockCard({ block }: { block: Block }) {
  const { needsYou } = useInbox();
  const waiting = needsYou.filter((item) => item.block === block.id).length;
  const counted = block.sections.filter((section) => section.count !== undefined);
  const figures = [
    ...(block.unread ? [{ value: block.unread, label: "unread" }] : []),
    ...counted.map((section) => ({ value: section.count ?? 0, label: section.name })),
  ].slice(0, 2);
  const links = block.sections.slice(0, 2);
  return (
    <Card size="sm" className="w-full">
      <CardHeader>
        <Title block={block} />
        {block.kind !== "native" && (
          <CardDescription className="text-xs">{block.author}</CardDescription>
        )}
        {waiting > 0 && (
          <CardAction className="row-span-1">
            <button
              type="button"
              onClick={() => go("inbox")}
              className="flex h-6 items-center gap-1.5 rounded-md text-xs text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <span className="size-1.5 rounded-full bg-warning" aria-hidden />
              {waiting === 1 ? "1 needs you" : `${String(waiting)} need you`}
            </button>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex-1">
        {figures.length > 0 ? (
          <dl className="flex gap-6">
            {figures.map((figure) => (
              <div key={figure.label} className="flex flex-col">
                <dd className="text-lg leading-tight font-semibold tabular-nums">{figure.value}</dd>
                <dt className="text-xs text-muted-foreground">{figure.label}</dt>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-[13px] leading-relaxed text-muted-foreground">{block.about}</p>
        )}
      </CardContent>
      <CardFooter className="gap-1 py-1.5 pr-1.5 pl-1.5">
        {links.map((section) => (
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
      </CardFooter>
    </Card>
  );
}

const STATUS: Record<string, { label: string; dot: string }> = {
  connected: { label: "Connected", dot: "bg-success" },
  expired: { label: "Connection expired", dot: "bg-warning" },
  "not-connected": { label: "Not connected", dot: "bg-muted-foreground/40" },
};

function AppCard({ block }: { block: Block }) {
  const app = block.external;
  if (!app) return null;
  const status = STATUS[app.status];
  return (
    <Card size="sm" className="w-full">
      <CardHeader>
        <Title block={block} />
        <CardDescription className="text-xs">
          {KIND_LABEL[block.kind]} block · {app.host}
        </CardDescription>
        <CardAction>
          <OpensOutside className="mt-1" />
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col gap-1 text-[13px]">
        <p className="flex items-center gap-2">
          <span className={cn("size-1.5 shrink-0 rounded-full", status?.dot)} aria-hidden />
          {status?.label}
          {app.status === "connected" && (
            <span className="truncate text-muted-foreground">as {app.account}</span>
          )}
        </p>
        <p className="text-xs leading-relaxed text-muted-foreground">
          {app.status === "expired"
            ? "Its records are not shown in Snowblocks until you reconnect."
            : app.status === "connected" && app.suppliesData
              ? "Its records show up in search and on linked records."
              : "A link to the app. Nothing from it is shown in Snowblocks."}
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
