import { textOf, titleOf } from "@/sync/records/columns";
import type { Stayed, Undone } from "@/sync/records/types";
import { useFields } from "@/sync/records/use-records";
import { small } from "./changes";
import { Named, Said } from "./sentence";
import { oneOf } from "./several";
import { useSource } from "./source";

/** Something that an undo left as it was: what is there, what the undo wanted, and why. */
export function StayedValue({ one }: { one: Stayed }) {
  const { records } = useSource();
  const { kind, id, field, want, now, because, has } = one;
  const { fields } = useFields(records, kind);
  const it = <Named {...{ kind, id }} />;
  if (!field) return <WholeRecord {...{ one }} />;
  const found = fields?.find((is) => is.field === field);
  if (!found) return <>Something of {it} stayed as it was.</>;
  const main = found.type === "main" && fields!.find((is) => is.field === found.of);
  const is = main || found;
  const several = oneOf[is.type] ?? "value";
  const what = main ? `main ${several}` : is.most ? several : small(is.name);
  const said = (value: unknown) => <Said part={{ is }} text={textOf(value)} />;
  // One of several that is not there has no other value in its place.
  const isGone = is.most && !main && now == null;
  // They are still there, as something else than the undo wanted.
  const isTitle = is.type === "link" && now != null && textOf(now) === textOf(want);
  const title = (value: unknown, none: string) =>
    titleOf(value) ? <span className="wrap-anywhere text-foreground">{titleOf(value)}</span> : none;
  return (
    <>
      {isTitle ? (
        <>
          The job title of {it} at {said(now)} stayed {title(now, "empty")}. The undo wanted{" "}
          {title(want, "it empty")}.
        </>
      ) : isGone ? (
        <>
          The {what} {said(want)} of {it} did not come back.
        </>
      ) : (
        <>
          The {what} of {it} stayed {now == null ? "empty" : said(now)}. The undo wanted{" "}
          {want == null ? (is.most && !main ? "it gone" : "it empty") : said(want)}.
        </>
      )}{" "}
      {because === "taken" && (
        <>{has ? <Named kind={has.kind} id={has.id} /> : "Another record"} had it already.</>
      )}
      {because === "changed" && !isGone && "It changed since."}
      {because === "invalid" && "The field does not take this any more."}
      {because === "missing" && "It is not there any more."}
      {because === "trashed" && "That is in the trash."}
      {because === "erased" && "That was erased."}
    </>
  );
}

function WholeRecord({ one: { kind, id, because } }: { one: Stayed }) {
  const it = <Named {...{ kind, id }} />;
  switch (because) {
    case "changed":
      return <>{it} stayed. Somebody changed it since.</>;
    case "linked":
      return <>{it} stayed. Others are linked to it since.</>;
    case "trashed":
      return <>{it} is in the trash, so nothing in it changed.</>;
    case "erased":
      return <>One {kind} was erased and did not come back.</>;
    default:
      return <>{it} stayed as it was.</>;
  }
}

/** "3 values stayed as they were". What came or went as a whole is a record and not a value. */
export function howMany({ stayed, stayed_count: count }: Undone) {
  const isAll = stayed.length === count;
  const whole = stayed.filter(({ field }) => !field).length;
  const what = !isAll || (whole && whole < count) ? "both" : whole ? "record" : "value";
  if (count === 1) return `one ${what} stayed as it was`;
  const several = what === "both" ? "values and records" : `${what}s`;
  return `${count.toLocaleString("en")} ${several} stayed as they were`;
}
