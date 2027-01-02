import type { Act } from "./act";
import { stateOf } from "./large";
import { isErased, type Did, type Step } from "./steps";
import type { Store } from "./store";
import type { Field, FieldChange, FieldRefused, Job, Requests } from "./types";

type DidToField = Extract<Did, { did: "field" }>;
/** What a change does to a field, and what its message is about. An edit has none. */
function kindOfChange(change: FieldChange): [DidToField["what"], Act["does"]?] {
  if ("add" in change) return ["added"];
  if ("edit" in change) return ["edited"];
  if ("remove" in change) return ["removed", "delete"];
  return "restore" in change ? ["restored", "restore"] : ["erased", "erase"];
}

/**
 * They changed the fields of the team, which the history calls this. A message says it where it
 * `does` something that is not seen by itself, or where the server still gives the records of an
 * option another one.
 */
export function createChangedField({
  begin,
  add,
  made,
  follow,
}: {
  begin: (act: Act) => Act;
  add: (step: Step) => void;
  made: () => void;
  /** Stay with what the server does by itself until it has ended. */
  follow: (act: Act, job: Job) => void;
}) {
  return (mark: string, what: DidToField, does?: Act["does"], job?: Job) => {
    const change = job?.run ?? mark;
    add({ id: change, change, what });
    made();
    if (job)
      return follow(
        begin({ id: change, does: "edit", what, state: stateOf(job), job, change }),
        job,
      );
    // Nobody takes back that something was erased.
    const ends = isErased(what) ? {} : { change };
    if (does) begin({ id: change, does, what, state: "done", ...ends });
  };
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
  changed: ReturnType<typeof createChangedField>;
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
      const { field, revision, mark, job } = answer;
      const was = fields.get(kind)?.find((one) => one.field === field);
      const said = "add" in change ? change.add : "edit" in change ? change.edit : undefined;
      if (revision && mark) {
        store.rely({ revision, mark });
        const name = said?.name ?? was?.name ?? answer.name;
        const [what, does] = kindOfChange(change);
        changed(mark, { did: "field", kind, name, key: field, what }, does, job);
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
  /** What goes with a field. The server says that instead of deleting it. */
  async function valuesOfField(kind: string, id: string): Promise<FieldRefused | undefined> {
    const answer = await request(crypto.randomUUID(), { kind, id, remove: {}, saw: {} });
    return answer && "problem" in answer ? answer : undefined;
  }
  return { changeField, valuesOfField };
}
