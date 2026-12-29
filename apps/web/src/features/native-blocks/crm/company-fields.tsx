import { useSource } from "@/features/records/source";
import { Chosen, Line, type Filled } from "./fields";

/** What the window for a new company asks for below the first line. */
export function CompanyFields({ line, typeOf, draft, read }: Filled) {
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
