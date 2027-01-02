import { useRef, useState } from "react";

import { invalid, onlyReads, removed, whyNoOption } from "@/features/records/refused";
import { sayRemoved } from "@/features/records/removed";
import { useSource } from "@/features/records/source";
import { textOf } from "@/sync/records/columns";
import type { Added, Adding, Field } from "@/sync/records/types";

type Sent = {
  all: Adding[];
  /** What the page says once it is there, if that is more than that it is added. */
  says?: string;
  /** Whoever sends it says so by itself. */
  isSilent?: boolean;
};
type Refused = Extract<Added, { problem: unknown }>;

/** Sends what a window adds. A lost answer is asked for again with the same, so nothing is added twice. */
export function useSending() {
  const source = useSource();
  const { records } = source;
  const [state, setState] = useState<"saving" | "unknown">();
  const sent = useRef<Sent & { operation: string }>(undefined);
  return {
    state,
    setState,
    /** Without anything it sends what was sent before. Nothing comes back while nobody knows. */
    async send(next?: Sent): Promise<{ id: string } | (Refused & { gone?: string }) | undefined> {
      if (next) sent.current = { operation: crypto.randomUUID(), ...next };
      const { operation, all, says, isSilent } = sent.current!;
      setState("saving");
      const result = await records.add(operation, all, {
        says,
        ...(isSilent && { isSeen: () => Promise.resolve(true) }),
      });
      if (!result) {
        setState("unknown");
        return undefined;
      }
      sent.current = undefined;
      // The window that closes now stays as it is, or a second press would add another one.
      if ("also" in result) return { id: all.at(-1)!.id };
      setState(undefined);
      const [first] = result.problems;
      if (first?.reason !== "removed") return result;
      const { kind, field, want } = first;
      // What can be chosen now stands in the field.
      const is = (await records.learnAnew(kind))?.find((one) => one.field === field);
      const text = [want].flat().map(textOf).join("\n");
      return is ? { ...result, gone: await sayRemoved(source, is, text, is.name) } : result;
    },
  };
}

export const notAccepted = "This was not accepted. Check your access and try again.";
export const changedMeanwhile = "Something here changed meanwhile. Check it and try again.";
/** Why the instance did not take it, and the field that this is about, if somebody can see that one. */
export function whyNot(
  { problem, problems: [first], gone }: Refused & { gone?: string },
  fields: Field[] | undefined,
) {
  const { reason, field: name = "", want } = first ?? {};
  const noOption = first ? undefined : whyNoOption(problem);
  if (noOption) return { why: noOption };
  if (reason === "taken" || reason === "missing") return { why: changedMeanwhile };
  const field = fields?.find((one) => one.field === name);
  if (reason === "only_reads") return { name: name ?? "", why: onlyReads, want };
  if (field && reason === "removed")
    return { name: field.field, why: gone ?? removed(field.name), want };
  if (field) return { name: field.field, why: invalid(field, textOf(want)), want };
  // The name of somebody is of two fields together, and none of them is it.
  return name === "name" ? { name, why: "This name is too long.", want } : { why: notAccepted };
}
