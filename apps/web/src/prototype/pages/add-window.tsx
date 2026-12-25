// PROTOTYPE ONLY. The window behind the plus in the rail, which every role has, and the one of Get
// started for the apps a team uses. The Owner and Admins get three tabs behind the plus: native
// blocks, apps and custom blocks. Everyone else adds apps for themselves. Things are ticked, and the
// button at the foot adds them. What needs more than a tick is a form in the same window.
import { Check } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { appOf } from "../apps";
import { closeOverlay, openOverlay, useBlocks, useDevice, useManages, useWorkspace } from "../nav";
import { AboutApps } from "../shared/about-apps";
import { ABOUT_CUSTOM, ABOUT_NATIVE } from "../shared/about-blocks";
import { Question } from "../shared/form-window";
import { useOffers, type Offer, type Offers } from "./adding";
import { AddressForm, AnotherAppForm, Audience, OwnAppForm, RepositoryForm } from "./block-forms";
import {
  amount,
  columns,
  Foot,
  GRID,
  NotHere,
  SearchField,
  ShelfPage,
  ShelfWindow,
  TickTile,
  Tile,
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

function TabRow({ current, onPick }: { current: TabId; onPick: (tab: TabId) => void }) {
  return (
    <nav aria-label="Kinds of blocks" className="-mx-2.5 flex">
      {TABS.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          aria-current={id === current}
          onClick={() => id !== current && onPick(id)}
          className="relative flex h-(--strip-h) shrink-0 items-center rounded-md px-2.5 text-text-2 outline-none hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid aria-[current=true]:font-medium aria-[current=true]:text-foreground aria-[current=true]:after:absolute aria-[current=true]:after:inset-x-2.5 aria-[current=true]:after:bottom-0 aria-[current=true]:after:h-0.5 aria-[current=true]:after:bg-foreground"
        >
          {name}
        </button>
      ))}
    </nav>
  );
}

/** What is off the rail belongs to no tab, so it stands in a line above them. */
function OffLine({ offers }: { offers: Offers }) {
  if (offers.off.length === 0) return null;
  return (
    <section
      aria-label={OFF}
      className="flex min-w-0 flex-wrap items-center gap-(--space-2) pb-(--space-3)"
    >
      <h3 className="mr-1 text-text-2">{OFF}</h3>
      {offers.off.map(({ id, name, icon }) => {
        const ticked = offers.isTicked(id);
        return (
          <button
            key={id}
            type="button"
            role="checkbox"
            aria-checked={ticked}
            aria-label={name}
            data-tile
            data-pick={id}
            onClick={() => offers.toggle(id)}
            className="flex h-(--ctl) max-w-full items-center gap-2 rounded-lg border border-hair-2 pr-2 pl-1 outline-none [--shelf-letter:0.75rem] [--shelf-logo:var(--mark-sm)] [--shelf-r:var(--r-md)] hover:bg-(--wash-hover) focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring focus-visible:outline-solid active:bg-(--wash-press) aria-checked:bg-(--wash-on)"
          >
            {icon}
            <span className="truncate font-medium">{name}</span>
            <span
              aria-hidden
              className={cn(
                "grid size-4 shrink-0 place-items-center rounded-(--r-sm) [&_svg]:size-3 [&_svg]:[stroke-width:2.5]",
                ticked ? "bg-acc-fill text-on-acc" : "border border-hair-3 text-transparent",
              )}
            >
              <Check />
            </span>
          </button>
        );
      })}
    </section>
  );
}

// ---------------------------------------------------------------- what a tab lists

const Line = ({ children }: { children: ReactNode }) => (
  <p className="text-pretty text-text-2">{children}</p>
);

type GridProps = {
  list: Offer[];
  offers: Offers;
  cols: number;
  /** With what it does beside the logo. */
  row?: boolean;
  /** For an app that needs an address, or that is here already. */
  onForm?: (offer: Offer) => void;
};

