// PROTOTYPE ONLY. What somebody's agent does to a record in the "Hand off to your agent" journey.
// It saves at once under its own name, and every change can be taken back.
import { at } from "./dates";
import { nextStep } from "./derive";
import { AGENT, addNote, addTask, crm, recordIn, setField, setTask, type Ref } from "./model";

export function agentEdit(ref: Ref): void {
  const data = crm();
  const rec = recordIn(data, ref);
  if (!rec) return;
  if (rec.kind === "deal") {
    const step = nextStep(data, ref);
    if (step) setTask(step.id, { due: at(0) }, AGENT);
    else addTask({ title: "Ask who decides", due: at(1), about: [ref] }, AGENT);
    setField(ref, "close", at(28), AGENT);
    return;
  }
  if (rec.kind === "company")
    setField(ref, "employees", Number(rec.values.employees ?? 100) + 15, AGENT);
  else setField(ref, "title", "Director of Operations", AGENT);
  addNote(
    {
      title: "What changed this week",
      body: "They posted two more openings for shift planners, and the team page lists 15 more people than before.",
      about: [ref],
    },
    AGENT,
  );
}
