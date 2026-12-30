import { Toast } from "@base-ui/react/toast";
import { X } from "lucide-react";
import { useEffect, useMemo, useRef, type ReactNode } from "react";

import { calledAmong } from "@/components/person";
import { buttonVariants } from "@/components/ui/button";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import type { Act, Kept } from "@/sync/records/act";
import { isThere } from "@/sync/records/acts";
import type { RecordsOfPage } from "@/sync/records/records";
import { idsOf } from "@/sync/records/steps";
import { useActs, useShown } from "@/sync/records/use-records";
import { numbered, small } from "./changes";
import { useCount } from "./record-mark";
import { NameOf } from "./record-link";
import { personIn, useSource } from "./source";
import { removed } from "./notice";
import { howMany, StayedValue } from "./stayed";
import { whoIs } from "./who";

/** What a message is about: something that this person did, or that there was nothing to undo. */
type About = { act?: string; said?: string; why?: string | undefined; step?: string | undefined };
/** So long a message stays. Pointing at it, or having the keyboard in it, holds it. */
const LONG_ENOUGH = 10_000;
const NOTHING = "nothing-to-undo";
/** What was done with a button, of which there is one message at a time. */
const SAID = "said";

/** What was said of each act already, so that nobody hears it again on the next page. */
const saidOf = new WeakMap<RecordsOfPage, Map<string, Act["state"]>>();
function isNews(records: RecordsOfPage, { id, does, state, what }: Act) {
  // Its card says that it is not saved, and another order of a column is seen by itself.
  if (does === "move" && (state === "unknown" || (state === "done" && what.did === "placed")))
    return false;
  const said = saidOf.get(records) ?? new Map<string, Act["state"]>();
  saidOf.set(records, said);
  if (said.get(id) === state) return false;
  // Under way it has nothing to say, unless its message is there already.
  if (state === "stopped" || (state === "waiting" && does !== "undo")) return false;
  if (state === "doing" && !said.has(id)) return false;
  said.set(id, state);
  return true;
}
/** Whether somebody has to read it, and not only may. */
const needsReading = ({ state, undone, kept }: Act) =>
  state !== "done" || !!undone?.stayed_count || !!kept;

const isMove = ({ did }: Act["what"]) => did === "moved" || did === "placed";
/**
 * Whether something after it made its message wrong: it was taken back, wherever somebody pressed
 * that, or a record that it names went to the trash or came back since.
 */
function isOutdated(act: Act, acts: Act[]) {
  const ids = idsOf(act.what);
  return acts.slice(acts.indexOf(act) + 1).some(
    ({ state, does, target, what }) =>
      state === "done" &&
      (does === "undo"
        ? (!!act.change && target === act.change) ||
          // One of these is enough, and a card that moved again is not where the older one says.
          (act.does === "undo" && !needsReading(act)) ||
          (isMove(act.what) && isMove(what) && idsOf(what).some((id) => ids.includes(id)))
        : does !== "add" &&
          // What a record says can be taken back wherever it is, and says nothing about where that is.
          ![what.did, act.what.did].some((did) => did === "set" || did === "placed") &&
          (what.did === "moved") === (act.what.did === "moved") &&
          idsOf(what).some((id) => ids.includes(id))),
  );
}

/** Takes back what this person did last, and says so, or that there is nothing. */
export function useUndoLast() {
  const { records } = useSource();
  const { add } = Toast.useToastManager<About>();
  return () => {
    if (!records.undoLast()) add({ id: NOTHING, data: {}, timeout: LONG_ENOUGH });
  };
}

/** Says something also where there are no records yet. */
export function useTell() {
  const { add } = Toast.useToastManager<About>();
  return (
    said: string,
    { step, why }: { step?: string | undefined; why?: string | undefined } = {},
  ) => void add({ id: SAID, data: { said, step, why }, timeout: LONG_ENOUGH });
}
/** Says that something was done where nobody sees it by itself. A change has an Undo beside it. */
export function useSay() {
  const { records } = useSource();
  const tell = useTell();
  return (said: string, { isChange, why }: { isChange?: boolean; why?: string } = {}) =>
    tell(said, { step: isChange ? records.lastStep() : undefined, why });
}
/** Puts a text where somebody can paste it from, and says so. */
export function useCopied() {
  const say = useSay();
  return (text: string, said: string) =>
    void navigator.clipboard.writeText(text).then(
      () => say(said),
      () => say("Could not copy"),
    );
}