function OfferGrid({ list, offers, cols, row = false, onForm }: GridProps) {
  return (
    <div className={GRID} style={columns(cols)}>
      {list.map((offer) => {
        const { id, name, short, about, by, icon, state, app, returns } = offer;
        const tile = {
          name: row ? name : short,
          title: app ? name : `${name}: ${about}`,
          icon,
          ...(row && {
            words: (
              <>
                {about}
                {by !== undefined && <span className="block text-text-3">{by}</span>}
              </>
            ),
          }),
        };
        if (state === "here") return <Tile key={id} {...tile} mark="here" />;
        if (state === "again") {
          return (
            <Tile
              key={id}
              {...tile}
              mark="again"
              data-pick={id}
              title={`Add another ${name}`}
              aria-label={`Add another ${name}`}
              onClick={() => onForm?.(offer)}
            />
          );
        }
        const ticked = offers.isTicked(id);
        return (
          <TickTile
            key={id}
            {...tile}
            ticked={ticked}
            data-pick={id}
            onTick={() => (app?.ask && !ticked && !returns ? onForm?.(offer) : offers.toggle(id))}
          />
        );
      })}
    </div>
  );
}

function CustomLists({ offers }: { offers: Offers }) {
  const { workspace } = useWorkspace();
  const cols = useDevice() === "phone" ? 1 : 2;
  const lists = [
    { title: `From ${workspace.name}`, list: offers.custom.filter((offer) => offer.ours) },
    { title: "From the community", list: offers.custom.filter((offer) => !offer.ours) },
  ];
  return lists.map(
    ({ title, list }) =>
      list.length > 0 && (
        <section key={title} aria-label={title} className="flex flex-col gap-(--space-1-5) pt-1.5">
          <h3 className="font-medium">{title}</h3>
          <OfferGrid list={list} offers={offers} cols={cols} row />
        </section>
      ),
  );
}

// ---------------------------------------------------------------- the window

const OWN = "own";
const REPOSITORY = "repository";
/** Where a form of the window belongs, which is where its Back arrow leads. */
const homeOf = (at: string): TabId | undefined =>
  at === OWN || at.startsWith("app:") ? "external" : at === REPOSITORY ? "custom" : undefined;

const pick = (id: string) => `[data-scroll] [data-pick="${id}"]`;

