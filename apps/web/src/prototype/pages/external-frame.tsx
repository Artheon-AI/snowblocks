// PROTOTYPE ONLY. The comparison case for external blocks: what it would be like if a
// third-party app opened INSIDE Snowblocks. The V1 decision is that external blocks open in the
// browser. This draws a neutral app skeleton, never a real vendor's interface.
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronDown,
  Lock,
  RotateCw,
  ShieldOff,
} from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import type { Block } from "../data";
import { PageHeader } from "../shared/content";
import { BlockIcon } from "../shared/identity";
import { store } from "../state";
import { Button } from "../ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../ui/collapsible";
import { Skeleton } from "../ui/skeleton";
import { ToggleGroup, ToggleGroupItem } from "../ui/toggle-group";

type FrameState = "signed-in" | "blocked";

const REASONS = [
  "Many apps refuse to load inside another app. They send a header that tells the browser not to.",
  "Google does not allow signing in with a Google account inside an embedded view.",
  "Passkeys and password managers do not work in embedded views, so people type passwords by hand.",
  "The embedded page captures keyboard shortcuts, so ⌘K and other Snowblocks shortcuts stop working while it has focus.",
];

function handOff(block: Block) {
  store.set((s) => ({ handoff: { block: block.id, n: (s.handoff?.n ?? 0) + 1 } }));
}

function BrowserBar({ block }: { block: Block }) {
  const external = block.external;
  const inert = "text-muted-foreground";
  return (
    <div className="flex h-11 shrink-0 items-center gap-1 border-b bg-sidebar px-2">
      <Button variant="ghost" size="icon-sm" aria-label="Back" disabled className={inert}>
        <ArrowLeft />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Forward"
        disabled
        className={cn(inert, "max-md:hidden")}
      >
        <ArrowRight />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label="Reload"
        className={cn(inert, "max-md:hidden")}
      >
        <RotateCw />
      </Button>
      <div className="mx-1 flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-lg border bg-background px-2.5 text-[13px]">
        <Lock className="size-3 shrink-0 text-muted-foreground" />
        <span className="truncate">
          <span className="text-muted-foreground">https://</span>
          {external?.host}
        </span>
      </div>
      {external && (
        <span className="mx-1 hidden max-w-56 items-center gap-1.5 truncate text-xs text-muted-foreground lg:inline-flex">
          <span
            aria-hidden
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              external.status === "connected" ? "bg-success" : "bg-warning",
            )}
          />
          <span className="truncate">{external.account}</span>
        </span>
      )}
      <Button size="sm" variant="outline" onClick={() => handOff(block)}>
        <span className="max-sm:hidden">Open in browser</span>
        <span className="sm:hidden">Open</span>
        <ArrowUpRight data-icon="inline-end" />
      </Button>
    </div>
  );
}

