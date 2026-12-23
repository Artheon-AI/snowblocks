import type { components } from "@snowblocks/api-client";
import {
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type SubmitEvent,
} from "react";
import { flushSync } from "react-dom";

import { Alert, FormWindow } from "@/components/form-window";
import { Button } from "@/components/ui/button";
import { managesTeam } from "@/lib/roles";
import { inForm, inFront, isNews } from "@/sync/edits";
import type { Block, Details, Field, Seen } from "@/sync/types";
import { address, BlockFields, focusField } from "./block-fields";
import { BlockMark } from "./block-mark";
import { glyphs, paints } from "./catalog";
import type { WorkspaceBlocks } from "./use-blocks";

const labels: Record<Field, string> = {
  name: "name",
  destination: "address",
  glyph: "icon",
  paint: "colour",
};

/** A typed value the way the instance would save it. */
function stored<F extends Field>(field: F, value: Details[F]): Details[F];
function stored(field: Field, value: Details[Field]) {
  if (field === "name") return value?.trim();
  if (field === "destination") return URL.parse(address(value ?? ""))?.href ?? value;
  return value;
}

/**
 * Change a saved block. A field the person has not touched follows the saved
 * block. A field they have touched keeps their value, together with the saved
 * one they saw, so a different saved value is shown to them and never replaced
 * unseen. Once sent, the form can be closed. The edit is then kept in the list,
 * and opening it again finds what was typed.
 */
export function EditBlock({
  opened,
  workspace,
  list,
  close,
  editing,
  setEditing,
  finalFocus,
}: {
  /** The block when the person started. */
  opened: Block;
  workspace: components["schemas"]["Workspace"];
  list: WorkspaceBlocks;
  close: () => void;
  /** The edit this form sent, or was opened to look at. */
  editing: string | undefined;
  setEditing: (id: string) => void;
  finalFocus: () => HTMLElement | false | null;
}) {
  const live = list.blocks?.find((b) => b.block_id === opened.block_id);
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
  const saved = removed && refusal ? refusal.before : latest;
  const touched = Object.keys(mine) as Field[];
  const differs = touched.filter((f) => stored(f, mine[f]!) !== saved[f]);
  const allowed = managesTeam(workspace.role);
  const problem = refusal?.problem;
  const unknown = front?.state === "unknown";
  const news = differs.filter((field) => isNews(field, saved, seen));
  const over = !allowed || removed;
  // Until the instance answers, a different value may be this person's own.
  const conflicts = pending || unknown || over ? [] : news;

  const refused = problem === "block_changed" && conflicts.length > 0;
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
    const at = opened.block_id;
    const own = list.edits.filter((e) => e.block_id === at && e.state !== "refused");
    const below = list.saved?.filter((b) => b.block_id === at) ?? [];
    return [saved, ...below, ...own.flatMap((e) => (field in e.set ? [e.set] : []))].map(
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
    const set: Partial<Details> = only((f) => stored(f, mine[f]!));
    const saw: Seen = only((f) => seen[f]);
    setEditing(list.edit(saved, set, saw, edit?.id));
  }

  const lost = differs.length > 0 && !unknown;
  return (
    <FormWindow
      title="Edit block"
      finalFocus={finalFocus}
      description={
        removed
          ? `${saved.name} was removed from ${workspace.name}.`
          : allowed
            ? `Everyone in ${workspace.name} sees what you save. The app it opens stays as it is.`
            : `Only the Owner and Admins can edit blocks in ${workspace.name}.`
      }
    >
      <form ref={form} method="post" noValidate className="flex flex-col gap-4" onSubmit={submit}>
        <BlockFields
          details={{ ...saved, ...mine }}
          change={change}
          readOnly={pending || unknown || over}
          invalid={problem}
          conflicts={Object.fromEntries(
            conflicts.map((field) => [
              field,
              <Conflict key={field} field={field} saved={saved} decide={decide} />,
            ]),
          )}
        />
        {over ? (
          !pending &&
          (lost ? (
            <Alert>
              {removed
                ? "You can still copy your changes."
                : "Your changes were not saved. You can still copy them."}
            </Alert>
          ) : (
            unknown && <Alert>Could not confirm whether your changes were saved.</Alert>
          ))
        ) : unknown ? (
          <Alert>
            {front === edit
              ? "Could not confirm that your changes were saved. Try again. It won’t undo anything newer."
              : "Could not confirm that your earlier changes to this block were saved. Try again. These are saved after them."}
          </Alert>
        ) : problem === "block_changed" ? (
          differs.length > 0 &&
          !conflicts.length && (
            <Alert>
              {list.failed
                ? "This block changed and the saved values could not be loaded. Try again."
                : "This block changed before yours was saved. Check it and save again."}
            </Alert>
          )
        ) : (
          problem &&
          problem !== "invalid_name" &&
          problem !== "invalid_destination" && (
            <Alert>
              {problem === "restored"
                ? `${workspace.name} was restored to an earlier state, and this is not saved there. Check it and save again.`
                : `${workspace.name} did not accept these changes. Check your access and try again.`}
            </Alert>
          )
        )}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="max-sm:h-11 max-sm:flex-1"
            onClick={close}
          >
            {over || pending || unknown ? "Close" : "Cancel"}
          </Button>
          {!over && (
            <Button
              type="submit"
              className="max-sm:h-11 max-sm:flex-1"
              disabled={pending}
              focusableWhenDisabled
            >
              {pending ? "Saving…" : unknown ? "Try again" : "Save"}
            </Button>
          )}
        </div>
      </form>
    </FormWindow>
  );
}

/** Another value was saved for a field this person is changing. */
function Conflict({
  field,
  saved,
  decide,
}: {
  field: Field;
  saved: Block;
  decide: (field: Field, keep: boolean) => void;
}) {
  const value: Record<Field, ReactNode> = {
    name: saved.name,
    destination: saved.destination,
    glyph: saved.glyph ? glyphs[saved.glyph].label : "First letter",
    paint: paints[saved.paint],
  };
  return (
    <div
      role="alert"
      data-conflict={field}
      // Scrolling here keeps the person's own value in sight above it.
      className="-mt-2 flex scroll-mt-24 flex-col gap-2 rounded-lg border border-hair-2 bg-(--wash) p-2.5"
    >
      <p className="text-pretty text-text-2">
        Another {labels[field]} was saved while you were editing:
      </p>
      <p className="flex items-center gap-2 font-medium wrap-anywhere">
        {(field === "glyph" || field === "paint") && <BlockMark block={saved} />}
        <span className="min-w-0">{value[field]}</span>
      </p>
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