/** Says what became of everything that this person did, wherever they went meanwhile. */
export function Messages() {
  const { records, open } = useSource();
  const acts = useActs(records);
  const { toasts, add, close } = Toast.useToastManager<About>();
  useEffect(() => {
    for (const act of acts)
      if (isOutdated(act, acts)) close(act.id);
      else if (isNews(records, act))
        add({ id: act.id, data: { act: act.id }, timeout: needsReading(act) ? 0 : LONG_ENOUGH });
  }, [records, acts, add, close]);
  const shown = useRef(toasts);
  useEffect(() => void (shown.current = toasts), [toasts]);
  // Its Undo is about what they did last, so it goes with the next thing that they do.
  useEffect(
    () =>
      records.watchMade(() => {
        const said = shown.current.find(({ id }) => id === SAID);
        if (said?.data?.step && said.data.step !== records.lastStep()) close(SAID);
      }),
    [records, close],
  );
  // The messages go with the page. What nobody read or dismissed is there again on the next one.
  useEffect(
    () => () => {
      for (const { id, transitionStatus } of shown.current) {
        const act = records.acts().find((one) => one.id === id);
        if (act && needsReading(act) && transitionStatus !== "ending")
          saidOf.get(records)?.delete(id);
      }
    },
    [records],
  );
  return (
    <Toast.Portal>
      <Toast.Viewport className="fixed inset-x-2 bottom-12 z-60 flex flex-col items-center gap-2 outline-none sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-96">
        {toasts.map((toast) => {
          const act = acts.find(({ id }) => id === toast.data?.act);
          return (
            <Toast.Root
              key={toast.id}
              toast={toast}
              swipeDirection="down"
              // More than fit wait until there is room, as nothing in them can be pressed.
              className="w-full data-limited:hidden"
            >
              {act ? (
                <Message act={act} />
              ) : toast.data?.said ? (
                <Bar
                  actions={
                    toast.data.step && (
                      <Action
                        act={() => {
                          close(SAID);
                          if (records.lastStep() === toast.data?.step) records.undoLast();
                        }}
                      >
                        Undo
                      </Action>
                    )
                  }
                >
                  {toast.data.said}
                  {toast.data.why && <p className="text-text-2">{toast.data.why}</p>}
                </Bar>
              ) : (
                toast.id === NOTHING && (
                  <Bar
                    actions={
                      <Action
                        act={() => {
                          close(NOTHING);
                          open("changes", "");
                        }}
                      >
                        Recent changes
                      </Action>
                    }
                  >
                    Nothing to undo
                  </Bar>
                )
              )}
            </Toast.Root>
          );
        })}
      </Toast.Viewport>
    </Toast.Portal>
  );
}

function Bar({ children, actions }: { children: ReactNode; actions?: ReactNode }) {
  return (
    <Toast.Content className="flex items-center gap-1 rounded-xl border border-hair-2 bg-popover py-1.5 pr-1.5 pl-3 shadow-(--sh-toast)">
      <Toast.Title render={<div />} className="min-w-0 flex-1 text-pretty wrap-anywhere">
        {children}
      </Toast.Title>
      {actions}
      <Toast.Close
        aria-label="Dismiss"
        className="grid size-(--ctl-sm) shrink-0 place-items-center rounded-lg text-icon hover:bg-(--wash-on) hover:text-foreground max-sm:size-11"
      >
        <X aria-hidden className="size-4" />
      </Toast.Close>
    </Toast.Content>
  );
}
function Action({ children, act }: { children: string; act: () => void }) {
  return (
    <button
      type="button"
      className={cn(buttonVariants({ variant: "outline", size: "sm" }), "shrink-0 max-sm:h-11")}
      onClick={act}
    >
      {children}
    </button>
  );
}

