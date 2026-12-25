// PROTOTYPE ONLY. Three ways to browse the apps, for the "Browse apps" tweak. All of them show the
// same offers and all are searched the same way: the results are always the list.
import { ChevronLeft, LayoutGrid, Plus } from "lucide-react";
import { useState, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { JOBS, type JobId } from "../apps";
import { NATIVE_BLOCKS } from "../data";
import { useDevice } from "../nav";
import { End, OfferButton, type Offer, type Offers } from "./adding";

const OFF = "Off your rail";
const NATIVE = "Built by Snowblocks";

type BrowseProps = {
  offers: Offers;
  /** Opens the form for an app that is not listed. */
  addOwn: () => void;
};

// ---------------------------------------------------------------- one list

/**
 * A row is one line, so the list reads like an index: what it is, a word on it, and the plus. In
 * a narrow window the words move under the name.
 */
function OfferRow({ offer, end }: { offer: Offer; end?: ReactNode }) {
  return (
    <OfferButton
      offer={offer}
      className="grid min-h-(--menu-h) w-full grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 rounded-lg px-2 text-left max-sm:min-h-13 max-sm:py-1.5"
    >
      <span className="contents sm:hidden">{offer.icon("md")}</span>
      <span className="hidden sm:contents">{offer.icon("sm")}</span>
      <span className="flex min-w-0 items-baseline gap-3 max-sm:flex-col max-sm:gap-0">
        <span className="max-w-full shrink-0 truncate font-medium sm:w-44">{offer.name}</span>
        <span className="max-w-full min-w-0 truncate text-text-2 max-sm:text-xs">
          {offer.about}
        </span>
      </span>
      <span className="flex items-center gap-3">
        {end}
        <End state={offer.state} />
      </span>
    </OfferButton>
  );
}

/**
 * The heading stands beside its rows and not above them, so a job with one app reads as well as a
 * job with six. In a narrow window it moves to the end of the first row.
 */
export function OfferGroup({ title, offers }: { title: string; offers: Offer[] }) {
  if (offers.length === 0) return null;
  return (
    <section
      aria-label={title}
      className="grid gap-x-2 border-hair py-(--space-1-5) not-first:border-t sm:grid-cols-[7rem_minmax(0,1fr)]"
    >
      <h3 className="flex min-h-(--menu-h) items-center self-start pl-2 text-text-2 sm:sticky sm:top-0 max-sm:hidden">
        {title}
      </h3>
      <ul className="flex min-w-0 flex-col">
        {offers.map((offer, index) => (
          <li key={offer.id}>
            <OfferRow
              offer={offer}
              end={index === 0 && <span className="text-xs text-text-3 sm:hidden">{title}</span>}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

function BrowseList({ offers }: BrowseProps) {
  return (
    <div className="px-(--space-2) pb-(--space-2) sm:px-(--space-3)">
      <OfferGroup title={OFF} offers={offers.off} />
      <OfferGroup title="Snowblocks" offers={offers.native} />
      {JOBS.map((job) => (
        <OfferGroup
          key={job.id}
          title={job.name}
          offers={offers.apps.filter(({ app }) => app.job === job.id)}
        />
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- a grid of logos

/** Blocks beside the logos: a few words in a line, however many there are. */
function OfferChips({
  title,
  offers,
  inline = false,
}: {
  title: string;
  offers: Offer[];
  /** The title stands in the line too. */
  inline?: boolean;
}) {
  if (offers.length === 0) return null;
  return (
    <section
      aria-label={title}
      className={cn("flex min-w-0 gap-(--space-2)", inline ? "items-center gap-x-4" : "flex-col")}
    >
      <h3 className="shrink-0 text-text-2">{title}</h3>
      <ul className="flex min-w-0 flex-wrap gap-1.5">
        {offers.map((offer) => (
          <li key={offer.id} className="min-w-0">
            <OfferButton
              offer={offer}
              className="flex h-(--ctl-lg) items-center gap-2 rounded-lg border border-hair-2 pr-2.5 pl-1.5"
            >
              {offer.icon("sm")}
              <span className="truncate font-medium">{offer.name}</span>
              <End state={offer.state} className="ml-1" />
            </OfferButton>
          </li>
        ))}
      </ul>
    </section>
  );
}

function BrowseGrid({ offers }: BrowseProps) {
  const blocks = offers.off.length + offers.native.length > 0;
  return (
    <div className="flex flex-col gap-(--space-5) px-(--space-4) py-(--space-4) sm:px-(--space-5)">
      {blocks && (
        <div className="flex flex-wrap gap-x-(--space-8) gap-y-(--space-4)">
          <OfferChips title={OFF} offers={offers.off} />
          <OfferChips title={NATIVE} offers={offers.native} />
        </div>
      )}
      <section aria-label="Apps" className="flex flex-col gap-(--space-2)">
        {blocks && <h3 className="text-text-2">Apps you already use</h3>}
        <ul className="-mx-2 grid grid-cols-4 gap-y-1 sm:grid-cols-6">
          {offers.apps.map((offer) => (
            <li key={offer.id} className="flex">
              <OfferButton
                offer={offer}
                className="flex w-full flex-col items-center gap-1.5 rounded-xl px-1 pt-(--space-2-5) pb-(--space-2) text-center"
              >
                <span className="relative">
                  {offer.icon("rail")}
                  {offer.state !== "add" && (
                    <span className="absolute -right-1.5 -bottom-1.5 grid size-5 place-items-center rounded-full bg-popover">
                      <Check state={offer.state} />
                    </span>
                  )}
                </span>
                <span className="flex w-full flex-col">
                  <span className="truncate font-medium">{offer.short}</span>
                  <span className="truncate text-xs text-text-2">
                    {offer.state === "fresh" ? (
                      <span className="underline underline-offset-3">Undo</span>
                    ) : (
                      offer.job
                    )}
                  </span>
                </span>
              </OfferButton>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function Check({ state }: { state: Offer["state"] }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden className="size-4">
      <circle
        cx="8"
        cy="8"
        r="8"
        className={state === "fresh" ? "fill-mark-green" : "fill-text-3"}
      />
      <path
        d="m4.8 8.3 2.2 2.2 4.3-4.6"
        className="fill-none stroke-popover"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

// ---------------------------------------------------------------- jobs beside their apps

type Shelf = { id: JobId; name: string; about: string; native?: Offer; apps: Offer[] };

const EVERYDAY = "Email, files, chat and whatever else is open all day";

const useShelves = (offers: Offers): Shelf[] =>
  JOBS.map((job): Shelf => {
    const native = offers.nativeOf(job.id);
    return {
      id: job.id,
      name: job.name,
      about: (NATIVE_BLOCKS[job.id]?.about ?? EVERYDAY).replace(/\.$/, ""),
      ...(native ? { native } : {}),
      apps: offers.apps.filter(({ app }) => app.job === job.id),
    };
  });

/** The first logos of a job, so its row shows what is in it. */
function Peek({ offers }: { offers: Offer[] }) {
  const shown = offers.slice(0, 3);
  return (
    <span aria-hidden className="ml-auto flex shrink-0 items-center gap-0.5">
      {shown.map((offer) => (
        <span key={offer.id}>{offer.icon("xs")}</span>
      ))}
    </span>
  );
}

function BrowseJobs({ offers, addOwn }: BrowseProps) {
  const shelves = useShelves(offers);
  const phone = useDevice() === "phone";
  const [picked, setPicked] = useState<JobId | null>(phone ? null : "leads");
  const shelf = shelves.find((entry) => entry.id === picked);
  const list = (
    <nav
      aria-label="Jobs"
      className="flex shrink-0 flex-col gap-px overflow-y-auto p-(--space-2) sm:w-56 sm:border-r sm:border-hair"
    >
      {shelves.map((entry) => {
        const Icon = NATIVE_BLOCKS[entry.id]?.icon ?? LayoutGrid;
        return (
          <button
            key={entry.id}
            type="button"
            aria-current={entry.id === picked ? "true" : undefined}
            onClick={() => setPicked(entry.id)}
            className="flex min-h-(--ctl-lg) w-full items-center gap-2.5 rounded-lg px-2.5 text-left text-text-2 outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid aria-[current=true]:bg-(--wash-on) aria-[current=true]:font-medium aria-[current=true]:text-foreground max-sm:min-h-11 max-sm:text-foreground"
          >
            <Icon aria-hidden className="size-4 shrink-0 text-icon" />
            <span className="truncate">{entry.name}</span>
            <Peek offers={entry.apps} />
          </button>
        );
      })}
    </nav>
  );
  const pane = shelf && (
    <div className="flex min-w-0 flex-1 flex-col overflow-y-auto p-(--space-2) sm:p-(--space-3)">
      {phone && (
        <button
          type="button"
          onClick={() => setPicked(null)}
          className="flex h-(--ctl) items-center gap-1.5 self-start rounded-lg pr-3 pl-1 text-text-2"
        >
          <ChevronLeft className="size-4" aria-hidden />
          All jobs
        </button>
      )}
      <div className="flex flex-col gap-0.5 px-2 pt-(--space-1-5) pb-(--space-2-5)">
        <h3 className="type-title text-base">{shelf.name}</h3>
        <p className="text-pretty text-text-2">{shelf.about}</p>
      </div>
      <ul className="flex flex-col">
        {[...(shelf.native ? [shelf.native] : []), ...shelf.apps].map((offer) => (
          <li key={offer.id}>
            <OfferButton
              offer={offer}
              className="flex min-h-14 w-full items-center gap-3 rounded-lg px-2 py-(--space-1-5) text-left"
            >
              {offer.icon("rail")}
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium">{offer.name}</span>
                <span className="truncate text-text-2">
                  {offer.job === "Snowblocks" ? "Built by Snowblocks" : offer.about}
                </span>
              </span>
              <End state={offer.state} />
            </OfferButton>
          </li>
        ))}
        <li>
          <button
            type="button"
            data-can-add
            onClick={addOwn}
            className="group/offer flex min-h-14 w-full items-center gap-3 rounded-lg px-2 py-(--space-1-5) text-left outline-none hover:bg-(--wash-hover) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring focus-visible:outline-solid"
          >
            <span
              aria-hidden
              className="grid size-10 shrink-0 place-items-center rounded-(--r-tile) border border-dashed border-hair-3 text-icon group-hover/offer:text-foreground"
            >
              <Plus className="size-4" />
            </span>
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate font-medium">Add your own app</span>
              <span className="truncate text-text-2">Anything that has an address</span>
            </span>
          </button>
        </li>
      </ul>
    </div>
  );
  const off = offers.off.length > 0 && (
    <div className="shrink-0 border-b border-hair px-(--space-4) py-(--space-2-5) sm:px-(--space-5)">
      <OfferChips title={OFF} offers={offers.off} inline />
    </div>
  );
  if (phone)
    return (
      pane ?? (
        <>
          {off}
          {list}
        </>
      )
    );
  return (
    <div className="flex h-full min-h-0 flex-col">
      {off}
      <div className="flex min-h-0 flex-1">
        {list}
        {pane}
      </div>
    </div>
  );
}

export const BROWSE: Record<string, (props: BrowseProps) => ReactNode> = {
  list: BrowseList,
  grid: BrowseGrid,
  jobs: BrowseJobs,
};

/** What a search finds, whichever way the apps are browsed. */
export function Found({ found }: { found: Offer[] }) {
  return (
    <ul className={cn("flex flex-col px-(--space-2) py-(--space-2) sm:px-(--space-3)")}>
      {found.map((offer) => (
        <li key={offer.id}>
          <OfferRow offer={offer} end={<span className="text-xs text-text-3">{offer.job}</span>} />
        </li>
      ))}
    </ul>
  );
}
