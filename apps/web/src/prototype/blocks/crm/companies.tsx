// PROTOTYPE ONLY. The page Companies.
import { Building2, Plus, Upload } from "lucide-react";

import { Button } from "../../ui/button";
import { openWindow } from "./actions";
import { Nothing } from "./empty";
import { RecordsPage } from "./records-page";

export function Companies() {
  return (
    <RecordsPage
      page="companies"
      empty={
        <Nothing
          icon={<Building2 />}
          title="Add the first company"
          text="Bring them from a spreadsheet, or start with one."
        >
          <Button onClick={() => openWindow("import", { kind: "company" })}>
            <Upload data-icon="inline-start" />
            Import a file
          </Button>
          <Button variant="outline" onClick={() => openWindow("new-company")}>
            <Plus data-icon="inline-start" />
            New company
          </Button>
        </Nothing>
      }
    />
  );
}