function Message({ act }: { act: Act }) {
  const { records, canEdit, open } = useSource();
  const { close } = Toast.useToastManager();
  const { what, does, target, state, unsaved, change, undone, taken, kept = [] } = act;
  const [one, ...more] = idsOf(what);
  const id = what.did === "edited" ? what.at.id : more.length ? undefined : one;
  const others = [...(undone?.stayed ?? []), ...(taken ?? []).flatMap(({ has }) => has ?? [])];
  const { brought } = act;
  const ids = [id, brought?.id, ...others.map((one) => one.id)].filter(Boolean).join(" ");
  useShown(
    records,
    useMemo(() => (ids ? ids.split(" ") : []), [ids]),
  );
  const go = (does: () => void) => () => {
    close(act.id);
    does();
  };
  /** The page of a run or of a large change names what stayed, one by one. */
  const isLarge = does === "undo" && (what.did === "run" || what.did === "save");
  return (
    <Bar
      actions={
        <>
          {canEdit && "to" in what && kept.some(({ now }) => now) && (
            <Action act={go(() => records.moveAgain(act.id))}>
              {`Move to ${records.optionName(what, what.to)}`}
            </Action>
          )}
          {state === "done" && change && canEdit && (
            <Action act={go(() => records.undo(change, what))}>Undo</Action>
          )}
          {state === "unknown" && <Action act={records.askAgain}>Try again</Action>}
          {isLarge && target && (undone?.stayed_count ?? 0) > 1 && (
            <Action act={go(() => open("changes", target))}>Show</Action>
          )}
          {unsaved && (
            <Action act={go(() => open(unsaved.kind as RecordKind, unsaved.id))}>Show</Action>
          )}
        </>
      }
    >
      <Words act={act} />
      {brought && (
        <p className="text-text-2">
          With the {brought.kind} <NameOf id={brought.id} missing={`an erased ${brought.kind}`} />
        </p>
      )}
    </Bar>
  );
}

/** What an act comes down to once it is done. */
function Outcome({ act }: { act: Act }) {
  const { records } = useSource();
  const { what, does, isAgain, undone } = act;
  switch (what.did) {
    case "added":
    case "deleted":
    case "restored": {
      const name = <NameOf id={what.id} missing={`An erased ${what.kind}`} />;
      if (does === "add") return act.says ?? <>{name} is added</>;
      return isThere(act) ? <>{name} is back</> : <>{name} is in the trash</>;
    }
    case "trashed": {
      const all = `${what.ids.length.toLocaleString("en")} ${what.called}`;
      return isThere(act) ? `${all} are back` : `${all} are in the trash`;
    }
    case "set":
      return <SetTo what={what} />;
    case "moved":
    case "placed":
      return <MovedTo act={act} what={what} />;
    case "erased":
      return `${act.called ?? `The ${what.kind}`} is erased`;
    case "edited": {
      const name = <NameOf id={what.at.id} missing={`an erased ${what.at.kind}`} />;
      // The column of the name is called after the whole record.
      const label =
        what.at.column === "name" ? "name" : small(records.column(what.at)?.label ?? "value");
      return isAgain ? (
        <>
          Changed the {label} of {name} again
        </>
      ) : (
        <>
          Undone: changed the {label} of {name}
        </>
      );
    }
    case "changed": {
      const name = <NameOf id={what.id} missing={`an erased ${what.kind}`} />;
      return isAgain ? <>The change of {name} counts again</> : <>Undone: changed {name}</>;
    }
    case "save": {
      const count = what.records.toLocaleString("en");
      return isAgain
        ? `The change of ${count} records counts again`
        : `Undone: changed ${count} records`;
    }
    case "part": {
      const field = records.fields(what.kind)?.find((is) => is.field === what.field)?.name;
      const name = <NameOf id={what.id} missing={`an erased ${what.kind}`} />;
      const changed = field ? (
        <>
          the {small(field)} of {name}
        </>
      ) : (
        name
      );
      if (isAgain) return <>The change of {changed} counts again</>;
      return <>{field ?? name} is back to what it was</>;
    }
    case "run": {
      if (what.agent && !isAgain && !undone?.stayed_count)
        return `Everything ${what.agent} changed is back to what it was`;
      const all = undone?.changes ?? what.changes;
      const count = numbered(all, "change");
      return isAgain ? `The ${count} count${all === 1 ? "s" : ""} again` : `Took back ${count}`;
    }
  }
}

