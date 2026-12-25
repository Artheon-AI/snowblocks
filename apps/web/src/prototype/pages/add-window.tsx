// PROTOTYPE ONLY. The window behind the plus in the rail, which every role has. The Owner and Admins
// get three tabs: native blocks, apps and custom blocks. Everyone else adds apps for themselves. One
// press adds one, the window stays open for the next, and a line at its foot takes it back. What
// needs more than a press is a form in the same window.
import { Check, Plus } from "lucide-react";
import { useCallback, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";

import { appOf } from "../apps";
import {
  addApp,
  addOwnApp,
  addRepository,
  asItComes,
  closeOverlay,
  nameIn,
  openOverlay,
  useBlocks,
  useDevice,
  useManages,
  useWorkspace,
} from "../nav";
import { AboutApps } from "../shared/about-apps";
import { ABOUT_CUSTOM, ABOUT_NATIVE } from "../shared/about-blocks";
import { Button } from "../ui/button";
import { OfferTile, useOffers, type Done, type Offer, type Offers } from "./adding";
import { AddressForm, AnotherAppForm, Audience, OwnAppForm, RepositoryForm } from "./block-forms";
import {
  columns,
  GRID,
  NotHere,
  SearchField,
  ShelfPage,
  ShelfWindow,
  useAppColumns,
  useBlockColumns,
  useShelf,
} from "./shelf";

const OFF = "Off your rail";

// ---------------------------------------------------------------- tabs

type TabId = "native" | "external" | "custom";
const TABS: { id: TabId; name: string }[] = [
  { id: "native", name: "Snowblocks" },
  { id: "external", name: "External" },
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
    <nav
      aria-label="Kinds of blocks"
      className="-mx-2.5 -mb-(--space-3) flex pt-(--space-2) max-sm:pt-0"
    >
      {TABS.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          aria-current={id === current}
          onClick={() => onPick(id)}
          className="relative flex h-(--strip-h) shrink-0 items-center rounded-md px-2.5 text-text-2 outline-none hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid aria-[current=true]:font-medium aria-[current=true]:text-foreground aria-[current=true]:after:absolute aria-[current=true]:after:inset-x-2.5 aria-[current=true]:after:bottom-0 aria-[current=true]:after:h-0.5 aria-[current=true]:after:bg-foreground"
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
          aria-label={state === "add" ? `Add ${name}` : `${name}, already here`}
          disabled={state !== "add"}
          onClick={press}
          className="flex h-(--ctl) max-w-full items-center gap-2 rounded-lg border border-hair-2 pr-2 pl-1 outline-none [--shelf-letter:0.75rem] [--shelf-logo:var(--mark-sm)] [--shelf-r:var(--r-md)] hover:bg-(--wash-hover) focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring focus-visible:outline-solid active:bg-(--wash-press) disabled:border-hair disabled:bg-transparent disabled:text-text-2"
        >
          {icon}
          <span className="truncate font-medium">{name}</span>
          {state === "add" ? (
            <Plus aria-hidden className="size-4 text-icon" />
          ) : (
            <Check aria-hidden className="size-4 text-icon" />
          )}
        </button>
      ))}
    </section>
  );
}

/** What was just added, with the way back. It stays until something else happens. */
function DoneLine({ done, after }: { done: Done | null; after: (id: string) => void }) {
  return (
    <div role="status" className="shrink-0">
      {done?.undo && (
        <div
          data-notice
          className="flex items-center gap-2 border-t border-hair px-(--space-5) py-(--space-1-5) max-sm:px-(--space-4)"
        >
          <Check aria-hidden className="size-4 shrink-0 text-mark-green" />
          <p className="min-w-0 truncate">{done.text}</p>
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              // Drawn at once, so that a tile that was inert is a button again, and before the window
              // looks for something else to focus.
              flushSync(() => done.undo?.());
              after(done.id);
            }}
          >
            Undo
          </Button>
        </div>
      )}
      {done && !done.undo && <p className="sr-only">{done.text}</p>}
    </div>
  );
}

