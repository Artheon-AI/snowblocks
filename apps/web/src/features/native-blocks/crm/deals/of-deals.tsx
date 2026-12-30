import { NameOf } from "@/features/records/record-link";
import type { OfBlock } from "@/features/records/source";
import type { Act } from "@/sync/records/act";
import type { RecordsOfPage } from "@/sync/records/records";
import { endingOf, type Asking, type Ending } from "./ending";
import { customerIn, isWin, IsCustomer, WonCard } from "./won";

/** What the messages say of deals, where the common words would say too little. */
function words({ what, does, isAgain, follows }: Act) {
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
  return customer ? <IsCustomer id={customer} /> : undefined;
}

/** How deals end, and what every place that shows records has to know of that. */
export function ofDeals(
  /** Missing for whoever only looks. */
  records: RecordsOfPage | undefined,
  zone: string,
  ask: (asking: Asking) => void,
): { ending: Ending | undefined; block: OfBlock } {
  const ending = records && endingOf(records, zone, ask);
  return {
    ending,
    block: {
      words,
      ...(ending && {
        choose: (ids, at, next) => ending.choose(ids, at, next),
        again: (act) => ending.again(act),
        card: (act) => (isWin(records, act) ? <WonCard act={act} /> : undefined),
      }),
    },
  };
}
