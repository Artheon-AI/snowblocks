import { Toast } from "@base-ui/react/toast";
import { X } from "lucide-react";
import { useEffect, useMemo, useRef, type ReactNode } from "react";

import { buttonVariants } from "@/components/ui/button";
import { useWayBack } from "@/lib/focus";
import { hasPage } from "@/lib/kinds";
import { cn } from "@/lib/utils";
import type { Act } from "@/sync/records/act";
import type { RecordsOfPage } from "@/sync/records/records";
import { idsOf } from "@/sync/records/steps";
import { useActs, useShown } from "@/sync/records/use-records";
import { Words } from "./message-words";
import { NameOf } from "./record-link";
import { useSource } from "./source";
import { NotReturned } from "./stayed";
import { useLeft } from "./where";

/** What a message is about: something that this person did, or that there was nothing to undo. */
type About = {
  act?: string;
  said?: string;
  why?: string | undefined;
  step?: string | undefined;
  /** What they can do about it. */
  does?: { name: string; act: () => void } | undefined;
};
/** So long a message stays. Pointing at it, or having the keyboard in it, holds it. */
const LONG_ENOUGH = 10_000;
/** One that says more than a line. */
const LONGER = 12_000;
const NOTHING = "nothing-to-undo";
/** What was done with a button, of which there is one message at a time. */
const SAID = "said";

/** What was said of each act already, so that nobody hears it again on the next page. */
const saidOf = new WeakMap<RecordsOfPage, Map<string, Act["state"]>>();
function isNews(records: RecordsOfPage, { id, does, state, what }: Act) {
  // Its card says that it is not saved, and another order of a column is seen by itself.
  if (does === "move" && (state === "unknown" || (state === "done" && what.did === "placed")))
    return false;
  // Whoever changes a setting sees it there. Only one that is gone is worth a word.
  if (isSilent({ does, state, what })) return false;
  const said = saidOf.get(records) ?? new Map<string, Act["state"]>();
  saidOf.set(records, said);
  if (said.get(id) === state) return false;
  // Under way it has nothing to say, unless its message is there already.
  if (state === "stopped" || (state === "waiting" && does !== "undo")) return false;
  if (state === "doing" && !said.has(id)) return false;
  said.set(id, state);
  return true;
}
const isSilent = ({ does, state, what }: Pick<Act, "does" | "state" | "what">) =>
  state === "done" &&
  ((does === "edit" && what.did === "option" && what.what !== "removed") ||
    // What is open again stands where they opened it.
    (does === "finish" && what.did === "reopened"));
/** Whether somebody has to read it, and not only may. */
const needsReading = ({ state, undone, kept }: Act) =>
  state !== "done" || !!undone?.stayed_count || !!undone?.not_returned?.length || !!kept;

const isMove = ({ did }: Act["what"]) => did === "moved" || did === "placed";
/** It is about which option a record has, or what goes with that. */
const isStanding = ({ did }: Act["what"]) => did === "moved" || did === "noted";
/** The field of the team that it deleted, or brought back. */
const fieldOf = ({ what }: Pick<Act, "what">) => (what.did === "field" ? what.key : undefined);
/**
 * Whether something after it made its message wrong: it was taken back, wherever somebody pressed
 * that, or a record that it names went to the trash or came back since.
 */
