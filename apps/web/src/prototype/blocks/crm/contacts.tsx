// PROTOTYPE ONLY. The page Contacts.
import { Plus, Upload, Users } from "lucide-react";

import { Button } from "../../ui/button";
import { openWindow } from "./actions";
import { Nothing } from "./empty";
import { RecordsPage } from "./records-page";

export function Contacts() {
  return (
    <RecordsPage
      page="contacts"
      empty={
        <Nothing
          icon={<Users />}
          title="No contacts yet"
          text="Contacts are the people you talk to, with or without a company."
        >
          <Button data-changes onClick={() => openWindow("import", { kind: "person" })}>
            <Upload data-icon="inline-start" />
            Import a file
          </Button>
          <Button data-changes variant="outline" onClick={() => openWindow("new-contact")}>
            <Plus data-icon="inline-start" />
            New contact
          </Button>
        </Nothing>
      }
    />
  );
}