/** A generic app: its own navigation and a table. Neutral shapes only. */
function AppSkeleton({ block }: { block: Block }) {
  const widths = ["w-24", "w-32", "w-20", "w-28", "w-16", "w-24"];
  return (
    <div className="flex min-h-0 flex-1" aria-label={`${block.name} would load here`}>
      <div className="flex w-52 shrink-0 flex-col gap-4 border-r p-3 max-md:hidden">
        <div className="flex items-center gap-2">
          <BlockIcon block={block} variant="tile" size="sm" />
          <Skeleton className="h-3 w-20 animate-none" />
        </div>
        <div className="flex flex-col gap-2.5">
          {widths.map((width, index) => (
            <div key={index} className="flex items-center gap-2">
              <Skeleton className="size-3.5 animate-none rounded" />
              <Skeleton className={cn("h-2.5 animate-none", width)} />
            </div>
          ))}
        </div>
        <Skeleton className="mt-auto h-8 w-full animate-none" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-5 p-5 max-md:p-3">
        <div className="flex items-center gap-3">
          <BlockIcon block={block} variant="tile" size="sm" className="md:hidden" />
          <Skeleton className="h-4 w-40 animate-none" />
          <Skeleton className="ml-auto h-7 w-24 animate-none rounded-lg" />
        </div>
        <div className="grid grid-cols-3 gap-3 max-md:grid-cols-2">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className={cn(
                "flex flex-col gap-2 rounded-lg border p-3",
                index === 2 && "max-md:hidden",
              )}
            >
              <Skeleton className="h-2.5 w-16 animate-none" />
              <Skeleton className="h-5 w-24 animate-none" />
            </div>
          ))}
        </div>
        <div className="overflow-hidden rounded-lg border">
          <div className="flex gap-6 border-b bg-muted/40 px-3 py-2.5">
            {["w-20", "w-14", "w-16", "w-12"].map((width, index) => (
              <Skeleton
                key={index}
                className={cn("h-2 animate-none", width, index === 3 && "ml-auto")}
              />
            ))}
          </div>
          {Array.from({ length: 7 }, (_, row) => (
            <div key={row} className="flex items-center gap-6 border-b px-3 py-3 last:border-b-0">
              <Skeleton className="size-5 animate-none rounded-full" />
              <Skeleton className={cn("h-2.5 animate-none", row % 2 ? "w-36" : "w-28")} />
              <Skeleton className="h-2.5 w-16 animate-none max-md:hidden" />
              <Skeleton className="h-2.5 w-20 animate-none max-md:hidden" />
              <Skeleton className="ml-auto h-2.5 w-12 animate-none" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

function SignInBlocked({ block }: { block: Block }) {
  return (
    <div className="flex flex-1 items-center justify-center p-6">
      <div className="flex max-w-sm flex-col items-center gap-3 text-center">
        <span className="grid size-10 place-items-center rounded-xl bg-muted text-muted-foreground">
          <ShieldOff className="size-5" />
        </span>
        <div className="flex flex-col gap-1">
          <h2 className="text-sm font-medium">{block.name} does not allow signing in here</h2>
          <p className="text-[13px] text-balance text-muted-foreground">
            {block.name} blocks its sign-in page when it is shown inside another app. Open it in
            your browser, where you are already signed in as {block.external?.account ?? "you"}.
          </p>
        </div>
        <Button size="sm" onClick={() => handOff(block)}>
          Open in browser
          <ArrowUpRight data-icon="inline-end" />
        </Button>
      </div>
    </div>
  );
}

function SimulationNote({
  state,
  onState,
}: {
  state: FrameState;
  onState: (state: FrameState) => void;
}) {
  return (
    <Collapsible className="shrink-0 border-b bg-muted/40 text-xs">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
        <span className="text-muted-foreground">
          Simulation. In V1 external blocks open in the browser.
        </span>
        <CollapsibleTrigger className="group inline-flex items-center gap-1 rounded-sm font-medium outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring">
          Why
          <ChevronDown className="size-3 transition-transform group-data-[panel-open]:rotate-180" />
        </CollapsibleTrigger>
        <ToggleGroup
          aria-label="Simulated state"
          variant="outline"
          size="sm"
          spacing={0}
          className="ml-auto bg-background"
          value={[state]}
          onValueChange={(next) => {
            const picked = next[0];
            if (picked === "signed-in" || picked === "blocked") onState(picked);
          }}
        >
          <ToggleGroupItem value="signed-in" className="h-6 px-2 text-xs">
            Signed in
          </ToggleGroupItem>
          <ToggleGroupItem value="blocked" className="h-6 px-2 text-xs">
            Sign-in blocked
          </ToggleGroupItem>
        </ToggleGroup>
      </div>
      <CollapsibleContent>
        <ul className="flex max-w-2xl list-disc flex-col gap-1 px-3 pb-3 pl-7 text-muted-foreground">
          {REASONS.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

export default function ExternalFrame({ block }: { block: Block }) {
  const [state, setState] = useState<FrameState>("signed-in");
  return (
    <>
      <PageHeader title={block.name} icon={<BlockIcon block={block} />} />
      <div className="flex min-h-0 flex-1 flex-col">
        <SimulationNote state={state} onState={setState} />
        <BrowserBar block={block} />
        <div className="flex min-h-0 flex-1 overflow-auto">
          {state === "signed-in" ? <AppSkeleton block={block} /> : <SignInBlocked block={block} />}
        </div>
      </div>
    </>
  );
}