// ---------------------------------------------------------------- what a tab lists

const Line = ({ children }: { children: ReactNode }) => (
  <p className="text-pretty text-text-2">{children}</p>
);

function AppGrid({ offers }: { offers: Offer[] }) {
  return (
    <div className={GRID} style={columns(useAppColumns())}>
      {offers.map((offer) => (
        <OfferTile key={offer.id} offer={offer} />
      ))}
    </div>
  );
}

function NativeTab({ offers }: { offers: Offers }) {
  return (
    <>
      <Line>{ABOUT_NATIVE}</Line>
      <div className={GRID} style={columns(useBlockColumns())}>
        {offers.native.map((offer) => (
          <OfferTile key={offer.id} offer={offer} loud />
        ))}
      </div>
    </>
  );
}

function CustomTab({ offers }: { offers: Offers }) {
  const { workspace } = useWorkspace();
  const phone = useDevice() === "phone";
  const lists = [
    { title: `From ${workspace.name}`, list: offers.custom.filter((offer) => offer.ours) },
    { title: "From the community", list: offers.custom.filter((offer) => !offer.ours) },
  ];
  return (
    <>
      <Line>{ABOUT_CUSTOM}</Line>
      {lists.map(
        ({ title, list }) =>
          list.length > 0 && (
            <section
              key={title}
              aria-label={title}
              className="flex flex-col gap-(--space-1-5) pt-1.5"
            >
              <h3 className="font-medium">{title}</h3>
              <div className={GRID} style={columns(phone ? 1 : 2)}>
                {list.map((offer) => (
                  <OfferTile key={offer.id} offer={offer} row />
                ))}
              </div>
            </section>
          ),
      )}
    </>
  );
}

// ---------------------------------------------------------------- the window

const OWN = "own";
const REPOSITORY = "repository";
/** Where a form of the window belongs, which is where its Back arrow leads. */
const homeOf = (at: string): TabId | undefined =>
  at === OWN || at.startsWith("app:") ? "external" : at === REPOSITORY ? "custom" : undefined;

