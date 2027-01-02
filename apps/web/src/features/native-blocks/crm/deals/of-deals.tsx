import { NameOf } from "@/features/records/record-link";
import type { OfBlock } from "@/features/records/source";
import type { Act } from "@/sync/records/act";
import type { RecordsOfPage } from "@/sync/records/records";
import { sayOption } from "@/features/native-blocks/crm/settings/said";
import { counted, wordsOf } from "@/features/native-blocks/crm/settings/why";
import { countOf, whyNot } from "@/features/records/options/words";
import { whyNotTasks, wordsOfEntry } from "@/features/native-blocks/crm/entry-words";
import { endingOf, type Asking, type Ending } from "./ending";
import { tryAgain } from "./try-again";
import { customerIn, isWin, IsCustomer, WonCard } from "./won";

/** What the messages say of the stages and every other list of options. */
function ofOption(
  of: RecordsOfPage | undefined,
  { does, state, isAgain }: Act,
  { list, name, what, records = 0, gave, isEmpty }: Extract<Act["what"], { did: "option" }>,
) {
  const words = wordsOf(of, list);
  const { one, changed, arranged } = words;
  if (does === "undo") {
    const a = /^[aeiou]/.test(one) ? "an" : "a";
    const said = what === "removed" ? `removed ${a} ${one}` : what === "moved" ? arranged : changed;
    const did = what === "removed" ? said : `changed ${said}`;
    return isAgain ? `${name} is ${what} again` : `Undone: ${did}`;
  }
  if (what !== "removed") return `${name} is ${what === "edited" ? "changed" : what}`;
  return (
    <>
      {name} is removed
      {state === "done" && records > 0 && (gave || isEmpty) && (
        <p className="text-text-2">
          {countOf(words, records, counted)}{" "}
          {!gave ? "left without one" : list === "stage" ? `moved to ${gave}` : `got ${gave}`}
        </p>
      )}
    </>
  );
}
/** Why an option stays as it is, where no field says that. */
function why(records: RecordsOfPage | undefined, act: Act) {
  const { what, does, problem } = act;
  if (what.did === "setting")
    return problem === "settings_changed" || problem === "currency_used"
      ? "Somebody changed this since, so it stays."
      : problem === "forbidden"
        ? "Only the Owner and Admins can change this."
        : undefined;
  if (what.did !== "option") return whyNotTasks(act);
  if (does === "undo" || !problem) return undefined;
  const did = what.what === "edited" ? "changed" : what.what;
  return `${what.name} was not ${did}. ${whyNot({ problem }, wordsOf(records, what.list), { name: what.name })}`;
}

/** What the messages say in the CRM, where the common words would say too little. */
function words(records: RecordsOfPage | undefined, act: Act) {
  const { what, does, isAgain, follows } = act;
  if (what.did === "option") return ofOption(records, act, what);
  if (what.did === "noted") {
    const [id = "", ...others] = what.ids;
    const lost = others.length ? (
      `why ${String(what.ids.length)} deals were lost`
    ) : (
      <>
        why <NameOf {...{ id }} missing="an erased deal" /> was lost
      </>
    );
    if (does === "undo" && !isAgain) return <>Undone: changed {lost}</>;
    return (
      <>
        Changed {lost}
        {isAgain && " again"}
      </>
    );
  }
  // A won deal got another company.
  const customer = does === "edit" && customerIn(follows);
  return customer ? <IsCustomer id={customer} /> : wordsOfEntry(act);
}

/** How deals end, and what every place that shows records has to know of that. */
export function ofDeals(
  /** Missing for whoever only looks. */
  records: RecordsOfPage | undefined,
  zone: string,
  ask: (asking: Asking) => void,
  /** Whether this person can change the options of the lists that come with the CRM. */
  manages: boolean,
): { ending: Ending | undefined; block: OfBlock } {
  const ending = records && endingOf(records, zone, ask);
  return {
    ending,
    block: {
      words: (act) => words(records, act),
      why: (act) => why(records, act),
      also: tryAgain,
      options: {
        say: (change, count) => sayOption(records, change, count),
        canChange: manages,
      },
      ...(ending && {
        choose: (...given) => ending.choose(...given),
        again: (act) => ending.again(act),
        card: (act) => (isWin(records, act) ? <WonCard act={act} /> : undefined),
      }),
    },
  };
}
