import { textOf } from "@/sync/records/columns";
import type { Stayed } from "@/sync/records/types";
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
  return (
    <>
      {isGone ? (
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
        <>{has ? <Named kind={has.kind} id={has.id} /> : "Another record"} has it now.</>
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

/** "3 values stayed as they were" */
export const howMany = (count: number) =>
  count === 1
    ? "one value stayed as it was"
    : `${count.toLocaleString("en")} values stayed as they were`;
