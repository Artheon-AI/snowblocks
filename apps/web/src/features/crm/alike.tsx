import { Button } from "@/components/ui/button";
import { daysLeft } from "@/lib/dates";
import type { RecordKind } from "@/lib/place";
import type { SimilarRecord } from "@/sync/records/types";

const same: Record<SimilarRecord["because"][number], string> = {
  email: "the same email address",
  profile: "the same LinkedIn profile",
  domain: "the same domain",
  name: "the same name",
  phone: "the same phone number",
};
/** Two records cannot both have one of these. One in the trash keeps none for itself. */
export const isSame = ({ because, trashed_at }: SimilarRecord) =>
  !trashed_at && because.some((one) => one === "email" || one === "profile" || one === "domain");

/** Who is there already, and why it may be the one that somebody is about to add. */
export function Alike({
  records,
  open,
  bringBack,
}: {
  records: SimilarRecord[];
  open: (kind: RecordKind, id: string) => void;
  /** Take one out of the trash instead of adding it. */
  bringBack: (kind: RecordKind, id: string) => void;
}) {
  return (
    <div role="status" className="flex flex-col gap-2 empty:hidden">
      {records.map((record) => (
        <div
          key={record.id}
          className="flex min-w-0 items-center gap-3 rounded-lg border border-hair-2 bg-(--wash) p-(--space-2-5)"
        >
          <div className="flex min-w-0 flex-1 flex-col">
            <p className="font-medium wrap-anywhere">
              {record.trashed_at
                ? "Is in the trash"
                : isSame(record)
                  ? "Already here"
                  : "Might be the same"}
            </p>
            <p className="text-pretty wrap-anywhere text-text-2">
              {record.name || `A ${record.kind} without a name`} has{" "}
              {new Intl.ListFormat("en").format(record.because.map((one) => same[one]))}.
              {record.trashed_at && ` ${daysLeft(record.trashed_at)}.`}
            </p>
          </div>
          <Button
            variant="outline"
            size="sm"
            className="shrink-0 max-sm:h-11"
            aria-label={`${record.trashed_at ? "Bring back" : "Open"} ${record.name || "No name"}`}
            onClick={() =>
              (record.trashed_at ? bringBack : open)(record.kind as RecordKind, record.id)
            }
          >
            {record.trashed_at ? "Bring back" : isSame(record) ? "Open it" : "Open"}
          </Button>
        </div>
      ))}
    </div>
  );
}
