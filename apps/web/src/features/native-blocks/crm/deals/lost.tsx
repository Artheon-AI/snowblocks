import {
  useCallback,
  useRef,
  useMemo,
  useState,
  useSyncExternalStore,
  type SubmitEvent,
} from "react";

import { Alert, FormWindow } from "@/components/form-window";
import { invalid } from "@/features/records/refused";
import { useCount } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { todayIn } from "@/lib/days";
import type { RecordsOfPage } from "@/sync/records/records";
import { MOST_AT_ONCE } from "@/sync/records/acts";
import { useColumn, useOf, useShown } from "@/sync/records/use-records";
import { useOpenForm, useTypedForm } from "@/sync/unsaved";
import { dealOf, stagesOf, type Asking } from "./ending";
import { FormButtons } from "./form-buttons";
import { LostFields } from "./lost-fields";

const says = ["lost_because", "lost_note", "try_again_on"] as const;
type Lost = Record<(typeof says)[number], string>;
type Wrong = Partial<Record<keyof Lost, string | undefined>>;
const textIn = (all: object | undefined, field: string) => {
  const said = (all as Record<string, unknown> | undefined)?.[field];
  return typeof said === "string" ? said : "";
};
const saidIn = (all: object | undefined): Lost => ({
  lost_because: textIn(all, "lost_because"),
  lost_note: textIn(all, "lost_note"),
  try_again_on: textIn(all, "try_again_on"),
});

/** What the window is about in each deal: its stage, and why it was lost if that is what changes. */
function useStanding(records: RecordsOfPage, ids: string[], isLost: boolean) {
  const watch = useCallback(
    (changed: () => void) => {
      const stops = ids.map((id) => records.watch(id, changed));
      return () => stops.forEach((stop) => stop());
    },
    [records, ids],
  );
  const read = () =>
    JSON.stringify(
      ids.map((id) => {
        const deal = dealOf(records, id);
        return deal && [deal.stage, ...(isLost ? Object.values(saidIn(deal)) : [])].join("\n");
      }),
    );
  return JSON.parse(useSyncExternalStore(watch, read)) as (string | null)[];
}

/** Why deals were lost. Nothing is saved before somebody says it. */
export function LostWindow({
  asking: { ids, to, how, typed },
  close,
  finalFocus,
}: {
  asking: Extract<Asking, { window: "lost" }>;
  close: () => void;
  finalFocus: () => HTMLElement | boolean;
}) {
  const { records, zone } = useSource();
  useShown(
    records,
    useMemo(() => ids.slice(0, MOST_AT_ONCE), [ids]),
  );
  const [id = "", ...others] = ids;
  const name = useOf(records, id, () => records.called(id)) || "No name";
  const count = useCount("deal")(ids.length);
  /** It is lost already, so this changes only why. */
  const [isLost] = useState(() => !others.length && dealOf(records, id)?.stage === to);
  const [before] = useState(() => saidIn(isLost ? dealOf(records, id) : undefined));
  const [draft, setDraft] = useState(() => (typed ? saidIn(typed) : before));
  const [wrong, setWrong] = useState<Wrong>({});
  const box = useRef<HTMLFormElement>(null);
  const because = useColumn(records, { kind: "deal", column: "lost_because" });
  const note = useColumn(records, { kind: "deal", column: "lost_note" });
  const standing = useStanding(records, ids, isLost);
  const [began, setBegan] = useState(standing);
  // One that was not read yet has nothing that could have changed.
  if (began.some((one, at) => one === null && standing[at] !== null))
    setBegan(began.map((one, at) => one ?? standing[at]!));
  const moved = ids.filter((_, at) => began[at] !== null && began[at] !== standing[at]);
  useOpenForm(true);
  useTypedForm(says.some((field) => draft[field] !== before[field]));

  function refuse(name: keyof Lost, why: string) {
    setWrong({ [name]: why });
    box.current?.querySelector<HTMLElement>(`[name="${name}"]`)?.focus();
  }
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.lost_because) return refuse("lost_because", "Choose a reason.");
    const text = draft.lost_note.trim();
    if (note?.is.type === "text" && Array.from(text).length > note.is.longest)
      return refuse("lost_note", invalid(note.is));
    const said = { ...draft, lost_note: text };
    close();
    const isSame = says.every((field) => said[field] === saidIn(dealOf(records, id))[field]);
    if (isLost && isSame && !moved.length) return;
    const from = new Map(
      began.flatMap((one, at) => (one ? [[ids[at]!, one.split("\n")[0]!] as const] : [])),
    );
    records.move({
      ...{ kind: "deal", column: "stage", ids, to, today: todayIn(zone) },
      ...how,
      // Whoever was first counts, unless this window said so and they went on.
      ...(moved.length ? { from: new Map() } : { from }),
      also: Object.fromEntries(says.map((field) => [field, said[field] || null])),
    });
  }
  const goal = stagesOf(records).find((one) => one.id === to)?.name ?? "";
  const does = isLost ? "Save" : `Move to ${goal}`;
  return (
    <FormWindow
      title={others.length ? `Why were ${count} lost?` : `Why was ${name} lost?`}
      isSheet
      finalFocus={finalFocus}
    >
      <form
        ref={box}
        noValidate
        className="flex min-w-0 flex-col gap-(--space-4)"
        onSubmit={submit}
      >
        <LostFields
          is={because?.is}
          {...{ draft, wrong }}
          readOnly={false}
          change={(patch) => {
            setDraft((now) => ({ ...now, ...patch }));
            const said = Object.keys(patch).map((name) => [name, undefined]);
            setWrong((now) => ({ ...now, ...Object.fromEntries(said) }));
          }}
        />
        {moved.length > 0 && (
          <Alert>
            <Meanwhile {...{ moved, to, isLost }} isOne={!others.length} />
          </Alert>
        )}
        <FormButtons does={moved.length ? `${does} anyway` : does} {...{ close }} />
      </form>
    </FormWindow>
  );
}

/** What somebody else did with them while the window was open. */
function Meanwhile({
  moved,
  to,
  isLost,
  isOne,
}: {
  moved: string[];
  to: string;
  isLost: boolean;
  isOne: boolean;
}) {
  const { records } = useSource();
  const [id = ""] = moved;
  const stage = useOf(records, id, () => dealOf(records, id)?.stage ?? "");
  if (!isOne) return `${String(moved.length)} of them were moved meanwhile.`;
  if (!stage) return "This is not there any more.";
  if (stage !== to || !isLost)
    return `Somebody moved it to ${records.optionName({ kind: "deal", column: "stage" }, stage)} meanwhile.`;
  return "Somebody changed this meanwhile.";
}