export function AddWindow({
  at,
  start = "",
}: {
  /** A tab, or one of the forms: "own", "app:<app>" or "repository". See openOverlay in nav.ts. */
  at: string;
  /** What is searched for when it opens. */
  start?: string | undefined;
}) {
  const manages = useManages();
  const blocks = useBlocks();
  const shelf = useShelf(start);
  const { typed, search, leave, lead } = shelf;
  const [justMe, setJustMe] = useState(false);
  const personal = !manages || justMe;
  const show = useCallback(
    (what: string, focus: string) => {
      leave(focus);
      openOverlay(`add/${what}`);
    },
    [leave],
  );
  const offers = useOffers(
    personal,
    useCallback((app) => show(`app:${app.id}`, `[data-offer="${app.id}"]`), [show]),
  );
  const [tab, setTab] = useState<TabId>(
    () =>
      homeOf(at) ??
      TABS.find(({ id }) => id === at)?.id ??
      (offers.native.some((offer) => offer.state === "add") ? "native" : "external"),
  );

  const back = () => {
    // Opened by its address, a form has no list it was opened from.
    if (!shelf.left() && at.startsWith("app:")) leave(`[data-offer="${at.slice("app:".length)}"]`);
    openOverlay(manages ? `add/${tab}` : "add");
  };
  const added = (id: string, name: string, own: boolean) => {
    offers.added(id, name, own);
    back();
  };
  const who = manages ? { personal: justMe, onChange: setJustMe } : undefined;
  const app = at.startsWith("app:") ? appOf(at.slice("app:".length)) : undefined;

  let page: ReactNode;
  if (at === OWN) {
    page = (
      <OwnAppForm
        key={at}
        name={typed}
        personal={personal}
        who={who}
        back={back}
        done={(details) => added(addOwnApp(details, personal), details.name, personal)}
      />
    );
  } else if (at === REPOSITORY && manages) {
    page = (
      <RepositoryForm
        key={at}
        back={back}
        done={(repository) => {
          const id = addRepository(repository);
          lead(`[data-offer="${id}"]`);
          added(id, nameIn(repository), false);
        }}
      />
    );
  } else if (app?.ask && !blocks.some((block) => block.app === app.id)) {
    page = (
      <AddressForm
        key={at}
        app={app}
        who={who}
        back={back}
        done={(address) =>
          added(addApp(app, personal, asItComes(app, address)), app.name, personal)
        }
      />
    );
  } else if (app) {
    page = (
      <AnotherAppForm
        key={at}
        app={app}
        personal={personal}
        who={who}
        back={back}
        done={(details) => added(addApp(app, personal, details), details.name, personal)}
      />
    );
  } else {
    const found = typed ? offers.find(typed) : [];
    const nothing = typed !== "" && found.length === 0;
    const custom = manages && tab === "custom";
    // Who an app is for, and one that is not in the list, are about apps alone.
    const aboutApps = !manages || (typed ? found.some(({ id }) => appOf(id)) : tab === "external");
    const own = () => show(OWN, "[data-add]");
    const repository = () => show(REPOSITORY, "[data-add]");
    page = (
      <ShelfPage
        key="list"
        shelf={shelf}
        title={manages ? "Add a block" : "Add to your rail"}
        about={manages ? undefined : <AboutApps />}
        search={
          <>
            <SearchField label={manages ? "Search blocks and apps" : "Search apps"} shelf={shelf} />
            {!typed && <OffLine offers={offers.off} />}
            {manages && (
              <TabRow
                current={typed ? undefined : tab}
                onPick={(next) => {
                  search("");
                  setTab(next);
                  offers.forget();
                  openOverlay(`add/${next}`);
                }}
              />
            )}
          </>
        }
        notice={
          <DoneLine
            done={offers.done}
            // The button is gone after that, so the focus goes to what can be added again.
            after={(id) => {
              const frame = shelf.frame.current;
              (frame?.querySelector<HTMLElement>(`button[data-offer="${id}"]`) ?? frame)?.focus();
            }}
          />
        }
        foot={
          nothing || !(aboutApps || custom) ? undefined : (
            <>
              {manages && aboutApps && (
                <div className="flex items-center gap-2.5">
                  <span className="whitespace-nowrap text-text-2">Add apps for</span>
                  <Audience personal={justMe} onChange={setJustMe} />
                </div>
              )}
              <Button
                variant="outline"
                data-add
                onClick={aboutApps ? own : repository}
                className="ml-auto max-sm:flex-1"
              >
                <Plus data-icon="inline-start" />
                {aboutApps ? "Add your own app" : "Add from a repository"}
              </Button>
            </>
          )
        }
      >
        {nothing ? (
          custom ? (
            <NotHere
              title={`No block called “${typed}” here`}
              text="Add it yourself. All it takes is the link of its repository."
              action="Add from a repository"
              onAdd={repository}
            />
          ) : (
            <NotHere
              title={`No app called “${typed}” here`}
              text="Add it yourself. All it takes is its address."
              action={`Add ${typed}`}
              onAdd={own}
            />
          )
        ) : (
          <div className="flex flex-col gap-(--space-3)">
            {typed ? (
              <AppGrid offers={found} />
            ) : !manages ? (
              <AppGrid offers={offers.apps} />
            ) : tab === "native" ? (
              <NativeTab offers={offers} />
            ) : tab === "custom" ? (
              <CustomTab offers={offers} />
            ) : (
              <>
                <Line>
                  <AboutApps />
                </Line>
                <AppGrid offers={offers.apps} />
              </>
            )}
          </div>
        )}
      </ShelfPage>
    );
  }

  return (
    <ShelfWindow
      tall
      close={closeOverlay}
      frame={shelf.frame}
      height={homeOf(at) ? undefined : shelf.height}
    >
      {page}
    </ShelfWindow>
  );
}
