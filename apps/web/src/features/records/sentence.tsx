import { Fragment, type ReactNode } from "react";

import { readMoney, sayAmount, totalOf } from "@/lib/amounts";
import { firstWords } from "@/sync/records/columns";
import type { Change } from "@/sync/records/types";
import { useOf } from "@/sync/records/use-records";
import { betweenOf, type Part, numbered } from "./changes";
import { RecordLink } from "./record-link";
import { useSource, wordsOf } from "./source";

const isCut = (text: string) => firstWords(text) !== text;
/** Whether a sentence shows only the beginning of it. The rest of what came in part is not here. */
export const isLong = ({ is, before, after, along = [], isInPart }: Part) =>
  !isInPart &&
  (along.some((one) => one.is.type === "text" && isCut(one.text)) ||
    (is.type === "text" && [before, after].some(isCut)));

/** An amount that is paid once is only that. */
export function amountIn(is: Part["is"], text: string) {
  const read = is.type === "money" ? readMoney(text) : "";
  return typeof read === "string" || read.monthly !== undefined
    ? undefined
    : sayAmount(totalOf(read), read.currency);
}
/** What a value was called. A record has the name that it has now. */
export function Said({
  part: { is },
  text,
  whole = false,
}: {
  part: Pick<Part, "is">;
  text: string;
  whole?: boolean;
}) {
  const source = useSource();
  if (is.type === "link") return <Named kind={is.kind} id={text} missing="(erased)" />;
  const words = amountIn(is, text) ?? (wordsOf(source, is, text) || "something that is gone");
  return (
    <span className="wrap-anywhere whitespace-pre-line text-foreground">
      {whole ? words : firstWords(words)}
    </span>
  );
}
/** A record by its name, with a link to it while there is one. */
export function Named({
  kind,
  id,
  missing = `an erased ${kind}`,
}: {
  kind: string;
  id: string;
  /** Stands there once it was erased. */
  missing?: string;
}) {
  const { records } = useSource();
  if (useOf(records, id, () => records.isMissing(id))) return missing;
  return <RecordLink kind={kind} id={id} className="wrap-anywhere text-foreground" />;
}

/** "a, b and c" */
export const Listed = ({ all }: { all: ReactNode[] }) =>
  all.map((one, at) => (
    <Fragment key={at}>
      {at > 0 && (at === all.length - 1 ? " and " : ", ")}
      {one}
    </Fragment>
  ));

/** As in "took back changing the status". */
const doing: Record<Part["did"], string> = {
  ...{ changed: "changing", set: "setting", cleared: "clearing" },
  ...{ added: "adding", removed: "removing", made: "making" },
};
/** The same for what the sentence of a field begins with, see `Words`. */
const also: Record<string, string> = {
  ...doing,
  moved: "moving",
  paused: "pausing",
  ended: "ending",
};
/** One thing that a change did, such as "changed the status from Prospect to Customer". */
export function Did({
  part,
  it,
  of,
  undone = false,
  whole = false,
}: {
  part: Part;
  /** What it happened to, such as "this deal". */
  it: ReactNode;
  /** Whose it is, where that is not clear. */
  of?: ReactNode;
  /** It was taken back. */
  undone?: boolean;
  /** Nothing of a long value is left out. */
  whole?: boolean;
}) {
  const { did, what, is, before, after, at, says = [], own, along = [], isInPart } = part;
  const source = useSource();
  const said = (text: string) => <Said {...{ part, text, whole }} />;
  const verb = undone ? doing[did] : did;
  if (own) {
    const whose = of && <> of {of}</>;
    const pieces: Record<string, ReactNode> = {
      ...{ it, of: whose, from: said(before), to: said(after) },
    };
    const all = own.split(/\{(\w+)\}/);
    const [first = "", ...rest] = all[0]!.split(" ");
    return (
      <>
        {[undone ? also[first] : first, ...rest].join(" ")}
        {all.slice(1).map((one, index) => (
          <Fragment key={index}>{index % 2 ? one : pieces[one]}</Fragment>
        ))}
        {!undone &&
          along.map((one) => (
            <Fragment key={one.is.field}>
              , {one.before} <Said part={one} text={one.text} whole={whole} />
            </Fragment>
          ))}
      </>
    );
  }
  const words = says.map(({ is, text }) => wordsOf(source, is, text) || "something that is gone");
  const as = words.length > 0 && <> as {words.join(", ")}</>;
  if (did === "added" || did === "removed")
    return (
      <>
        {verb} the {what} {said(after || before)}
        {as}
        {of && <> for {of}</>}
      </>
    );
  if (did === "made")
    return (
      <>
        {verb} {said(after)} the {what}
        {of && <> of {of}</>}
      </>
    );
  return (
    <>
      {verb} the {what}
      {of && <> of {of}</>}
      {at && (
        <>
          {" "}
          {"reads" in is && betweenOf(is)} <Named {...at} />
        </>
      )}
      {isInPart && before === after ? null : did === "cleared" ? (
        before && <>, which was {said(before)}</>
      ) : (
        <>
          {before && <> from {said(before)}</>} to {said(after)}
          {as}
        </>
      )}
    </>
  );
}

const verbs: Record<string, [string, string]> = {
  added: ["added", ""],
  deleted: ["moved", " to the trash"],
  restored: ["restored", " from the trash"],
  erased: ["erased", " for good"],
};
/** What happened to records as a whole, such as "moved Ida Falk to the trash". */
export function Whole({ what, it, undone }: { what: string; it: ReactNode; undone: boolean }) {
  const [verb, end] = verbs[what] ?? ["changed", ""];
  if (undone && !verbs[what]) return <>took back a change of {it}</>;
  return (
    <>
      {undone && "took back a change, which "}
      {verb} {it}
      {end}
    </>
  );
}

/** What one save did to several records, in the history of a run or of everything. */
export function Saved({
  entry: { records, count, undoes, what },
}: {
  entry: Extract<Change, { entry: "save" }>;
}) {
  if (!count) return "took back a change, but everything stayed as it was";
  const names = records.map(({ kind, id }) => <Named key={id} {...{ kind, id }} />);
  const others = count - records.length;
  const it = (
    <Listed all={others > 0 ? [...names, `${others.toLocaleString("en")} more`] : names} />
  );
  const [first] = records;
  if (first?.what === "erased") {
    // Whoever is erased stands before the records that they went out of.
    const gone = records.filter(({ what }) => what === "erased").length;
    const isKnown = gone < records.length || !others;
    const who = gone === 1 ? `a ${first.kind}` : `${isKnown ? `${gone} ` : ""}records`;
    const rest = isKnown ? count - gone : 0;
    return `erased ${who} for good${rest ? ` and changed ${numbered(rest, "other record")}` : ""}`;
  }
  // Nobody knows here what happened to those that are not named, if it was not the same.
  const all = [...new Set(records.map((one) => one.what))];
  const same = what ?? (others || all.length > 1 ? undefined : all[0]);
  if (same || others || undoes) return <Whole what={same ?? "edited"} it={it} undone={!!undoes} />;
  return (
    <Listed
      all={all.map((what) => {
        const those = names.filter((_, at) => records[at]!.what === what);
        return <Whole key={what} {...{ what }} it={<Listed all={those} />} undone={false} />;
      })}
    />
  );
}
