import type { components } from "@snowblocks/api-client";
import { useLayoutEffect, useRef, useState, type ReactNode, type SubmitEvent } from "react";
import { flushSync } from "react-dom";

import { managesTeam } from "@/components/team-settings";
import { Button } from "@/components/ui/button";
import { address, Alert, BlockFields, BlockWindow, focusField, type Details } from "./block-form";
import {
  BlockMark,
  glyphs,
  paints,
  useOperation,
  type Block,
  type WorkspaceBlocks,
} from "./blocks";

type Field = keyof Details;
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
 * unseen.
 */
export function EditBlock({
  opened,
  workspace,
  list,
  close,
  pending,
  setPending,
  finalFocus,
}: {
  /** The block when the person started. */
  opened: Block;
  workspace: components["schemas"]["Workspace"];
  list: WorkspaceBlocks;
  close: () => void;
  /** The window stays open while a request is on its way. */
  pending: boolean;
  setPending: (pending: boolean) => void;
  finalFocus: () => HTMLElement | true | null;
}) {
  const live = list.blocks?.find((b) => b.block_id === opened.block_id);
  const [saved, setSaved] = useState(opened);
  if (live && live !== saved) setSaved(live);
  const [mine, setMine] = useState<Partial<Details>>({});
  const [seen, setSeen] = useState<Partial<Details>>({});
  const { problem, run } = useOperation(list.edit, setPending);
  const form = useRef<HTMLFormElement>(null);

  const touched = Object.keys(mine) as Field[];
  const differs = touched.filter((f) => stored(f, mine[f]!) !== saved[f]);
  const allowed = managesTeam(workspace.role);
  const unknown = problem === "unknown";
  const removed = !pending && ((list.blocks && !live) || problem === "block_unavailable");
  const over = !allowed || removed;
  // Until the instance answers, a different value may be this person's own.
  const conflicts =
    pending || unknown || over ? [] : differs.filter((field) => saved[field] !== seen[field]);

  const refused = problem === "block_changed" && conflicts.length > 0;
  useLayoutEffect(() => {
    // Save is at the foot of a long form, and the conflict may be above it.
    if (refused)
      form.current?.querySelector("[data-conflict]")?.scrollIntoView({ block: "nearest" });
  }, [refused]);

  function change<F extends Field>(field: F, value: Details[F]) {
    if (!(field in mine)) setSeen({ ...seen, [field]: saved[field] });
    setMine({ ...mine, [field]: value });
  }
  function decide(field: Field, keep: boolean) {
    // The buttons go away, so hand on their focus first.
    if (form.current) focusField(form.current, field);
    flushSync(() => {
      if (keep) return setSeen({ ...seen, [field]: saved[field] });
      const { [field]: _, ...rest } = mine;
      setMine(rest);
    });
    // Another icon or colour may be the chosen one now.
    if (form.current) focusField(form.current, field);
  }

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending || over) return;
    if (conflicts.length) {
      form.current?.querySelector<HTMLElement>("[data-conflict] button")?.focus();
      return;
    }
    if (!unknown && !differs.length) return close();
    const outcome = await run(() => ({
      workspace: list.context,
      operation_id: crypto.randomUUID(),
      block_id: saved.block_id,
      version: saved.version,
      set: Object.fromEntries(
        differs.map((f) => [f, f === "destination" ? address(mine[f] ?? "") : mine[f]]),
      ),
    }));
    // The person may have moved to another workspace by now.
    if (!form.current) return;
    if (typeof outcome === "string") focusField(form.current, outcome);
    else close();
  }

  const lost = differs.length > 0 && !unknown;
  return (
    <BlockWindow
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
      <form
        ref={form}
        method="post"
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => void submit(event)}
      >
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
            <Alert>Your changes were not saved. You can still copy them.</Alert>
          ) : (
            unknown && <Alert>Could not confirm whether your changes were saved.</Alert>
          ))
        ) : unknown ? (
          <Alert>
            Could not confirm that your changes were saved. Try again. It won’t undo anything newer.
          </Alert>
        ) : problem === "block_changed" ? (
          differs.length > 0 &&
          !conflicts.length && (
            <Alert>
              {list.failed
                ? "Someone changed this block and the saved values could not be loaded. Try again."
                : "Someone changed this block before yours was saved. Check it and save again."}
            </Alert>
          )
        ) : (
          problem &&
          problem !== "invalid_name" &&
          problem !== "invalid_destination" && (
            <Alert>
              {workspace.name} did not accept these changes. Check your access and try again.
            </Alert>
          )
        )}
        <div className="flex justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            className="max-sm:h-11 max-sm:flex-1"
            disabled={pending}
            onClick={close}
          >
            {over ? "Close" : "Cancel"}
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
    </BlockWindow>
  );
}

/** Someone saved another value for a field this person is changing. */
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
        Someone saved another {labels[field]} while you were editing:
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
