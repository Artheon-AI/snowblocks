import { RecordMark } from "@/features/records/record-mark";
import { cn } from "@/lib/utils";
import type { Known } from "./draft";
import { Chosen, Line, type Filled } from "./fields";

/** What the window for a new contact asks for below the first line. */
export function ContactFields({
  line,
  typeOf,
  draft,
  read,
  brings,
}: Filled & {
  /** The company of their address, unless somebody chose one. */
  brings: Known | undefined;
}) {
  return (
    <>
      <Line
        {...line("email")}
        label="Email"
        inputMode="email"
        placeholder={(draft.who.trim() && read?.email) || "name@company.example"}
      />
      <Chosen
        {...line("company")}
        label="Company"
        is={typeOf("companies")}
        nothing="No company"
        empty="No company"
      >
        {brings && (
          <span className={cn("flex min-w-0 items-center gap-1.5", !brings.id && "text-text-3")}>
            {brings.id && (
              <RecordMark kind="company" name={brings.name} className="size-4 text-[9px]" />
            )}
            <span className="truncate">{brings.name}</span>
          </span>
        )}
      </Chosen>
      <div className="flex gap-(--space-3)">
        <Line {...line("title")} label="Job title" />
        <Line {...line("phone")} label="Phone" inputMode="tel" />
      </div>
    </>
  );
}
