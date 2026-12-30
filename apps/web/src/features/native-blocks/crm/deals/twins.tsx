import { useSource } from "@/features/records/source";
import { wordsOf } from "@/features/records/source";
import { NameOf } from "@/features/records/record-link";
import { readMoney, sayAmount, totalOf } from "@/lib/amounts";
import { useCell, useColumn } from "@/sync/records/use-records";
import { useOpenWith } from "./deals-of";

/** So many of them stand in a form. */
const MOST = 3;
/**
 * The deals that are open already with this company or these contacts, so that nobody adds one twice.
 * A press opens one beside, and what is typed stays.
 */
export function Twins(who: Parameters<typeof useOpenWith>[0]) {
  const deals = useOpenWith(who).slice(0, MOST);
  if (!deals.length) return null;
  return (
    <ul data-twins="" aria-label="Already open" className="flex flex-col gap-0.5">
      {deals.map((id) => (
        <li key={id}>
          <Twin id={id} />
        </li>
      ))}
    </ul>
  );
}
function Twin({ id }: { id: string }) {
  const source = useSource();
  const { records, beside } = source;
  const [stage, value] = ["stage", "value"].map((column) => ({ kind: "deal", id, column }));
  const inStage = useCell(records, stage!).text;
  const is = useColumn(records, stage!)?.is;
  const read = readMoney(useCell(records, value!).text);
  const total = typeof read === "string" ? "0" : totalOf(read);
  const worth = typeof read === "string" || !Number(total) ? "" : sayAmount(total, read.currency);
  return (
    <button
      type="button"
      onClick={() => beside("deal", id)}
      className="flex w-full cursor-pointer flex-col rounded-md border border-hair-2 px-2 py-1.5 text-left hover:bg-(--wash-hover) max-sm:min-h-11"
    >
      <span className="text-xs text-text-2">Already open</span>
      <span className="flex min-w-0 gap-2">
        <span className="min-w-0 flex-1 truncate">
          <NameOf {...{ id }} />
        </span>
        <span className="shrink-0 text-text-2">
          {[is && wordsOf(source, is, inStage), worth].filter(Boolean).join(", ")}
        </span>
      </span>
    </button>
  );
}
