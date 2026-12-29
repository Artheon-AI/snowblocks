// PROTOTYPE ONLY. One static main screen per block, dispatched on the block id and section.
// Rendered under the page header (block, section and section tabs), inside a scroll container.
import { Blocks } from "lucide-react";

import type { Block } from "../data";
import Advertising from "./advertising";
import Automations from "./automations";
import Booking from "./booking";
import { InvestorUpdates, RenewalRadar } from "./built";
import Content from "./content";
import Crm from "./crm";
import { SectionEmpty } from "./kit";
import Knowledge from "./knowledge";
import Leads from "./leads";
import Outreach from "./outreach";
import Projects from "./projects";

export default function BlockScreen({ block, section }: { block: Block; section: string }) {
  // Screens respond to the width they are given, not the window: shells, side views and docks all
  // take space beside them.
  return (
    <div className="@container flex min-h-0 min-w-0 flex-1 flex-col">
      <Screen block={block} section={section} />
    </div>
  );
}

function Screen({ block, section }: { block: Block; section: string }) {
  switch (block.id) {
    case "leads":
      return <Leads section={section} />;
    case "outreach":
      return <Outreach section={section} />;
    case "crm":
      return <Crm section={section} />;
    case "booking":
      return <Booking section={section} />;
    case "content":
      return <Content section={section} />;
    case "advertising":
      return <Advertising section={section} />;
    case "knowledge":
      return <Knowledge section={section} />;
    case "projects":
      return <Projects section={section} />;
    case "automations":
      return <Automations section={section} />;
    case "renewal-radar":
      return <RenewalRadar block={block} section={section} />;
    case "investor-updates":
      return <InvestorUpdates block={block} section={section} />;
    default:
      return (
        <SectionEmpty icon={<Blocks />} title={`${block.name} has nothing to show yet`}>
          {block.about}
        </SectionEmpty>
      );
  }
}
