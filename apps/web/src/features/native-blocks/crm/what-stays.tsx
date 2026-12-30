import { inWords } from "@/features/records/changes";
import { useCounts } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import type { Query } from "@/sync/records/types";
import { useLists } from "@/sync/records/use-records";
import { useDealsOf } from "./deals/deals-of";

/** Everybody who works at a company, also those who have another main one. */
export const contactsOf = (company: string): Query => ({
  kind: "contact",
  where: [{ field: "companies", is: "is", value: company }],
});

/** What stays without a company or a contact that is in the trash. Nothing until that is known. */
function Stays({ kind, id }: { kind: "company" | "contact"; id: string }) {
  const { records } = useSource();
  const counted = useCounts();
  const isCompany = kind === "company";
  const [contacts] = useLists(records, isCompany ? [contactsOf(id)] : []);
  const { open } = useDealsOf(kind, id);
  const [people, deals] = [isCompany ? contacts?.count : 0, open?.count];
  if (people === undefined || deals === undefined || !(people + deals)) return null;
  const all = [
    ...(people ? [counted("contact", people)] : []),
    ...(deals ? [`${deals.toLocaleString("en")} open ${deals === 1 ? "deal" : "deals"}`] : []),
  ];
  return `. ${isCompany ? "Its" : "Their"} ${inWords(all)} ${people + deals === 1 ? "stays" : "stay"}.`;
}
export const CompanyStays = ({ id }: { id: string }) => <Stays kind="company" id={id} />;
export const ContactStays = ({ id }: { id: string }) => <Stays kind="contact" id={id} />;
