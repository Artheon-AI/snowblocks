// PROTOTYPE ONLY. The window behind the plus in the rail, which every role has. It offers what
// someone took off their own rail, the native blocks to whoever may add them, and apps. One press
// adds one block and the window stays open for the next. Get started opens it for the apps alone.
import { Plus, Search } from "lucide-react";
import { useCallback, useRef, useState, type KeyboardEvent, type ReactNode } from "react";

import type { App } from "../apps";
import { closeOverlay, useDevice, useManages } from "../nav";
import { AboutApps } from "../shared/about-apps";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "../ui/dialog";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "../ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "../ui/input-group";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "../ui/sheet";
import { cn } from "@/lib/utils";
import { useOffers } from "./adding";
import { AddApp, AddOwnApp, Audience } from "./block-forms";
import { BROWSE, Found } from "./browse-apps";

/** The arrow keys go from the field to the offers and between them, in whatever shape they are. */
function walk(event: KeyboardEvent<HTMLElement>) {
  const step = { ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0] }[
    event.key
  ];
  const from = document.activeElement;
  if (!step || !(from instanceof HTMLElement)) return;
  const [dx = 0, dy = 0] = step;
  const typing = from instanceof HTMLInputElement;
  if ((typing && dy !== 1) || from.closest("[role=radiogroup]")) return;
  const all = [...event.currentTarget.querySelectorAll<HTMLElement>("[data-can-add]")];
  const here = from.getBoundingClientRect();
  const next = typing
    ? all[0]
    : all
        .map((element) => {
          const box = element.getBoundingClientRect();
          const x = box.left + box.width / 2 - (here.left + here.width / 2);
          const y = box.top + box.height / 2 - (here.top + here.height / 2);
          return { element, along: x * dx + y * dy, across: Math.abs(x * dy) + Math.abs(y * dx) };
        })
        .filter(({ along, across }) => along > 4 && (dx === 0 || across < 8))
        .toSorted((a, b) => a.along + a.across * 2 - (b.along + b.across * 2))[0]?.element;
  const field = event.currentTarget.querySelector<HTMLElement>("input");
  const target = next ?? (dy === -1 && from.matches("[data-can-add]") ? field : undefined);
  if (!target) return;
  event.preventDefault();
  target.focus();
  target.scrollIntoView({ block: "nearest" });
}

