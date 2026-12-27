// PROTOTYPE ONLY. The CRM. One file for each page, see the README of the prototype for how the
// folder is built. The data is in model.ts and seed/, and data.ts reads its records from bridge.ts.
import { UsersRound } from "lucide-react";

import { useTweak } from "../../tweaks";
import { Companies } from "./companies";
import { MailboxLine } from "./connect/mailbox";
import { RunLine } from "./connect/run-parts";
import { FirstRun, isEmpty } from "./connect/setup";
import { Contacts } from "./contacts";
import { Deals } from "./deals";
import { Nothing } from "./empty";
import { useCrmKeys } from "./keys";
import { useCrm } from "./model";
import { showCurrency } from "./schema";
import { ListPage } from "./list";
import { Notes } from "./notes";
import { Results } from "./results";
import { Tasks } from "./tasks";

export default function Crm({ section }: { section: string }) {
  useCrmKeys(section);
  const data = useCrm();
  const looks = useTweak("role") === "viewer";
  showCurrency(data.config.all.currency);
  const first =
    isEmpty(data) && ["companies", "contacts", "deals"].includes(section || "companies");
  return (
    <>
      {!first && <MailboxLine />}
      {!first && <RunLine />}
      {!first && <Page section={section} />}
      {first && !looks && <FirstRun />}
      {first && looks && (
        <Nothing
          icon={<UsersRound />}
          title="Nobody here yet"
          text="Companies, contacts and deals appear here once your team adds them."
        />
      )}
    </>
  );
}

function Page({ section }: { section: string }) {
  if (section.startsWith("list-")) return <ListPage id={section.slice(5)} />;
  switch (section) {
    case "contacts":
      return <Contacts />;
    case "deals":
      return <Deals />;
    case "tasks":
      return <Tasks />;
    case "notes":
      return <Notes />;
    case "results":
      return <Results />;
    default:
      return <Companies />;
  }
}
