import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type SubmitEvent,
} from "react";
import { flushSync } from "react-dom";

import { Alert } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { inForm, inFront, isNews } from "@/sync/edits";
import { isShared, type Details, type Editable, type Field, type Seen } from "@/sync/types";
import { address, focusField } from "./block-fields";
import type { WorkspaceBlocks } from "./use-blocks";

const labels: Record<Field, string> = {
  name: "name",
  destination: "address",
  glyph: "icon",
  paint: "colour",
};

/** A typed value the way the instance would save it. */
function stored(field: Field, value: Details[Field] | undefined) {
  if (field === "name") return value?.trim();
  if (field === "destination") return URL.parse(address(value ?? ""))?.href ?? value;
  return value;
}

/**
 * A form that changes something everyone sees: a block, or the name of the workspace. A
 * field the person has not touched follows what is saved. A field they have touched keeps
 * their value, together with the saved one they saw, so a different saved value is shown to
 * them and never replaced unseen. Once sent, the form can be closed. The edit is then kept
 * in the list, and opening it again finds what was typed.
 */
export function useEditForm<R extends Editable>({
  opened,
  live,
  confirmed,
  allowed,
  list,
  close,
  editing,
  setEditing,
}: {
  /** What it changes, as it was when the person started. */
  opened: R;
  /** The same as every view shows it now, and as it is known to be saved. */
  live: R | undefined;
  confirmed: Editable | undefined;
  allowed: boolean;
  list: WorkspaceBlocks;
  close: () => void;
  /** The edit this form sent, or was opened to look at. */
  editing: string | undefined;
  setEditing: (id: string) => void;
}) {
  const [latest, setLatest] = useState(opened);
  if (live && live !== latest) setLatest(live);
  const edit = inForm(list.edits, editing);
  /** The edit that needs an answer first. This one waits behind it, or is it. */
  const front = edit && inFront(list.edits, edit);
  const [mine, setMine] = useState<Partial<Details>>(edit?.set ?? {});
  const [seen, setSeen] = useState<Seen>(edit?.saw ?? {});
  const refusal = edit?.state === "refused" ? edit : undefined;
  const [taken, setTaken] = useState(refusal);
  if (refusal && refusal !== taken) {
    setTaken(refusal);
    setMine({ ...refusal.set, ...mine });
    setSeen({ ...seen, ...refusal.saw });
  }
  const form = useRef<HTMLFormElement>(null);

  const pending = front?.state === "waiting" || front?.state === "sending";
  const removed = !pending && !!list.blocks && !live;
  // The list had this edit in it until it was refused, and it was never saved.
  const saved = removed && refusal ? (refusal.before as R) : latest;
  const touched = Object.keys(mine) as Field[];
  const differs = touched.filter((f) => stored(f, mine[f]) !== saved[f]);
  const problem = refusal?.problem;
  const unknown = front?.state === "unknown";
  const news = differs.filter((field) => isNews(field, saved, seen));
  const over = !allowed || removed;
  // Until the instance answers, a different value may be this person's own.
  const conflicts = pending || unknown || over ? [] : news;
  const changed = problem === "block_changed" || problem === "name_changed";

  /** What they typed was only for themselves, and now it would go to everyone. */
  const shared = !pending && !unknown && !over && isShared(edit?.before ?? opened, saved);

  const refused = changed && conflicts.length > 0;
  useLayoutEffect(() => {
    // Save is at the foot of a long form, and the conflict may be above it.
    if (refused)
      form.current?.querySelector("[data-conflict]")?.scrollIntoView({ block: "nearest" });
  }, [refused]);
  useLayoutEffect(() => {
    if (problem && form.current) focusField(form.current, problem);
  }, [problem, refusal]);
  // The edit left the list because it is saved, whichever way this page heard of it.
  const finished = !!editing && !edit;
  const onFinished = useEffectEvent(close);
  useLayoutEffect(() => {
    if (finished) onFinished();
  }, [finished]);

  /**
   * What is no news in a field: what is on screen, and what may be there instead, because
   * their own earlier edits are on their way and can still be refused.
   */
  function known(field: Field) {
    const own = list.edits.filter((e) => e.block_id === opened.block_id && e.state !== "refused");
    const before = confirmed ? [confirmed] : [];
    return [saved, ...before, ...own.flatMap((e) => (field in e.set ? [e.set] : []))].map(
      (details) => details[field],
    );
  }
  function change<F extends Field>(field: F, value: Details[F]) {
    if (!(field in mine)) setSeen({ ...seen, [field]: known(field) });
    setMine({ ...mine, [field]: value });
  }
  function decide(field: Field, keep: boolean) {
    // The buttons go away, so hand on their focus first.
    if (form.current) focusField(form.current, field);
    flushSync(() => {
      if (keep) return setSeen({ ...seen, [field]: [saved[field]] });
      const { [field]: _, ...rest } = mine;
      setMine(rest);
    });
    // Another icon or colour may be the chosen one now.
    if (form.current) focusField(form.current, field);
  }

  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || over) return;
    if (conflicts.length) {
      form.current?.querySelector<HTMLElement>("[data-conflict] button")?.focus();
      return;
    }
    if (unknown) return list.retry(front.id);
    if (!differs.length) return close();
    const only = (value: (field: Field) => unknown) =>
      Object.fromEntries(differs.map((f) => [f, value(f)]));
    const set: Partial<Details> = only((f) => stored(f, mine[f]));
    const saw: Seen = only((f) => seen[f]);
    setEditing(list.edit(saved, set, saw, edit?.id));
  }

  return {
    form,
    submit,
    close,
    /** What is saved, with what the person typed on top. */
    details: { ...saved, ...mine },
    saved,
    change,
    decide,
    conflicts,
    removed,
    pending,
    unknown,
    over,
    problem,
    changed,
    shared,
    /** Whether an earlier edit has to be settled before this one. */
    behind: front !== edit,
    /** Whether they typed something that is not saved. */
    differs: differs.length > 0,
    readOnly: pending || unknown || over,
    failed: list.failed,
  };
}
type EditForm = ReturnType<typeof useEditForm<Editable>>;