/** What several records say now. Of the owner it says that they have one. */
function SetTo({
  what,
  isInside = false,
}: {
  what: Extract<Act["what"], { did: "set" }>;
  /** Something stands before it in the sentence. */
  isInside?: boolean;
}) {
  const source = useSource();
  const { records, people } = source;
  const all = useCount(what.kind)(what.ids.length);
  const { is, label } = records.column(what)!;
  if (is.type !== "person") return `${isInside ? small(label) : label} changed for ${all}`;
  const [id, ...others] = what.ids;
  const owner = personIn(source, what.want);
  if (id && !others.length && !isInside && (owner || !what.want)) {
    const name = <NameOf id={id} missing={`an erased ${what.kind}`} />;
    if (!owner) return <>{name} has no owner now</>;
    return (
      <>
        {calledAmong(people, owner.person, true)} owns {name} now
      </>
    );
  }
  return what.want ? `${all} assigned` : `${all} without an owner`;
}
/** Where cards of a board are now, or that they went back. */
function MovedTo({
  act: { does, isAgain, hidden },
  what,
}: {
  act: Act;
  what: Extract<Act["what"], { did: "moved" | "placed" }>;
}) {
  const { records } = useSource();
  const { ids, kind, to } = what;
  const all = useCount(kind)(ids.length);
  const isOne = ids.length === 1;
  const some = isOne ? <NameOf id={ids[0]!} missing={`an erased ${kind}`} /> : all;
  if (does === "undo" && !isAgain) return <>Undone: moved {some}</>;
  return (
    <>
      {some}
      {what.did === "moved" && what.open
        ? ` ${isOne ? "is" : "are"} open again`
        : ` moved to ${records.optionName(what, to)}`}
      {isAgain && " again"}
      {hidden &&
        `, ${hidden.count < ids.length ? `${String(hidden.count)} of them ` : ""}hidden by the ${hidden.by}`}
    </>
  );
}
/** Which cards did not move, and why. */
function KeptWhere({ act: { what, isUnsure }, kept }: { act: Act; kept: Kept[] }) {
  const { records, people } = useSource();
  const [first] = kept;
  if (!first || !("to" in what)) return null;
  const all = kept.length + (idsOf(what).some((id) => id === first.id) ? 0 : idsOf(what).length);
  if (first.reason === "removed") return "This stage was removed";
  const count = kept.length.toLocaleString("en");
  const some =
    all > 1 ? (
      `${count} of them` // Whoever dropped it long ago does not know any more which one it was.
    ) : isUnsure ? (
      <NameOf id={first.id} missing={`an erased ${what.kind}`} />
    ) : (
      "it"
    );
  if (first.reason !== "changed") {
    const says = `${count} of them ${kept.length === 1 ? "is" : "are"}`;
    const where = first.reason === "trashed" ? "in the trash" : "not there any more";
    return all > 1 ? `${says} ${where}` : `This is ${where}`;
  }
  const isSame = kept.every(
    ({ by, now }) => now === first.now && by?.person?.username === first.by?.person?.username,
  );
  if (!isSame) return <>Others moved {some}</>;
  return (
    <>
      {first.by ? whoIs(people, first.by) : "Somebody"} moved {some} to{" "}
      {records.optionName(what, first.now)}
    </>
  );
}
/** Why nothing was changed in any of several records. */
function whyNoneOf(problem: Act["problem"], label: string) {
  switch (problem) {
    case "changed":
      return "One of them was changed meanwhile. Try again.";
    case "missing":
      return "One of them is not there any more.";
    case "trashed":
      return "One of them is in the trash.";
    case "removed":
      return removed(label);
    default:
      return "Check your access and try again.";
  }
}

