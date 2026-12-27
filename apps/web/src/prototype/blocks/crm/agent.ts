// PROTOTYPE ONLY. What somebody's agent does to a record in the "Hand off to your agent" journey.
// It saves at once under its own name, and every change can be taken back.
import { at } from "./dates";
import { nextStep } from "./derive";
import { setRuns } from "./connect/runs";
import {
  AGENT,
  addNote,
  addTask,
  crm,
  newId,
  recordIn,
  recordsOf,
  setField,
  setTask,
  type Ref,
  type Value,
  type Who,
} from "./model";

export function agentEdit(ref: Ref): void {
  const data = crm();
  const rec = recordIn(data, ref);
  if (!rec) return;
  const who: Who = { ...AGENT, run: newId("run"), asked: `Look up ${rec.name}` };
  if (rec.kind === "deal") {
    const step = nextStep(data, ref);
    if (step) setTask(step.id, { due: at(0) }, who);
    else addTask({ title: "Ask who decides", due: at(1), about: [ref] }, who);
    setField(ref, "close", at(28), who);
    return;
  }
  if (rec.kind === "company")
    setField(ref, "employees", Number(rec.values.employees ?? 100) + 15, who);
  else setField(ref, "title", "Director of Operations", who);
  addNote(
    {
      title: "What changed this week",
      body: "They posted two more openings for shift planners, and the team page lists 15 more people than before.",
      about: [ref],
    },
    who,
  );
}

/** Many records for one request, one value after the other, as an agent works. */
export function agentRun(): void {
  const data = crm();
  const id = newId("run");
  const who: Who = { ...AGENT, run: id, asked: "Bring our prospects up to date" };
  const old = recordsOf(data, "company")
    .filter((rec) => rec.values.status === "prospect")
    .slice(0, 14);
  const steps = old.flatMap((rec, index): (() => void)[] => {
    const set = (ref: Ref, field: string, value: Value) => () => setField(ref, field, value, who);
    const staff = Number(rec.values.employees ?? 40);
    const [contact] = recordsOf(data, "person").filter((one) => one.values.company === rec.ref);
    return [
      set(rec.ref, "employees", Math.round(staff * 1.08) + 3),
      ...(index % 3 === 0 ? [set(rec.ref, "industry", index % 2 ? "Freight" : "Warehousing")] : []),
      ...(index % 4 === 1 ? [set(rec.ref, "owner", index % 2 ? "jonas" : "mara")] : []),
      ...(contact && index % 2 ? [set(contact.ref, "title", "Head of Operations")] : []),
    ];
  });
  setRuns({ working: id });
  steps.forEach((step, index) => window.setTimeout(step, 260 * (index + 1)));
  window.setTimeout(
    () => {
      const [first] = old;
      if (first)
        addTask(
          { title: `Ask ${first.name} who plans the shifts`, about: [first.ref], due: at(2) },
          who,
        );
      setRuns({ working: null });
    },
    260 * (steps.length + 1),
  );
}
