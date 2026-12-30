import { useEffect, useState } from "react";

import { inWords } from "@/features/records/changes";
import { useCounts } from "@/features/records/record-mark";
import { useSource } from "@/features/records/source";
import type { Query } from "@/sync/records/types";

/** Everybody who works at a company, also those who have another main one. */
export const contactsOf = (company: string): Query => ({
  kind: "contact",
  where: [{ field: "companies", is: "is", value: company }],
});

/**
 * What stays without a company or a contact that is in the trash. Nothing until that is known. The
 * server is asked, because no list finds anybody by what is in the trash.
 */
function Stays({ whose, id }: { whose: "Its" | "Their"; id: string }) {
  const { records } = useSource();
  const counted = useCounts();
  const [stays, setStays] = useState<Record<string, number>>();
  useEffect(() => {
    let isOver = false;
    void records.stays(id).then((now) => {
      if (!isOver) setStays(now);
    });
    return () => void (isOver = true);
  }, [records, id]);
  const { contact: contacts = 0, deal: deals = 0 } = stays ?? {};
  if (!(contacts + deals)) return null;
  const all = [
    ...(contacts ? [counted("contact", contacts)] : []),
    ...(deals ? [`${deals.toLocaleString("en")} open ${deals === 1 ? "deal" : "deals"}`] : []),
  ];
  return `. ${whose} ${inWords(all)} ${contacts + deals === 1 ? "stays" : "stay"}.`;
}
export const CompanyStays = ({ id }: { id: string }) => <Stays whose="Its" id={id} />;
export const ContactStays = ({ id }: { id: string }) => <Stays whose="Their" id={id} />;
