import { useEffect, useState } from "react";

import { isOffered, linesOf } from "@/sync/records/columns";
import type { By, FieldType } from "@/sync/records/types";
import { removed } from "./refused";
import { useSource, type Source } from "./source";
import { whoIs } from "./who";

/** The options that a text names and that the team does not have any more. */
const goneIn = (is: FieldType, text: string) =>
  is.type === "choice"
    ? is.options.filter((one) => !isOffered(one) && linesOf(text).includes(one.id))
    : [];
const sentence = ({ people }: Source, is: FieldType, text: string, label: string, by?: By) => {
  const names = goneIn(is, text).map(({ name }) => name);
  const who = by ? whoIs(people, by) : "Somebody";
  return names.length
    ? `${who} removed ${new Intl.ListFormat("en-GB").format(names)}`
    : removed(label);
};

/** Who removed the option that somebody chose, such as "Jonas removed Gold". */
export async function sayRemoved(source: Source, is: FieldType, text: string, label: string) {
  const [gone] = goneIn(is, text);
  const by = gone && (await source.records.whoRemoved(gone.id));
  return sentence(source, is, text, label, by);
}
/** The same while it is shown. Until the name is known it says "Somebody". */
export function useRemoved(is: FieldType | undefined, text: string, label: string) {
  const source = useSource();
  const { records } = source;
  const [gone] = is ? goneIn(is, text) : [];
  const id = gone?.id;
  const [found, setFound] = useState<{ id: string; by: By | undefined }>();
  useEffect(() => {
    if (!id) return;
    let isLate = false;
    void records.whoRemoved(id).then((by) => isLate || setFound({ id, by }));
    return () => void (isLate = true);
  }, [records, id]);
  return is ? sentence(source, is, text, label, found?.id === id ? found?.by : undefined) : "";
}
