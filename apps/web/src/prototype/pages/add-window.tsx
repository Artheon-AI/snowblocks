// PROTOTYPE ONLY. The window behind the plus in the rail, which every role has. It offers what
// someone took off their own rail, native and custom blocks to whoever may add them, and apps. One
// press adds one block and the window stays open for the next. How the kinds are kept apart is the
// "Sections in Add a block" tweak. Whoever adds only apps sees no sections, so for them all three
// are the same grid.
import { Check, Plus } from "lucide-react";
import { useCallback, useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { appsIn, type App } from "../apps";
import { closeOverlay, useDevice, useManages, useWorkspace } from "../nav";
import { AboutApps } from "../shared/about-apps";
import { useTweak } from "../tweaks";
import { Button } from "../ui/button";
import { OfferTile, useOffers, type Offer, type Offers } from "./adding";
import { AddApp, AddOwnApp, Audience } from "./block-forms";
import {
  columns,
  GRID,
  NotHere,
  SearchField,
  ShelfWindow,
  useAppColumns,
  useFind,
  useSmall,
} from "./shelf";

const OFF = "Off your rail";
const APPS = "Apps you already use";

const Tiles = ({ offers }: { offers: Offer[] }) =>
  offers.map((offer) => <OfferTile key={offer.id} offer={offer} />);

const Heading = ({ children }: { children: ReactNode }) => (
  <h3 className="px-2 whitespace-nowrap font-medium">{children}</h3>
);

/** The apps, with a line on what adding one means. Without sections the window says it above. */
function Apps({ offers, cols, bare = false }: { offers: Offer[]; cols: number; bare?: boolean }) {
  return (
    <section aria-label="Apps" className="flex min-w-0 flex-col gap-(--space-1-5)">
      {!bare && (
        <div className="flex flex-col gap-0.5">
          <h3 className="font-medium">{APPS}</h3>
          <p className="text-balance text-text-2">
            <AboutApps />
          </p>
        </div>
      )}
      <div className={GRID} style={columns(cols)}>
        <Tiles offers={offers} />
      </div>
    </section>
  );
}

// ---------------------------------------------------------------- one scroll with headings

/**
 * Short sections share a row of the same columns the apps stand in, each as wide as what is in it.
 * One that does not fit goes to the next row.
 */
function Shorts({ groups, cols }: { groups: [title: string, offers: Offer[]][]; cols: number }) {
  const filled = groups.filter(([, offers]) => offers.length > 0);
  if (filled.length === 0) return null;
  return (
    <div className={cn(GRID, "gap-y-(--space-4)")} style={columns(cols)}>
      {filled.map(([title, offers]) => (
        <section
          key={title}
          aria-label={title}
          style={{ gridColumn: `span ${String(Math.min(cols, offers.length))}` }}
          className="grid grid-cols-subgrid content-start gap-y-(--shelf-gap)"
        >
          <div className="col-span-full pb-(--space-1-5)">
            <Heading>{title}</Heading>
          </div>
          <Tiles offers={offers} />
        </section>
      ))}
    </div>
  );
}

type SectionsProps = { offers: Offers; cols: number };
const missing = (offers: Offer[]) =>
  offers.filter((offer) => !offer.before && offer.state !== "here");

function Headings({ offers, cols }: SectionsProps) {
  const off = new Set(offers.off.map((offer) => offer.id));
  const others = (list: Offer[]) => missing(list).filter((offer) => !off.has(offer.id));
  return (
    <div className="flex flex-col gap-(--space-5)">
      <Shorts
        cols={cols}
        groups={[
          [OFF, offers.off],
          ["Snowblocks", others(offers.native)],
          ["Custom", others(offers.custom)],
        ]}
      />
      <Apps offers={offers.apps} cols={cols} />
    </div>
  );
}

// ---------------------------------------------------------------- blocks beside apps

/** Blocks have to say what they do, and an app is known by its logo. So each gets its own form. */
function Beside({ offers, cols }: SectionsProps) {
  const off = new Set(offers.off.map((offer) => offer.id));
  const others = (list: Offer[]) => missing(list).filter((offer) => !off.has(offer.id));
  const groups: [string, Offer[]][] = [
    [OFF, offers.off],
    ["Snowblocks", others(offers.native)],
    ["Custom", others(offers.custom)],
  ];
  return (
    <div className="flex min-h-full gap-(--space-5) max-sm:flex-col">
      <div className="-ml-2 flex shrink-0 flex-col gap-(--space-3) sm:w-(--beside)">
        {groups.map(
          ([title, list]) =>
            list.length > 0 && (
              <section key={title} aria-label={title} className="flex flex-col gap-0.5">
                <Heading>{title}</Heading>
                {list.map((offer) => (
                  <OfferTile key={offer.id} offer={offer} row />
                ))}
              </section>
            ),
        )}
      </div>
      <div className="min-w-0 flex-1 border-hair sm:border-l sm:pl-(--space-5)">
        <Apps offers={offers.apps} cols={cols} />
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- tabs

type TabId = "native" | "apps" | "custom";
const TABS: { id: TabId; name: string }[] = [
  { id: "native", name: "Snowblocks" },
  { id: "apps", name: "External" },
  { id: "custom", name: "Custom" },
];

function TabRow({
  current,
  onPick,
}: {
  /** None of them while something is searched for, because that looks through all. */
  current: TabId | undefined;
  onPick: (tab: TabId) => void;
}) {
  return (
    <nav aria-label="Kinds of blocks" className="-mx-2.5 -mb-(--space-3) flex">
      {TABS.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          aria-current={id === current}
          onClick={() => onPick(id)}
          className="relative flex h-(--strip-h) shrink-0 items-center px-2.5 text-text-2 hover:text-foreground aria-[current=true]:font-medium aria-[current=true]:text-foreground aria-[current=true]:after:absolute aria-[current=true]:after:inset-x-2.5 aria-[current=true]:after:bottom-0 aria-[current=true]:after:h-0.5 aria-[current=true]:after:bg-foreground"
        >
          {name}
        </button>
      ))}
    </nav>
  );
}

/** What is off the rail belongs to no tab, so it stands in a line above them. */
function OffLine({ offers }: { offers: Offer[] }) {
  if (offers.length === 0) return null;
  return (
    <section
      aria-label={OFF}
      className="flex min-w-0 flex-wrap items-center gap-(--space-2) pt-(--space-3)"
    >
      <h3 className="mr-1 text-text-2">{OFF}</h3>
      {offers.map(({ id, name, icon, state, press }) => (
        <button
          key={id}
          type="button"
          data-tile
          data-offer={id}
          aria-label={state === "add" ? `Add ${name}` : `Undo adding ${name}`}
          onClick={press}
          className="flex h-(--ctl) max-w-full items-center gap-2 rounded-lg border border-hair-2 pr-2 pl-1 [--shelf-letter:0.75rem] [--shelf-logo:var(--mark-sm)] [--shelf-r:var(--r-md)] hover:bg-(--wash-hover) active:bg-(--wash-press)"
        >
          {icon}
          <span className="truncate font-medium">{name}</span>
          {state === "add" ? (
            <Plus aria-hidden className="size-4 text-icon" />
          ) : (
            <span className="flex items-center gap-1 text-xs text-text-2">
              <span className="underline underline-offset-3">Undo</span>
              <Check aria-hidden className="size-4 text-mark-green" />
            </span>
          )}
        </button>
      ))}
    </section>
  );
}

/** A tab is a catalogue: it lists everything of its kind, and marks what is here already. */
function Tab({ tab, offers, cols }: SectionsProps & { tab: TabId }) {
  const { workspace } = useWorkspace();
  const phone = useDevice() === "phone";
  if (tab === "apps") {
    return (
      <div className="flex flex-col gap-(--space-3)">
        <p className="text-pretty text-text-2">
          <AboutApps />
        </p>
        <Apps offers={offers.apps} cols={cols} bare />
      </div>
    );
  }
  const cards = (list: Offer[]) => (
    <div className={GRID} style={columns(phone ? 1 : 3)}>
      {list.map((offer) => (
        <OfferTile key={offer.id} offer={offer} row />
      ))}
    </div>
  );
  if (tab === "native") return cards(offers.native);
  const ours = offers.custom.filter((offer) => offer.ours);
  return (
    <div className="flex flex-col gap-(--space-5)">
      {[
        { title: `Built by ${workspace.name}`, list: ours },
        { title: "From the community", list: offers.custom.filter((offer) => !offer.ours) },
      ].map(
        ({ title, list }) =>
          list.length > 0 && (
            <section key={title} aria-label={title} className="flex flex-col gap-(--space-1-5)">
              <h3 className="font-medium">{title}</h3>
              {cards(list)}
            </section>
          ),
      )}
    </div>
  );
}

// ---------------------------------------------------------------- the window

export function AddWindow({
  start = "",
}: {
  /** What is searched for when it opens. */
  start?: string | undefined;
}) {
  const phone = useDevice() === "phone";
  const tablet = useDevice() === "tablet";
  const small = useSmall();
  const manages = useManages();
  const sections = useTweak("sections");
  const find = useFind(start);
  const { typed } = find;
  const [justMe, setJustMe] = useState(false);
  const personal = !manages || justMe;
  const [own, setOwn] = useState(false);
  const [asking, setAsking] = useState<{ app: App; done: () => void } | null>(null);
  const ask = useCallback((app: App, done: () => void) => setAsking({ app, done }), []);
  const offers = useOffers(personal, ask);
  const [tab, setTab] = useState<TabId>(() =>
    missing(offers.native).length > 0 ? "native" : "apps",
  );

  const count = appsIn(useTweak("apps")).length;
  const wide = useAppColumns(count);
  const beside = sections === "beside" && manages && !phone;
  // A tablet has less room beside the blocks.
  const cols = beside && tablet ? (count > 30 && !small ? 5 : 4) : wide;
  const found = typed ? offers.find(typed) : [];
  const nothing = typed !== "" && found.length === 0;
  // The two controls at the foot are about apps.
  const foot = !(sections === "tabs" && manages && !typed && tab !== "apps");

  let content: ReactNode;
  if (nothing) content = <NotHere typed={typed} onAdd={() => setOwn(true)} />;
  else if (typed)
    content = (
      <div className={GRID} style={columns(cols + (beside ? (small ? 2 : 3) : 0))}>
        <Tiles offers={found} />
      </div>
    );
  else if (!manages)
    content = (
      <div className="flex flex-col gap-(--space-5)">
        <Shorts cols={cols} groups={[[OFF, offers.off]]} />
        <section aria-label="Apps" className="flex flex-col gap-(--space-1-5)">
          {offers.off.length > 0 && <h3 className="font-medium">Apps for yourself</h3>}
          <Apps offers={offers.apps} cols={cols} bare />
        </section>
      </div>
    );
  else if (sections === "tabs") content = <Tab tab={tab} offers={offers} cols={cols} />;
  else if (sections === "beside") content = <Beside offers={offers} cols={cols} />;
  else content = <Headings offers={offers} cols={cols} />;

  return (
    <ShelfWindow
      title={manages ? "Add a block" : "Add to your rail"}
      about={manages ? undefined : <AboutApps />}
      cell="app"
      cols={cols}
      beside={beside ? "calc(var(--beside) + 2 * var(--space-5) - 7px)" : undefined}
      tall
      hangs={manages && sections === "tabs"}
      close={closeOverlay}
      frame={find.frame}
      height={find.height}
      search={
        <>
          <SearchField label={manages ? "Search blocks and apps" : "Search apps"} find={find} />
          {manages && sections === "tabs" && (
            <>
              {!typed && <OffLine offers={offers.off} />}
              <div className="pt-(--space-2)">
                <TabRow
                  current={typed ? undefined : tab}
                  onPick={(next) => {
                    find.search("");
                    setTab(next);
                  }}
                />
              </div>
            </>
          )}
        </>
      }
      foot={
        !foot || (nothing && !manages) ? undefined : (
          <>
            {manages && (
              <div className="flex items-center gap-2.5">
                <span className="text-text-2">Add apps for</span>
                <Audience personal={justMe} onChange={setJustMe} />
              </div>
            )}
            {!nothing && (
              <Button
                variant="outline"
                onClick={() => setOwn(true)}
                className="ml-auto max-sm:flex-1"
              >
                <Plus data-icon="inline-start" />
                Add your own app
              </Button>
            )}
          </>
        )
      }
    >
      {content}
      <p role="status" className="sr-only">
        {offers.said}
      </p>
      {own && (
        <AddOwnApp
          name={nothing ? typed : ""}
          personal={personal}
          close={() => setOwn(false)}
          // It is not in the list, so a search for it shows that it is there now.
          added={find.search}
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
    </ShelfWindow>
  );
}