function Words({ act }: { act: Act }) {
  const { records } = useSource();
  const { state, does, target, unsaved, problem, isUnsure, isAgain, undone, taken = [] } = act;
  if (unsaved) {
    const label = small(records.column(unsaved)?.label ?? "value");
    return (
      <>
        The {label} of <NameOf id={unsaved.id} missing={`an erased ${unsaved.kind}`} /> is not saved
      </>
    );
  }
  if (state === "waiting")
    return target
      ? "This waits for what you did before it."
      : "Not saved yet. It is taken back once it is.";
  if (state === "doing") return does === "undo" ? "Undoing…" : "Saving…";
  if (state === "refused" && act.kept) return <KeptWhere {...{ act }} kept={act.kept} />;
  if (state === "unknown" || (state === "refused" && isUnsure))
    return does === "undo" ? (
      "Could not confirm that this was taken back"
    ) : does === "erase" ? (
      `Could not confirm that ${act.called ?? "the record"} is erased`
    ) : (
      <>
        Could not confirm that <Outcome act={act} />
      </>
    );
  if (state === "refused") {
    const some = undone?.changes
      ? ` ${numbered(undone.changes, "change")} ${undone.changes === 1 ? "was" : "were"} taken back.`
      : "";
    if (problem === "forbidden") return `You can no longer change records.${some}`;
    if (act.what.did === "placed" && does === "undo")
      return problem === "changed"
        ? "Somebody moved it since, so it stays."
        : "This stays as it is.";
    if (act.what.did === "set" && does === "edit")
      return `Nothing was changed. ${whyNoneOf(problem, records.column(act.what)?.label ?? "Value")}`;
    if (problem === "options_for_admins")
      return "Nothing was taken back. Only the Owner and Admins change stages and reasons.";
    if (problem === "not_trashed") return "This is not in the trash any more, so it stays.";
    if (problem === "missing" && act.what.did === "trashed")
      return "Nothing was deleted. One of them is not there any more.";
    if (problem === "missing" || problem === "change_unknown") return "This is not there any more.";
    return `This was not accepted. Check your access and try again.${some}`;
  }
  if ((does === "edit" || does === "move") && !act.change) return "They all say that already";
  if (act.kept)
    return (
      <>
        <Outcome act={act} />. <KeptWhere {...{ act }} kept={act.kept} />
      </>
    );
  if (act.what.did === "set" && does === "undo" && undone?.records)
    return (
      <>
        {!isAgain && "Undone: "}
        <SetTo what={act.what} isInside={!isAgain} />
        {isAgain && " again"}
        {undone.stayed_count > 0 && `, but ${howMany(undone)}.`}
      </>
    );
  if (undone && !undone.changes)
    return isAgain ? "This counts again already" : "This was taken back already";
  const stayed = undone?.stayed_count ?? 0;
  const [first] = undone?.stayed ?? [];
  if (stayed && first) {
    if (stayed === 1 && !undone!.records) return <StayedValue one={first} />;
    // What came or went as a whole can be the one that stayed.
    const isIt =
      "id" in act.what &&
      !!undone!.stayed.some((one) => "id" in act.what && one.id === act.what.id);
    return (
      <>
        {!undone!.records ? (
          "Nothing was taken back"
        ) : isIt ? (
          "Took back a part of it"
        ) : (
          <Outcome act={act} />
        )}
        {undone!.records ? ", but " : ": "}
        {howMany(undone!)}. {stayed === 1 && <StayedValue one={first} />}
      </>
    );
  }
  const holder = taken[0]?.has;
  const isOfOne = holder && taken.every(({ has }) => has?.id === holder.id);
  if (taken.length)
    return (
      <>
        <Outcome act={act} />, without{" "}
        {taken.map(({ value }) => String(value as string)).join(", ")}.{" "}
        {isOfOne ? (
          <>
            <NameOf id={holder.id} missing="Another record" /> has{" "}
            {taken.length === 1 ? "it" : "them"} now.
          </>
        ) : (
          holder && "Others have them now."
        )}
      </>
    );
  return <Outcome act={act} />;
}
