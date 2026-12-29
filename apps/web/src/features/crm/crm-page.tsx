import { useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { ChangesPage } from "@/features/records/changes-page";
import { useUndoLast } from "@/features/records/messages";
import { PeekFrame, ViewSettings, type ViewDefault } from "@/features/records/peek";
import { useSource } from "@/features/records/source";
import { useAsked, type Views } from "@/features/records/table/views";
import type { Navigation } from "@/features/tabs/use-navigation";
import { useNarrow } from "@/lib/narrow";
import { changesIn, recordIn, viewOf, type Peek } from "@/lib/place";
import type { RecordsOfPage } from "@/sync/records/records";
import { useOf } from "@/sync/records/use-records";
import { useCrm } from "./around";
import { recordKinds } from "./kinds";
import { RecordPage } from "./record-page";
import { RecordsPage } from "./records-page";
import { Stepper } from "./stepper";
import { useUndoKey } from "./use-keys";

type Props = {
  nav: Navigation;
  views: Views;
  /** The end of the header, and the place beside the page. Missing until they are drawn. */
  headEnd: HTMLElement | null;
  side: HTMLElement | null;
  /** A window lies over all of it. */
  covered: boolean;
  /** Opens the window with what was deleted. */
  trash: () => void;
};

/** Every page of the CRM, with the record that is open over it. */
export function CrmPage({
  records,
  ...props
}: Props & {
  /** Missing until this membership has its records. */
  records: RecordsOfPage | undefined;
}) {
  return records ? <Pages {...props} /> : null;
}

function Pages({ nav, views, headEnd, side, covered, trash }: Props) {
  const { canEdit } = useSource();
  const { trail, isAdding } = useCrm();
  const isNarrow = useNarrow();
  const undoLast = useUndoLast();
  useUndoKey(canEdit ? undoLast : undefined);
  const { active: tab, tables, arrange } = nav;
  const { place, peek } = nav.tab;
  const record = recordIn(place);
  const view = viewOf(place);
  /** The kind of the table, where there is one. */
  const shown = view === "company" ? "company" : "contact";
  const asked = useAsked(views, tab, shown);
  /** The part of a record that they look at, which stays while they go from one to the next. */
  const [partOfPage, setPartOfPage] = useState<string>();
  const [partOfPeek, setPartOfPeek] = useState<string>();
  const page = useRef<HTMLDivElement>(null);
  const settings: ViewDefault = {
    opens: tables[view]?.opens ?? "side",
    setOpens: (opens) => arrange(view, { opens }),
  };
  const isAway = covered || isAdding;
  const changes = changesIn(place);
  const open = peek && recordIn(peek.place);
  return (
    <>
      <div ref={page} tabIndex={-1} className="flex min-h-0 flex-1 flex-col outline-none">
        {changes || place === "crm-changes" ? (
          <ChangesPage key={place} id={changes} />
        ) : record ? (
          <RecordPage
            {...record}
            part={partOfPage}
            setPart={setPartOfPage}
            under="page"
            isCovered={!!peek}
            leave={() => nav.go(recordKinds[record.kind].page)}
          />
        ) : (
          <RecordsPage
            // Each tab looks for something else.
            key={`${tab} ${shown}`}
            kind={shown}
            layout={tables[shown]}
            arrange={(change) => arrange(shown, change)}
            asked={asked}
            ask={(change) => views.ask(tab, shown, change)}
            start={views.spot(tab, shown)}
            leave={(spot) => views.leave(tab, shown, spot)}
            opened={open?.kind === shown ? open.id : undefined}
            closePeek={peek && nav.closePeek}
            trash={trash}
          />
        )}
      </div>
      {headEnd &&
        createPortal(
          record ? (
            <Stepper
              {...record}
              trail={trail(record.kind)}
              as="page"
              // The keys are for the record in front.
              isSilent={!!peek}
            />
          ) : (
            !isNarrow && <ViewSettings {...settings} />
          ),
          headEnd,
        )}
      {side &&
        open &&
        createPortal(
          <Over
            {...{ nav, peek, isAway, open }}
            view={settings}
            under={() =>
              page.current?.querySelector<HTMLElement>(`[role=grid], [id="line-${open.id}"]`) ??
              page.current
            }
            stepper={<Stepper {...open} trail={trail(open.kind)} as={peek.as} isInPeek />}
          >
            <RecordPage
              {...open}
              part={partOfPeek}
              setPart={setPartOfPeek}
              under="peek"
              isCovered={false}
              leave={nav.closePeek}
            />
          </Over>,
          side,
        )}
    </>
  );
}

/** The record that is open over the page. */
function Over({
  nav,
  peek,
  open,
  children,
  isAway,
  ...frame
}: {
  nav: Navigation;
  peek: Peek;
  open: NonNullable<ReturnType<typeof recordIn>>;
  isAway: boolean;
  view: ViewDefault;
  under: () => HTMLElement | null;
  stepper: ReactNode;
  children: ReactNode;
}) {
  const { records, open: openRecord } = useSource();
  const { trail } = useCrm();
  const { one } = recordKinds[open.kind];
  // A link can have the ID of another kind.
  const name = useOf(records, open.id, () =>
    records.isGone(open.kind, open.id) ? undefined : records.called(open.id),
  );
  const label = name || one;
  return (
    <PeekFrame
      {...{ ...frame, label }}
      as={peek.as}
      away={isAway}
      back={nav.peekBack}
      forward={nav.peekForward}
      close={nav.closePeek}
      change={(mode) => {
        if (mode !== "tab") return void nav.open(peek.place, { as: mode });
        // The other tab goes on in the same list.
        openRecord(open.kind, open.id, { separate: true, from: trail(open.kind)?.query });
      }}
    >
      {children}
    </PeekFrame>
  );
}