/** Why it is not saved, unless a field says so, and what to do about it. */
export function EditNotes({
  form,
  what,
  earlier,
  place,
}: {
  form: EditForm;
  /** What changed when someone else was faster, as "This block". */
  what: string;
  /** What an edit in front of this one was about, as "to this block". */
  earlier: string;
  /** The name of the workspace. */
  place: string;
}) {
  const { over, pending, unknown, problem, differs, conflicts } = form;
  if (over)
    return pending ? null : differs && !unknown ? (
      <Alert>
        {form.removed
          ? "You can still copy your changes."
          : "Your changes were not saved. You can still copy them."}
      </Alert>
    ) : (
      unknown && <Alert>Could not confirm whether your changes were saved.</Alert>
    );
  if (unknown)
    return (
      <Alert>
        {form.behind
          ? `Could not confirm that your earlier changes ${earlier} were saved. Try again. These are saved after them.`
          : "Could not confirm that your changes were saved. Try again. It won’t undo anything newer."}
      </Alert>
    );
  if (form.shared)
    return <Alert>Everyone in {place} has this block now, and would see your changes.</Alert>;
  if (form.changed)
    return (
      differs &&
      !conflicts.length && (
        <Alert>
          {form.failed
            ? `${what} changed and the saved values could not be loaded. Try again.`
            : `${what} changed before yours was saved. Check it and save again.`}
        </Alert>
      )
    );
  if (!problem || problem === "invalid_name" || problem === "invalid_destination") return null;
  return (
    <Alert>
      {problem === "restored"
        ? `${place} was restored to an earlier state, and this is not saved there. Check it and save again.`
        : `${place} did not accept these changes. Check your access and try again.`}
    </Alert>
  );
}

export function EditButtons({
  form: { over, pending, unknown, shared, close },
}: {
  form: EditForm;
}) {
  return (
    <div className="flex justify-end gap-2">
      <Button type="button" variant="outline" className="max-sm:h-11 max-sm:flex-1" onClick={close}>
        {over || pending || unknown ? "Close" : "Cancel"}
      </Button>
      {!over && (
        <Button
          type="submit"
          className="max-sm:h-11 max-sm:flex-1"
          disabled={pending}
          focusableWhenDisabled
        >
          {pending ? "Saving…" : unknown ? "Try again" : shared ? "Save for everyone" : "Save"}
        </Button>
      )}
    </div>
  );
}

/** Another value was saved for a field this person is changing. */
export function Conflict({
  field,
  decide,
  children,
}: {
  field: Field;
  decide: (field: Field, keep: boolean) => void;
  /** The saved value. */
  children: ReactNode;
}) {
  return (
    <div
      role="alert"
      data-conflict={field}
      // Scrolling here keeps the person's own value in sight above it.
      className="-mt-(--space-2) flex scroll-mt-24 flex-col gap-(--space-2) rounded-lg border border-hair-2 bg-(--wash) p-(--space-2-5)"
    >
      <p className="text-pretty text-text-2">
        Another {labels[field]} was saved while you were editing:
      </p>
      <p className="flex items-center gap-2 font-medium wrap-anywhere">{children}</p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          className="max-sm:h-11 max-sm:flex-1"
          onClick={() => decide(field, false)}
        >
          Use saved {labels[field]}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="max-sm:h-11 max-sm:flex-1"
          onClick={() => decide(field, true)}
        >
          Keep my {labels[field]}
        </Button>
      </div>
    </div>
  );
}
