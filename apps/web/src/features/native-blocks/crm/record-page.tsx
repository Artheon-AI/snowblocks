import {
  useEffect,
  useEffectEvent,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  type FC,
  type ReactNode,
} from "react";
import { flushSync } from "react-dom";

import { Centred } from "@/components/centred";
import { Button } from "@/components/ui/button";
import { Activity } from "@/features/records/activity";
import { PartRow, type Part } from "@/features/records/part-row";
import { RecordRunLine, type RunShown } from "@/features/records/run-line";
import { Fixed, useSource } from "@/features/records/source";
import { isFree } from "@/lib/focus";
import { useWidth } from "@/lib/narrow";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { useFields, useOf } from "@/sync/records/use-records";
import { CompanyContacts, ContactCount } from "./company-contacts";
import { ContactsOfDeal, DealContactCount } from "./deals/contacts-of-deal";
import { DealHead } from "./deals/deal-head";
import { DealCount, DealsOfRecord } from "./deals/deals-of-record";
import { Details } from "./details";
import { Head } from "./head";
import { InTheTrash } from "./in-the-trash";
import { useCrm } from "./around";
import { allOf, recordKinds } from "./kinds";
import { Overview } from "./overview";
import { OnPage } from "./on-page";
import { useKeys } from "@/features/records/use-keys";

/**
 * What the page of a kind has beside its overview and the activity. The keys can be for something
 * else. No list finds anybody by what is in the trash, and an empty one would say that nobody is there.
 */
const others: Record<RecordKind, (id: string, hasKeys: boolean, isTrashed: boolean) => Part[]> = {
  company: (id, hasKeys, isTrashed) =>
    isTrashed
      ? []
      : [
          {
            name: "Contacts",
            count: <ContactCount company={id} />,
            shows: <CompanyContacts company={id} hasKeys={hasKeys} />,
          },
          dealsOf("company", id),
        ],
  contact: (id, _, isTrashed) => (isTrashed ? [] : [dealsOf("contact", id)]),
  deal: (id) => [
    {
      name: "Contacts",
      count: <DealContactCount deal={id} />,
      shows: <ContactsOfDeal deal={id} />,
    },
  ],
};
const dealsOf = (kind: RecordKind, id: string): Part => ({
  name: "Deals",
  count: <DealCount {...{ kind, id }} />,
  shows: <DealsOfRecord {...{ kind, id }} />,
});
/** What stands below the head, for a kind that has more to say there. */
const below: Partial<Record<RecordKind, FC<{ id: string; isBeside: boolean }>>> = {
  deal: DealHead,
};

type About = {
  kind: RecordKind;
  id: string;
  /** The part that is open. It stays while somebody goes from one record to the next. */
  part: string | undefined;
  setPart: (part: string) => void;
  /** On a page of its own, or over another one. It shows the same in both, by the room it has. */
  under: "page" | "peek";
  /** Another record is open over it, and has the keys. */
  isCovered: boolean;
  /** The page around it has N for something else. */
  isPart?: boolean;
  /** Opens the window with what an agent changed. */
  showRun: (what: RunShown) => void;
  /** Closes the peek, or leads back to where they opened the page. */
  leave: () => void;
  /** Leads to where all of its kind are. */
  toAll: () => void;
};

/** A record of any kind. One in the trash can be read there, and brought back. */
export function RecordPage(about: About) {
  const { kind, id, leave, toAll, under } = about;
  const { records } = useSource();
  const trashedAt = useOf(records, id, () => records.get(id)?.trashed_at ?? undefined);
  const isGone = useOf(records, id, () => records.isGone(kind, id));
  const page = useRef<HTMLDivElement>(null);
  // The button that had the keyboard is gone.
  useEffect(() => {
    if (!trashedAt && document.activeElement === document.body)
      page.current?.focus({ preventScroll: true });
  }, [trashedAt]);
  // Whoever goes to another record while they type leaves the field.
  useEffect(() => () => records.finish(id), [records, id]);
  if (isGone)
    return (
      <Centred role="alert">
        <h2 className="type-title text-lg">
          This {recordKinds[kind].one.toLowerCase()} is not there
        </h2>
        <p className="text-pretty text-text-2">It was erased, or the link is not right.</p>
        <Button
          variant="outline"
          className="max-sm:h-11"
          onClick={under === "peek" ? leave : toAll}
        >
          {under === "peek" ? "Close" : allOf(kind).title}
        </Button>
      </Centred>
    );
  return (
    <div
      ref={page}
      tabIndex={-1}
      data-holds={under === "page" ? "" : undefined}
      className="flex min-h-0 flex-1 flex-col outline-none"
    >
      {trashedAt && <InTheTrash {...{ kind, id, trashedAt, leave }} />}
      <Fixed when={!!trashedAt}>
        <Body key={id} {...about} />
      </Fixed>
    </div>
  );
}