function isOutdated(act: Act, acts: Act[]) {
  const ids = idsOf(act.what);
  const field = fieldOf(act);
  return acts.slice(acts.indexOf(act) + 1).some(
    ({ state, does, target, what }) =>
      state === "done" &&
      ((!!field && fieldOf({ what }) === field) ||
        (does === "undo"
          ? (!!act.change && target === act.change) ||
            // One of these is enough, and a card that moved again is not where the older one says.
            (act.does === "undo" && !needsReading(act)) ||
            (isMove(act.what) && isMove(what) && idsOf(what).some((id) => ids.includes(id)))
          : does !== "add" &&
            // What a record says can be taken back wherever it is, and says nothing about where that is.
            ![what.did, act.what.did].some((did) => did === "set" || did === "placed") &&
            (isStanding(what) === isStanding(act.what) || (isStanding(what) && !!act.stands)) &&
            idsOf(what).some((id) => ids.includes(id)))),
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
/** Says what became of something that took its time, and what they can do then. */
export function useNotice() {
  const { add, close } = Toast.useToastManager<About>();
  return useMemo(
    () => ({
      close: (id: string) => close(id),
      /** Another one with the same ID takes its place. It stays until they close it, or it `passes`. */
      tell: (
        id: string,
        {
          passes,
          dismissed,
          ...data
        }: Pick<About, "why" | "does"> & {
          said: string;
          passes?: boolean;
          dismissed?: () => void;
        },
      ) =>
        void add({
          ...{ id, data, timeout: passes ? LONG_ENOUGH : 0 },
          ...(dismissed && { onClose: dismissed }),
        }),
    }),
    [add, close],
  );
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
  const { records, open, block } = useSource();
  const acts = useActs(records);
  const { toasts, add, close } = Toast.useToastManager<About>();
  useEffect(() => {
    for (const act of acts)
      if (isOutdated(act, acts) || isSilent(act)) close(act.id);
      else if (isNews(records, act))
        add({
          ...{ id: act.id, data: { act: act.id } },
          timeout: needsReading(act) ? 0 : block.card?.(act) ? LONGER : LONG_ENOUGH,
        });
  }, [records, acts, add, close, block]);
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
  const wayBack = useWayBack();
  return (
    <Toast.Portal>
      <Toast.Viewport
        onFocus={wayBack}
        className="fixed inset-x-2 bottom-12 z-60 flex flex-col items-center gap-2 outline-none sm:inset-x-auto sm:right-4 sm:bottom-4 sm:w-96 max-sm:in-[body:has([data-ticked-bar])]:bottom-28 sm:in-[body:has([data-ticked-bar])]:bottom-22"
      >
        {toasts.map((toast) => {
          const act = acts.find(({ id }) => id === toast.data?.act);
          const { step, does } = toast.data ?? {};
          return (
            <Toast.Root
              key={toast.id}
              toast={toast}
              swipeDirection="down"
              // More than fit wait until there is room, as nothing in them can be pressed.
              className="w-full data-limited:hidden"
            >
              {act ? (
                (block.card?.(act) ?? <Message act={act} />)
              ) : toast.data?.said ? (
                <Bar
                  actions={
                    does ? (
                      <Action
                        act={() => {
                          close(toast.id);
                          does.act();
                        }}
                      >
                        {does.name}
                      </Action>
                    ) : (
                      step && (
                        <Action
                          act={() => {
                            close(SAID);
                            if (records.lastStep() === step) records.undoLast();
                          }}
                        >
                          Undo
                        </Action>
                      )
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
  const { records, canEdit, open, block } = useSource();
  const { close } = Toast.useToastManager();
  const { what, does, target, state, unsaved, change, undone, taken, kept = [] } = act;
  const [one, ...more] = idsOf(what);
  const id = what.did === "edited" ? what.at.id : more.length ? undefined : one;
  // A field or an option can stay too, and is no record.
  const stayed = (undone?.stayed ?? []).filter(({ kind }) => kind !== "field" && kind !== "option");
  const others = [...stayed, ...(taken ?? []).flatMap(({ has }) => has ?? [])];
  const { brought } = act;
  // Where nothing was changed, the first of these is the message itself.
  const left = useLeft()(act).slice(change ? 0 : 1);
  const also = state === "done" && block.also?.(act);
  /** Where somebody finds what is not saved, if its kind has a page. */
  const page =
    unsaved && hasPage(unsaved.kind) ? { kind: unsaved.kind, id: unsaved.id } : undefined;
  const ids = [id, brought?.id, ...others.map((one) => one.id)].filter(Boolean).join(" ");
  useShown(
    records,
    useMemo(() => (ids ? ids.split(" ") : []), [ids]),
  );
  const go = (does: () => void) => () => {
    close(act.id);
    does();
  };
  const isElsewhere = "to" in what && kept.some(({ now }) => now && now !== what.to);
  const again =
    canEdit && does !== "undo" && !isElsewhere && (state === "refused" || kept.length > 0)
      ? block.again?.(act)
      : undefined;
  /** The page of a run or of a large change names what stayed, one by one. */
  const isLarge = does === "undo" && (what.did === "run" || what.did === "save");
  return (
    <Bar
      actions={
        <>
          {again && <Action act={go(again)}>Edit</Action>}
          {canEdit && isElsewhere && (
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
          {page && <Action act={go(() => open(page.kind, page.id))}>Show</Action>}
        </>
      }
    >
      <Words act={act} />
      {state === "done" &&
        left.map((line) => (
          <p key={line} className="text-text-2">
            {line}
          </p>
        ))}
      {undone && <NotReturned undone={undone} />}
      {also && <p className="text-text-2">{also}</p>}
      {brought && (
        <p className="text-text-2">
          With the {brought.kind} <NameOf id={brought.id} missing={`an erased ${brought.kind}`} />
        </p>
      )}
    </Bar>
  );
}
