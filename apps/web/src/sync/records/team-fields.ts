import type { Acts } from "./acts";
import type { Store } from "./store";
import type { Field, FieldChange, Requests } from "./types";

/**
 * Adds or changes a field of the team. Once this answers, every place on the page has it. Whoever
 * got no answer asks again with the same operation.
 */
export function createFieldChanges({
  store,
  request,
  fields,
  learnAnew,
  changed,
  wake,
}: {
  store: Pick<Store, "history" | "rely">;
  request: Requests["field"];
  fields: ReadonlyMap<string, Field[]>;
  learnAnew: (kind: string) => Promise<void>;
  /** It is a step that this person can take back. */
  changed: Acts["changedField"];
  /** Something changed, so ask at once what. */
  wake: () => void;
}) {
  return async (operation: string, change: FieldChange) => {
    const began = store.history();
    const answer = await request(operation, change);
    if (!answer || began !== store.history()) return undefined;
    const { kind } = change;
    if ("field" in answer) {
      const { field, revision, mark } = answer;
      const was = fields.get(kind)?.find((one) => one.field === field);
      const said = "add" in change ? change.add : change.edit;
      if (revision && mark) {
        store.rely({ revision, mark });
        const name = said.name ?? was?.name ?? "";
        changed(mark, { did: "field", kind, name, what: "add" in change ? "added" : "edited" });
      }
    }
    // After a refusal what is there can be something else than they saw.
    await learnAnew(kind);
    wake();
    return "field" in answer ? { field: answer.field } : answer;
  };
}
