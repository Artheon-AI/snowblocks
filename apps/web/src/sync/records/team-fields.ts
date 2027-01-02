import type { Act } from "./act";
import type { Acts } from "./acts";
import type { Did } from "./steps";
import type { Store } from "./store";
import type { Field, FieldChange, FieldRefused, Requests } from "./types";

type DidToField = Extract<Did, { did: "field" }>;
/** What a change does to a field, and what its message is about. An edit has none. */
function kindOfChange(change: FieldChange): [DidToField["what"], Act["does"]?] {
  if ("add" in change) return ["added"];
  if ("edit" in change) return ["edited"];
  if ("remove" in change) return ["removed", "delete"];
  return "restore" in change ? ["restored", "restore"] : ["erased", "erase"];
}

/**
 * Adds, changes or deletes a field of the team, or brings it back. Once this answers, every place on
 * the page shows that. Whoever got no answer asks again with the same operation.
 */
export function createFieldChanges({
  store,
  request,
  fields,
  erased,
  learnAnew,
  changed,
  wake,
}: {
  store: Pick<Store, "history" | "rely">;
  request: Requests["field"];
  fields: ReadonlyMap<string, Field[]>;
  /** Nobody can bring this one back any more. */
  erased: (kind: string, id: string) => void;
  learnAnew: (kind: string) => Promise<void>;
  /** It is a step that this person can take back. */
  changed: Acts["changedField"];
  /** Something changed, so ask at once what. */
  wake: () => void;
}) {
  async function changeField(operation: string, change: FieldChange) {
    const began = store.history();
    const answer = await request(operation, change);
    if (!answer || began !== store.history()) return undefined;
    const { kind } = change;
    const isOfTrash = "restore" in change || "erase" in change;
    if ("field" in answer) {
      const { field, revision, mark } = answer;
      const was = fields.get(kind)?.find((one) => one.field === field);
      const said = "add" in change ? change.add : "edit" in change ? change.edit : undefined;
      if (revision && mark) {
        store.rely({ revision, mark });
        const name = said?.name ?? was?.name ?? answer.name;
        const [what, does] = kindOfChange(change);
        changed(mark, { did: "field", kind, name, key: field, what }, does);
      }
      if ("erase" in change) erased(kind, change.id);
    } else if (isOfTrash && answer.problem === "field_unknown") erased(kind, change.id);
    // After a refusal what is there can be something else than they saw.
    await learnAnew(kind);
    wake();
    // Somebody else was faster, and it is there.
    const there = "restore" in change && fields.get(kind)?.find(({ id }) => id === change.id);
    if (there) return { field: there.field };
    return "field" in answer ? { field: answer.field } : answer;
  }
  /** On how many records it has a value, which nobody sees without asking. */
  async function valuesOfField(
    kind: string,
    id: string,
  ): Promise<number | FieldRefused | undefined> {
    const answer = await request(crypto.randomUUID(), { kind, id, remove: {}, saw: {} });
    if (!answer || "field" in answer) return undefined;
    return answer.records ?? answer;
  }
  return { changeField, valuesOfField };
}