/**
 * What scrolls on the page. It has the keyboard until somebody chooses something, so the arrows
 * scroll. Beside something else that one keeps the keyboard.
 */
function Scroller({
  under,
  isPart,
  className,
  children,
}: Pick<About, "under" | "isPart"> & { className: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const isPage = under === "page";
  useLayoutEffect(() => {
    if (isPage && !isPart && isFree()) box.current!.focus({ preventScroll: true });
  }, [isPage, isPart]);
  return (
    <div
      ref={box}
      {...(isPage && { tabIndex: -1, "data-holds": "", "data-keeps": "part" })}
      className={cn("page-scroll relative min-h-0 flex-1 overflow-y-auto outline-none", className)}
    >
      {children}
    </div>
  );
}

function Body({
  kind,
  id,
  part,
  setPart,
  under,
  isCovered,
  isPart = false,
  showRun,
  leave,
}: About) {
  const { records, canEdit } = useSource();
  const { more, hasTaskLine, begins: beginsHere } = useCrm();
  const { fields, failed } = useFields(records, kind);
  const isRead = useOf(records, id, () => !!records.get(id));
  const isTrashed = useOf(records, id, () => !!records.get(id)?.trashed_at);
  const box = useRef<HTMLDivElement>(null);
  const width = useWidth(box, 1000);
  const place = useId();
  const what = recordKinds[kind].one.toLowerCase();
  /** What somebody can begin from the top of the page, each in its part. */
  const begins =
    canEdit && isRead && !isTrashed
      ? more.flatMap(({ name: part, begins: one }) => {
          if (!one) return [];
          const begin = () => {
            if ("begin" in one) {
              one.begin(records, { kind, id });
              return setPart(part);
            }
            const line = () => box.current?.querySelector<HTMLElement>(`[data-line="${one.line}"]`);
            // A phone shows its keyboard only for what happens at once.
            if (!line()) flushSync(() => setPart(part));
            line()?.focus();
          };
          return [{ ...one, begin }];
        })
      : [];
  // What is open over it has the keys.
  useKeys(
    isCovered ? {} : Object.fromEntries(begins.map(({ key, begin }) => [key, begin])),
    under === "peek",
  );
  const toLine = useEffectEvent(() => begins.find((one) => "line" in one)?.begin());
  const hasLine = !isCovered && begins.some((one) => "line" in one);
  useLayoutEffect(
    () => (hasLine ? hasTaskLine(() => toLine()) : undefined),
    [hasLine, hasTaskLine],
  );
  const beginOne = useEffectEvent((kind: string) => {
    const one = begins.find((one) => "kind" in one && one.kind === kind);
    one?.begin();
    return !!one;
  });
  useLayoutEffect(
    () => (isCovered ? undefined : beginsHere((kind) => beginOne(kind))),
    [isCovered, beginsHere],
  );
  const onPage = useMemo(
    () => ({ isCovered, isPart, isInPeek: under === "peek" }),
    [isCovered, isPart, under],
  );
  // However wide somebody makes it, a peek stays one column.
  const isNarrow = under === "peek" || width < 700;
  /** A part shows its beginning, however far they had scrolled in the one before. */
  function turnTo(part: string) {
    flushSync(() => setPart(part));
    const shown = box.current?.querySelector<HTMLElement>("[role=tabpanel]");
    const scrolled = shown?.closest(".page-scroll");
    if (!shown || !scrolled) return;
    // In one column the names of the parts stay on top, and the head above them as it is.
    const names = isNarrow ? (shown.previousElementSibling as HTMLElement) : undefined;
    const start = names ? shown.offsetTop - names.offsetHeight : 0;
    scrolled.scrollTop = Math.min(scrolled.scrollTop, start);
  }
  /** The button that led there goes with the part it stood in, so they go on from its name. */
  function goToPart(part: string) {
    turnTo(part);
    box.current?.querySelector<HTMLElement>("[role=tab][aria-selected=true]")?.focus();
  }
  const shows = () => {
    if (!fields && failed)
      return (
        <Centred role="alert">
          <h2 className="type-title text-lg">Could not load this {what}</h2>
          <Button
            variant="outline"
            className="max-sm:h-11"
            onClick={() => void records.learn(kind)}
          >
            Retry
          </Button>
        </Centred>
      );
    if (!isRead || !fields)
      return (
        <p role="status" className="p-(--space-4) text-text-3">
          Loading…
        </p>
      );
    const details = <Details {...{ kind, id, fields }} />;
    const parts: Part[] = [
      {
        name: "Overview",
        shows: <Overview {...{ kind, id, isTrashed }} isBeside={!isNarrow} go={goToPart} />,
      },
      ...(isNarrow ? [{ name: "Details", shows: details }] : []),
      { name: "Activity", shows: <Activity about={{ kind, id }} empty="Nothing here yet." /> },
      // The keys are for the page, and not for what is over it or under it.
      ...others[kind](id, under === "page" && !isCovered && !isPart, isTrashed),
      // A record in the trash keeps what was written about it.
      ...more.map(({ name, Count, Shows }) => ({
        ...{ name, count: <Count id={id} />, shows: <Shows id={id} /> },
      })),
    ];
    const open = parts.find(({ name }) => name === part) ?? parts[0]!;
    const Below = below[kind];
    const run = !isTrashed && <RecordRunLine {...{ kind, id }} show={showRun} />;
    const head = (
      <>
        <Head {...{ kind, id, under, leave, begins }} wide={!isNarrow} />
        {isNarrow && run}
        {Below && <Below id={id} isBeside={!isNarrow || open.name === "Details"} />}
      </>
    );
    const row = {
      ...{ id: place, label: `Parts of this ${what}`, parts, open: open.name, choose: turnTo },
    };
    const shown = { id: place, role: "tabpanel", "aria-label": open.name };
    if (isNarrow)
      return (
        <Scroller {...{ under, isPart }} className="@container">
          <div className="flex flex-col gap-(--space-5) px-(--space-5) pt-(--space-6) pb-(--space-4)">
            {head}
          </div>
          <PartRow {...row} className="px-(--space-5)" />
          <div {...shown} className="px-(--space-5) pt-(--space-6) pb-(--space-10)">
            {open.shows}
          </div>
        </Scroller>
      );
    return (
      <>
        <div className="@container flex shrink-0 flex-col gap-(--space-4) border-b border-hair px-(--space-6) py-(--space-5)">
          {head}
        </div>
        <div className="flex min-h-0 flex-1">
          <div className="@container flex min-w-0 flex-1 flex-col">
            <PartRow {...row} className="px-(--space-6)" />
            <Scroller
              {...{ under, isPart }}
              className="px-(--space-6) pt-(--space-5) pb-(--space-10)"
            >
              <div className="mx-auto flex max-w-3xl flex-col gap-(--space-5)">
                {run}
                <div {...shown}>{open.shows}</div>
              </div>
            </Scroller>
          </div>
          <aside
            aria-label="Details"
            data-keeps="details"
            className={cn(
              "page-scroll relative shrink-0 overflow-y-auto border-l border-hair",
              width < 860 ? "w-72 p-(--space-4)" : "w-80 p-(--space-5)",
            )}
          >
            {details}
          </aside>
        </div>
      </>
    );
  };
  return (
    <OnPage value={onPage}>
      <div ref={box} className="flex min-h-0 flex-1 flex-col">
        {shows()}
      </div>
    </OnPage>
  );
}