export function AddWindow({
  start = "",
  appsOnly = false,
}: {
  /** What is searched for when it opens. */
  start?: string | undefined;
  appsOnly?: boolean;
}) {
  const phone = useDevice() === "phone";
  const manages = useManages();
  const [query, setQuery] = useState(start);
  const [justMe, setJustMe] = useState(false);
  const personal = !manages || justMe;
  const [own, setOwn] = useState(false);
  const [asking, setAsking] = useState<{ app: App; done: () => void } | null>(null);
  const ask = useCallback((app: App, done: () => void) => setAsking({ app, done }), []);
  const offers = useOffers(personal, ask);
  const shown = appsOnly ? { ...offers, off: [], native: [] } : offers;
  const browse = useTweak("browse");
  const Browse = BROWSE[browse] ?? BROWSE.list;
  const typed = query.trim();
  // Every shelf ends in a way to add your own app, and so does an empty search.
  const jobs = browse === "jobs";
  const found = typed ? shown.find(typed) : [];
  const offered = typed ? found.length === 0 : jobs;
  // A search never makes the window jump: it keeps the height it had.
  const frame = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number>();
  const search = (next: string) => {
    if (next.trim() && !typed) setHeight(frame.current?.offsetHeight);
    if (!next.trim()) setHeight(undefined);
    setQuery(next);
  };

  const title = appsOnly ? "Add the apps you use" : manages ? "Add a block" : "Add to your rail";
  const body: ReactNode = (
    <>
      <div className="shrink-0 border-b border-hair px-(--space-4) pb-(--space-3) sm:px-(--space-5)">
        <InputGroup className="h-(--ctl-lg)">
          <InputGroupAddon>
            <Search />
          </InputGroupAddon>
          <InputGroupInput
            type="search"
            aria-label={appsOnly || !manages ? "Search apps" : "Search blocks and apps"}
            placeholder={appsOnly || !manages ? "Search apps" : "Search blocks and apps"}
            value={query}
            onChange={(event) => search(event.target.value)}
            autoFocus={!phone}
            autoComplete="off"
            spellCheck={false}
            className="[&::-webkit-search-cancel-button]:hidden"
          />
        </InputGroup>
      </div>
      <div
        className={cn(
          "min-h-0 flex-1",
          jobs && !typed && !phone ? "overflow-hidden" : "overflow-y-auto",
        )}
      >
        {!typed ? (
          Browse && <Browse offers={shown} addOwn={() => setOwn(true)} />
        ) : found.length > 0 ? (
          <Found found={found} />
        ) : (
          <Empty className="h-full px-6 py-10">
            <EmptyHeader>
              <EmptyTitle className="wrap-anywhere">No app called “{typed}” here</EmptyTitle>
              <EmptyDescription>Add it yourself. All it takes is its address.</EmptyDescription>
            </EmptyHeader>
            <Button onClick={() => setOwn(true)} className="max-w-full">
              <Plus data-icon="inline-start" />
              <span className="truncate">Add {typed}</span>
            </Button>
          </Empty>
        )}
      </div>
      {(manages || !offered) && (
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-x-(--space-4) gap-y-(--space-2) border-t border-hair px-(--space-4) py-(--space-3) sm:px-(--space-5)">
          {manages && (
            <div className="flex items-center gap-2.5">
              <span className="text-text-2">Add apps for</span>
              <Audience personal={justMe} onChange={setJustMe} />
            </div>
          )}
          {!offered && (
            <Button
              variant="outline"
              onClick={() => setOwn(true)}
              className="ml-auto max-sm:flex-1"
            >
              <Plus data-icon="inline-start" />
              Add your own app
            </Button>
          )}
        </div>
      )}
      <p role="status" className="sr-only">
        {offers.said}
      </p>
      {own && (
        <AddOwnApp
          name={found.length === 0 ? typed : ""}
          personal={personal}
          close={() => setOwn(false)}
          // It is not in the list, so a search for it shows that it is there now.
          added={search}
        />
      )}
      {asking && (
        <AddApp
          app={asking.app}
          personal={personal}
          close={() => setAsking(null)}
          done={asking.done}
        />
      )}
    </>
  );
  const change = (open: boolean) => {
    if (!open) closeOverlay();
  };
  if (phone) {
    return (
      <Sheet open onOpenChange={change}>
        <SheetContent
          side="bottom"
          ref={frame}
          // Not the field, which would open the keyboard over what there is to see.
          initialFocus={frame}
          onKeyDown={walk}
          className="gap-0 rounded-t-xl p-0 outline-none data-[side=bottom]:h-[92dvh]"
        >
          <SheetHeader className="pr-12 pb-(--space-3)">
            <SheetTitle>{title}</SheetTitle>
            <SheetDescription className="text-pretty">
              <AboutApps />
            </SheetDescription>
          </SheetHeader>
          {body}
        </SheetContent>
      </Sheet>
    );
  }
  return (
    <Dialog open onOpenChange={change}>
      <DialogContent
        ref={frame}
        onKeyDown={walk}
        style={height === undefined ? undefined : { height }}
        className={cn(
          "flex max-h-[min(88dvh,50rem)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[45rem]",
          jobs && "h-[min(86dvh,40rem)]",
        )}
      >
        <DialogHeader className="gap-1 px-(--space-5) pt-(--space-5) pr-12 pb-(--space-3)">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            <AboutApps />
          </DialogDescription>
        </DialogHeader>
        {body}
      </DialogContent>
    </Dialog>
  );
}
