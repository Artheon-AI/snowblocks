import { Fragment, type ReactNode } from "react";

import { calledAmong } from "@/components/person";
import { saidIn, textOf, wordsIn } from "@/sync/records/columns";
import type { FieldPart, Stayed, Undone } from "@/sync/records/types";
import { useFields } from "@/sync/records/use-records";
import { betweenOf, numbered, oneOf, small } from "./changes";
import { useLook } from "./record-mark";
import { Named, Said } from "./sentence";
import { useSource } from "./source";

/** Something that an undo left as it was: what is there, what the undo wanted, and why. */
export function StayedValue({ one }: { one: Stayed }) {
  if (one.option)
    return <>“{one.option.name}” stayed as it was. Somebody changed or uses it since.</>;
  if (one.kind === "field")
    return one.because === "erased" ? (
      <>A field that is gone for good did not come back.</>
    ) : (
      <>
        The field {one.name ?? "of this change"} stayed as it was. Somebody changed or uses it
        since.
      </>
    );
  return <StayedOfRecord {...{ one }} />;
}
function StayedOfRecord({ one }: { one: Stayed }) {
  const { records } = useSource();
  const { kind, id, field, want, now, because, has } = one;
  const { fields } = useFields(records, kind);
  const { holds } = useLook(kind) ?? {};
  const it = <Named {...{ kind, id }} />;
  if (!field) return <WholeRecord {...{ one }} />;
  const found = fields?.find((is) => is.field === field);
  if (!found) return <>Something of {it} stayed as it was.</>;
  const main = found.type === "main" && fields!.find((is) => is.field === found.of);
  const is = main || found;
  const several = oneOf(is);
  const what = main ? `main ${several}` : is.most ? several : small(is.name);
  const said = (value: unknown) => <Said part={{ is }} text={wordsIn(value)} />;
  // One of several that is not there has no other value in its place.
  const isGone = is.most && !main && now == null;
  // They are still there, as something else than the undo wanted.
  const isSame = is.type === "link" && now != null && textOf(now) === textOf(want);
  const parts = isSame
    ? (is.parts ?? []).filter((part) => saidIn(part, now) !== saidIn(part, want))
    : [];
  const says = (part: FieldPart, value: unknown, none: string) => {
    const text = saidIn(part, value);
    return text ? <Said part={{ is: part }} text={text} /> : none;
  };
  return (
    <>
      {parts.length > 0 ? (
        parts.map((part, at) => (
          <Fragment key={part.field}>
            {at > 0 && " "}The {small(part.name)} of {it} {betweenOf(part)} {said(now)} stayed{" "}
            {says(part, now, "empty")}. The undo wanted {says(part, want, "it empty")}.
          </Fragment>
        ))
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
      {because === "holds" && (holds ?? "Something else still depends on it.")}
      {because === "missing" && "It is not there any more."}
      {because === "only_reads" && "A Viewer cannot be given this."}
      {because === "trashed" && "That is in the trash."}
      {because === "erased" && "That was erased."}
    </>
  );
}

function WholeRecord({ one: { kind, id, because } }: { one: Stayed }) {
  const { about } = useLook(kind) ?? {};
  const it = <Named {...{ kind, id }} />;
  switch (because) {
    case "changed":
      return <>{it} stayed. Somebody changed it since.</>;
    case "linked":
      return <>{it} stayed. Others are linked to it since.</>;
    case "about":
      return (
        <>
          {it} stayed. {about ?? "Something is about it since."}
        </>
      );
    case "trashed":
      return <>{it} is in the trash, so nothing in it changed.</>;
    case "erased":
      return <>One {kind} was erased and did not come back.</>;
    default:
      return <>{it} stayed as it was.</>;
  }
}

/** Whom an undo could not give something back to, because they left meanwhile. */
export function NotReturned({ undone: { not_returned = [] } }: { undone: Undone }) {
  const { people } = useSource();
  return not_returned.map((one) => (
    <p key={one.username} className="text-pretty text-text-2">
      {numbered(one.count, "record")} did not go back to {calledAmong(people, one)}, who left.
    </p>
  ));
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

/** The list of everything that an undo left as it was. */
export function WhatStayed({ undone: { stayed, stayed_count } }: { undone: Undone }): ReactNode {
  const others = stayed_count - stayed.length;
  return (
    <section
      aria-label="What stayed"
      className="rounded-lg border border-hair-2 bg-(--wash) p-(--space-3)"
    >
      <h3 className="pb-1 font-medium">What stayed</h3>
      <ul className="flex flex-col gap-1">
        {stayed.map((one, at) => (
          <li key={at} className="text-pretty wrap-anywhere">
            <StayedValue one={one} />
          </li>
        ))}
        {others > 0 && <li className="text-text-2">and {others.toLocaleString("en")} more</li>}
      </ul>
    </section>
  );
}
