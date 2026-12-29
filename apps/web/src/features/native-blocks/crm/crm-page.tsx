import { useEffect, useEffectEvent, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { ChangesPage } from "@/features/records/changes-page";
import { useUndoLast } from "@/features/records/messages";
import { PeekFrame } from "@/features/records/peek";
import { useSource } from "@/features/records/source";
import { useAsked, type Views } from "@/features/records/table/views";
import { useScene } from "@/features/records/use-scene";
import type { Navigation } from "@/features/tabs/use-navigation";
import { changesIn, recordIn, viewOf } from "@/lib/place";
import type { RecordsOfPage } from "@/sync/records/records";
import { useOf } from "@/sync/records/use-records";
import { useCrm } from "./around";
import { recordKinds } from "./kinds";
import { RecordPage } from "./record-page";
import { RecordsPage } from "./records-page";
import { Stepper } from "./stepper";
import { useLeaveKey, useUndoKey } from "./use-keys";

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

/** Every page of the CRM, with the record that is open beside it. */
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
  const undoLast = useUndoLast();
  useUndoKey(canEdit ? undoLast : undefined);
  const { active: tab, tables, arrange } = nav;
  const { place, peek, step } = nav.tab;
  const record = recordIn(place);
  /** The kind of the table, where there is one. */
  const shown = viewOf(place) === "company" ? "company" : "contact";
  const asked = useAsked(views, tab, shown);
  const { way } = views;
  /** The part of a record that they look at, which stays while they go from one to the next. */
  const [partOfPage, setPartOfPage] = useState(way.kept.scenes[step]?.part);
  const [partOfPeek, setPartOfPeek] = useState<string>();
  const [lastStep, setLastStep] = useState(step);
  if (lastStep !== step) {
    setLastStep(step);
    const before = way.kept.scenes[step];
    if (before) setPartOfPage(before.part);
  }
  const page = useRef<HTMLDivElement>(null);
  useScene(page, way, { step, place, part: partOfPage });
  const isAway = covered || isAdding;
  const changes = changesIn(place);
  const open = peek && recordIn(peek);
  const toAll = record && (() => void nav.go(recordKinds[record.kind].page));
  const leave = record && (() => nav.leave(recordKinds[record.kind].page));
  useLeaveKey(peek || isAway ? undefined : leave);
  return (
    <>
      <div
        ref={page}
        tabIndex={-1}
        data-holds=""
        className="flex min-h-0 flex-1 flex-col outline-none"
      >
        {changes || place === "crm-changes" ? (
          <ChangesPage key={place} id={changes} />
        ) : record ? (
          <RecordPage
            {...record}
            part={partOfPage}
            setPart={setPartOfPage}
            under="page"
            isCovered={!!peek}
            leave={leave!}
            toAll={toAll!}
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
            closePeek={peek && (() => nav.closePeek())}
            trash={trash}
          />
        )}
      </div>
      {headEnd &&
        record &&
        createPortal(
          <Stepper
            {...record}
            trail={trail("page", record.kind)}
            // The keys are for the record in front.
            isSilent={!!peek}
          />,
          headEnd,
        )}
      {side &&
        open &&
        createPortal(
          <Over
            {...{ nav, isAway, open }}
            isBack={!!way.kept.scenes[step]}
            under={() =>
              page.current?.querySelector<HTMLElement>(`[role=grid], [id="line-${open.id}"]`) ??
              page.current
            }
          >
            <RecordPage
              {...open}
              part={partOfPeek}
              setPart={setPartOfPeek}
              under="peek"
              isCovered={false}
              leave={() => nav.closePeek()}
              toAll={() => nav.closePeek()}
            />
          </Over>,
          side,
        )}
    </>
  );
}

/** The record that is open beside the page. */
function Over({
  nav,
  open: { kind, id },
  under,
  children,
  isAway,
  isBack,
}: {
  nav: Navigation;
  open: NonNullable<ReturnType<typeof recordIn>>;
  isAway: boolean;
  isBack: boolean;
  under: () => HTMLElement | null;
  children: ReactNode;
}) {
  const { records, open } = useSource();
  const trail = useCrm().trail("beside", kind);
  // A link can have the ID of another kind.
  const name = useOf(records, id, () =>
    records.isGone(kind, id) ? undefined : records.called(id),
  );
  const isTrashed = useOf(records, id, () => !!records.get(id)?.trashed_at);
  const close = useEffectEvent(() => nav.closePeek(true));
  useEffect(() => {
    if (isTrashed) close();
  }, [isTrashed]);
  return (
    <PeekFrame
      {...{ under }}
      label={name || recordKinds[kind].one}
      stepper={<Stepper {...{ kind, id, trail }} isInPeek />}
      away={isAway}
      width={nav.besideWidth}
      resize={nav.resizeBeside}
      isBack={isBack}
      close={() => nav.closePeek()}
      // The page goes on in the same list.
      open={() =>
        open(kind, id, {
          from: trail && { query: trail.query, fixed: trail.fixed },
        })
      }
    >
      {children}
    </PeekFrame>
  );
}
