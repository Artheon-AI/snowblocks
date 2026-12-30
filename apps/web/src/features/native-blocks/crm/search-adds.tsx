import { Plus } from "lucide-react";
import { useEffect, useState } from "react";

import type { RecordsOfPage } from "@/sync/records/records";
import { useCrm } from "./around";
import { draftNamed } from "./draft";
import { kindNames, recordKinds } from "./kinds";

/** So long nobody types before the instance is asked whether anybody is called like this. */
const PAUSE = 200;

/** Whether no record of any kind is found by this text. False until every kind said so. */
export function useNobody(records: RecordsOfPage | undefined, text: string) {
  const [answer, setAnswer] = useState<{ text: string; isNobody: boolean }>();
  useEffect(() => {
    if (!records || !text) return;
    let isLate = false;
    const timer = setTimeout(
      () =>
        void Promise.all(kindNames.map((kind) => records.find(kind, text))).then(
          (all) =>
            isLate || setAnswer({ text, isNobody: all.every((one) => one?.found.length === 0) }),
        ),
      PAUSE,
    );
    return () => {
      isLate = true;
      clearTimeout(timer);
    };
  }, [records, text]);
  return !!text && answer?.text === text && answer.isNobody;
}

/** What the search window can add to the CRM, with a name or without. Nothing for whoever only looks. */
export function useNewOnes(
  /** Closes the search, before the window for the new one takes the keyboard. */
  picked: () => void,
) {
  const { add } = useCrm();
  return (name = "") =>
    add
      ? kindNames.map((kind) => {
          const what = `New ${recordKinds[kind].one.toLowerCase()}`;
          return {
            ...{ id: `${name ? "named" : "new"}-${kind}`, kind: "Command", note: "CRM" },
            title: name ? `${what} “${name}”` : what,
            description: name ? "Opens the window with the name filled in" : "Start one in the CRM",
            icon: <Plus aria-hidden />,
            run() {
              picked();
              add(kind, name ? draftNamed(kind, name) : undefined);
            },
          };
        })
      : [];
}
