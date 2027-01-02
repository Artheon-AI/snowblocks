import { Dialog } from "@base-ui/react/dialog";
import type { FC } from "react";

import { Scrim } from "@/components/window";
import { RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { bareAddress } from "@/lib/links";
import type { KindWith } from "@/lib/kinds";
import { cn } from "@/lib/utils";
import { newName } from "@/sync/records/newcomers";
import { AddRecord, type Adds, type Form } from "./add-record";
import { NewDeal } from "./deals/new-deal";
import { Chosen, Line } from "./fields";
import { NewTask } from "./tasks/new-task";

function CompanyFields({ draft, read, line, typeOf }: Parameters<Form["Fields"]>[0]) {
  const { me } = useSource();
  const status = typeOf("status");
  /** What a new company starts with. */
  const starts =
    status?.type === "choice" ? status.options.find(({ means }) => means === "prospect")?.id : "";
  return (
    <>
      <Line
        {...line("website")}
        label="Website"
        inputMode="url"
        placeholder={(draft.who.trim() && read?.website) || "company.example"}
      />
      <div className="flex gap-(--space-3)">
        <Chosen
          {...line("status")}
          value={draft.status || starts || ""}
          label="Status"
          is={status}
        />
        <Chosen
          {...line("owner")}
          value={draft.owner ?? me}
          label="Owner"
          is={typeOf("owner")}
          nothing="Nobody"
        />
      </div>
      <div className="flex gap-(--space-3)">
        <Chosen
          {...line("industry")}
          label="Industry"
          is={typeOf("industry")}
          nothing="Leave empty"
        />
        <Line {...line("location")} label="Location" />
      </div>
    </>
  );
}
function ContactFields({ draft, read, brings, line, typeOf }: Parameters<Form["Fields"]>[0]) {
  return (
    <>
      <Line
        {...line("email")}
        label="Email"
        inputMode="email"
        placeholder={(draft.who.trim() && read?.email) || "name@company.example"}
      />
      <Chosen
        {...line("company")}
        label="Company"
        is={typeOf("companies")}
        nothing="No company"
        empty="No company"
      >
        {brings && (
          <span className={cn("flex min-w-0 items-center gap-1.5", !brings.id && "text-text-3")}>
            {brings.id && (
              <RecordMark kind="company" name={brings.name} className="size-4 text-[9px]" />
            )}
            <span className="truncate">{brings.name}</span>
          </span>
        )}
      </Chosen>
      <div className="flex gap-(--space-3)">
        <Line {...line("title")} label="Job title" />
        <Line {...line("phone")} label="Phone" inputMode="tel" />
      </div>
    </>
  );
}

const company: Form = {
  Fields: CompanyFields,
  says: ({ website }, read) => bareAddress(website.trim() || read?.website || ""),
};
const contact: Form = {
  Fields: ContactFields,
  says({ email, company }, read, brings) {
    const isNew = (name: string) => `${name}, a new company`;
    const chosen = company && newName(company);
    const name = brings && (brings.id ? brings.name : isNew(brings.name));
    const where = company ? chosen && isNew(chosen) : name;
    return [email.trim() || read?.email, where].filter(Boolean).join(", ");
  },
  lacks: ({ title, company }, hasCompany) =>
    title.trim() && !company && !(company === undefined && hasCompany)
      ? ["title", "A job title needs a company."]
      : undefined,
};

export const windows: Record<OwnWindow, FC<Adds>> = {
  company: (props) => <AddRecord kind="company" form={company} {...props} />,
  contact: (props) => <AddRecord kind="contact" form={contact} {...props} />,
  deal: NewDeal,
  task: NewTask,
};

/** Another block brings the window for a note. */
export type OwnWindow = Exclude<KindWith<"window">, "note">;
/** What the window for a new one is told, whether its code is here or not. */
export type NewOneProps = Adds & {
  kind: OwnWindow;
  isOpen: boolean;
  /** Another number each time that somebody opens it, which begins with nothing typed. */
  opened: number;
};
/** The window that adds a record of this kind. */
export function NewOne({ kind, isOpen, opened, ...props }: NewOneProps) {
  const Window = windows[kind];
  return (
    <Dialog.Root
      open={isOpen}
      // A stray click must not throw away what someone typed.
      disablePointerDismissal
      onOpenChange={(open) => !open && props.close()}
    >
      <Dialog.Portal>
        <Scrim />
        <Window key={opened} {...props} />
      </Dialog.Portal>
    </Dialog.Root>
  );
}