export function AddWindow({
  at,
  start = "",
  setup = false,
}: {
  /** A tab, or one of the forms: "own", "app:<app>" or "repository". See openOverlay in nav.ts. */
  at: string;
  /** What is searched for when it opens. */
  start?: string | undefined;
  /** The step of Get started, which is about apps alone. */
  setup?: boolean;
}) {
  const manages = useManages();
  const blocks = useBlocks();
  const shelf = useShelf(start);
  const { typed, search, leave, lead } = shelf;
  const offers = useOffers(typed);
  const [justMe, setJustMe] = useState(false);
  const personal = !manages || justMe;
  const tabbed = manages && !setup;
  const [tab, setTab] = useState<TabId>(() => {
    if (!tabbed || start) return "external";
    const asked = homeOf(at) ?? TABS.find(({ id }) => id === at)?.id;
    return asked ?? (offers.native.some(({ state }) => state === "open") ? "native" : "external");
  });
  /** The tab someone wants to go to while something is ticked in this one. */
  const [leaving, setLeaving] = useState<TabId>();
  const appColumns = useAppColumns();
  const blockColumns = useBlockColumns();

  const window = setup ? "choose-apps" : "add";
  const show = (what: string, focus: string) => {
    leave(focus);
    openOverlay(`${window}/${what}`);
  };
  const back = () => {
    // Opened by its address, a form has no list it was opened from.
    if (!shelf.left() && at.startsWith("app:")) leave(pick(at.slice("app:".length)));
    openOverlay(tabbed ? `${window}/${tab}` : window);
  };
  /** Back to the list, with the focus on what the form made. */
  const made = (id: string) => {
    search("");
    lead(pick(id));
    back();
  };
  const go = (next: TabId) => {
    search("");
    setTab(next);
    openOverlay(`add/${next}`);
  };
  const app = at.startsWith("app:") ? appOf(at.slice("app:".length)) : undefined;
  const form = at === OWN || app !== undefined || (at === REPOSITORY && tabbed);

  let page: ReactNode;
  if (at === OWN) {
    page = (
      <OwnAppForm
        key={at}
        name={offers.apps.length === 0 ? typed : ""}
        personal={personal}
        back={back}
        done={(details) => made(offers.tickOwn(details))}
      />
    );
  } else if (at === REPOSITORY && tabbed) {
    page = (
      <RepositoryForm
        key={at}
        back={back}
        done={(repository) => made(offers.tickRepository(repository))}
      />
    );
  } else if (app?.ask && !blocks.some((block) => block.app === app.id)) {
    page = (
      <AddressForm
        key={at}
        app={app}
        address={offers.addresses[app.id]}
        back={back}
        done={(address) => {
          offers.tickAt(app, address);
          back();
        }}
      />
    );
  } else if (app) {
    page = (
      <AnotherAppForm
        key={at}
        app={app}
        personal={personal}
        waiting={offers.names}
        back={back}
        done={(details) => made(offers.tickOwn(details, app))}
      />
    );
  } else {
    const own = () => show(OWN, "[data-add]");
    const repository = () => show(REPOSITORY, "[data-add]");
    let list: ReactNode;
    if (tab === "native") {
      list = (
        <>
          <Line>{ABOUT_NATIVE}</Line>
          <OfferGrid list={offers.native} offers={offers} cols={blockColumns} />
        </>
      );
    } else if (tab === "custom") {
      list =
        offers.custom.length > 0 ? (
          <>
            {!typed && <Line>{ABOUT_CUSTOM}</Line>}
            <CustomLists offers={offers} />
          </>
        ) : (
          <NotHere
            title={`No block called “${typed}” here`}
            text="Add it yourself. All it takes is the link of its repository."
            action="Add from a repository"
            onAdd={repository}
          />
        );
    } else {
      list =
        offers.apps.length > 0 ? (
          <>
            {tabbed && !typed && (
              <Line>
                <AboutApps />
              </Line>
            )}
            <OfferGrid
              list={offers.apps}
              offers={offers}
              cols={appColumns}
              onForm={(offer) => offer.app && show(`app:${offer.app.id}`, pick(offer.id))}
            />
          </>
        ) : (
          <NotHere
            title={`No app called “${typed}” here`}
            text="Add it yourself. All it takes is its address."
            action={`Add ${typed}`}
            onAdd={own}
          />
        );
    }
    page = (
      <ShelfPage
        key="list"
        shelf={shelf}
        title={setup ? "Add the apps you use" : manages ? "Add a block" : "Add to your rail"}
        about={tabbed ? undefined : <AboutApps />}
        tabs={
          tabbed ? (
            <>
              <OffLine offers={offers} />
              <TabRow
                current={tab}
                onPick={(next) => (offers.count > 0 ? setLeaving(next) : go(next))}
              />
            </>
          ) : undefined
        }
        search={
          tab === "native" ? undefined : (
            <>
              {!manages && <OffLine offers={offers} />}
              {tab === "custom" ? (
                <SearchField
                  key={tab}
                  label="Search custom blocks"
                  shelf={shelf}
                  other="Add from a repository"
                  short="Repository"
                  onOther={repository}
                />
              ) : (
                <SearchField
                  key={tab}
                  label="Search apps"
                  shelf={shelf}
                  other="Add your own app"
                  short="Your own"
                  onOther={own}
                />
              )}
            </>
          )
        }
        foot={
          <Foot
            count={offers.count}
            thing={offers.count > 0 ? offers.things : tab === "external" ? "app" : "block"}
            onAdd={() => {
              offers.addTicked(personal);
              closeOverlay();
            }}
          >
            {manages && tab === "external" && (
              <div className="flex items-center gap-2.5">
                <span className="whitespace-nowrap text-text-2">Add apps for</span>
                <Audience personal={justMe} onChange={setJustMe} />
              </div>
            )}
          </Foot>
        }
      >
        <div className="flex min-h-full flex-col gap-(--space-3)">{list}</div>
        <p role="status" className="sr-only">
          {`${String(offers.count)} ticked`}
        </p>
        {leaving && (
          <Question
            over
            title={`Add ${amount(offers.count, offers.things)}?`}
            text={
              offers.count === 1
                ? "It is ticked, but not added yet."
                : "They are ticked, but not added yet."
            }
            action={`Add ${amount(offers.count, offers.things)}`}
            close={() => setLeaving(undefined)}
            onConfirm={() => {
              offers.addTicked(personal);
              setLeaving(undefined);
              go(leaving);
            }}
          />
        )}
      </ShelfPage>
    );
  }

  return (
    <ShelfWindow holds={form ? "form" : "list"} close={closeOverlay} frame={shelf.frame}>
      {page}
    </ShelfWindow>
  );
}
