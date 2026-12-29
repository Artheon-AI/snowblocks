import type { FC } from "react";

import { RecordMark } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import { bareAddress } from "@/lib/links";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { newName } from "@/sync/records/newcomers";
import type { FieldType } from "@/sync/records/types";
import type { Draft, Known } from "./draft";
import { Chosen, Line, type LineProps, type Name } from "./fields";
import type { Read } from "./naming";

type Form = {
  /** The fields under the first line. */
  Fields: FC<{
    draft: Draft;
    /** What the first line says. */
    read: Read | undefined;
    /** The company that the address names. */
    brings: Known | undefined;
    line: (name: Name) => Omit<LineProps, "label">;
    typeOf: (field: string) => FieldType | undefined;
  }>;
  /** What stands under its name before it is saved. Without anything it says that it is new. */
  says: (draft: Draft, read: Read | undefined, brings: Known | undefined) => string;
  /** The field that cannot stay like this, and why. */
  lacks?: (draft: Draft, hasCompany: boolean) => [Name, string] | undefined;
};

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

/** What the window for a new record asks about each kind. */
export const forms: Record<RecordKind, Form> = {
  company: {
    Fields: CompanyFields,
    says: ({ website }, read) => bareAddress(website.trim() || read?.website || ""),
  },
  contact: {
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
  },
};
