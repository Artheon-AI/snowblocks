// PROTOTYPE ONLY. The CRM. One file for each page, see the README of the prototype for how the
// folder is built. The data is in model.ts and seed/, and data.ts reads its records from bridge.ts.
import { Companies } from "./companies";
import { MailboxLine } from "./connect/mailbox";
import { Contacts } from "./contacts";
import { Deals } from "./deals";
import { useCrmKeys } from "./keys";
import { ListPage } from "./list";
import { Notes } from "./notes";
import { Results } from "./results";
import { Tasks } from "./tasks";

export default function Crm({ section }: { section: string }) {
  useCrmKeys(section);
  return (
    <>
      <MailboxLine />
      <Page section={section} />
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
