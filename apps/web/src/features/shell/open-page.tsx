import { Centred } from "@/components/centred";
import type { Pictured } from "@/components/person";
import { Button } from "@/components/ui/button";
import type { useAddresses } from "@/features/address/queries";
import { BlockPage } from "@/features/blocks/block-page";
import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import { CrmPage } from "@/features/native-blocks/crm/crm-page";
import type { Arrange } from "@/features/rail/arrange";
import type { Views } from "@/features/records/table/views";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { TeamProps } from "@/features/team/types";
import type { Switcher } from "@/features/workspace/workspace-switcher";
import { blockIn } from "@/lib/place";
import { HelpPage } from "./help-page";
import { HomePage } from "./home-page";
import { NotesPage } from "./joined";
import { crm, sectionOf } from "./places";
import { StartPage } from "./start";
import type { WindowName } from "./window-frame";

/** The page that the open tab stands for. */
export function OpenPage({
  nav,
  people,
  person,
  switcher,
  list,
  pick,
  arrange,
  addresses,
  manageAddress,
  search,
  arrived,
  views,
  headEnd,
  side,
  trash,
  add,
  isMissing,
  isCovered,
  show,
}: {
  nav: Navigation;
  people: TeamProps;
  person: Pictured;
  switcher: Switcher;
  list: WorkspaceBlocks;
  pick: Navigation["go"];
  arrange: Arrange;
  addresses: ReturnType<typeof useAddresses>;
  manageAddress: (() => void) | undefined;
  search: () => void;
  arrived: boolean;
  views: Views;
  headEnd: HTMLElement | null;
  side: HTMLElement | null;
  trash: () => void;
  add: (window?: "add" | "apps") => void;
  isMissing: boolean;
  /** A window lies over the page. */
  isCovered: boolean;
  /** Opens a window from the control that has the keyboard. */
  show: (window: WindowName) => void;
}) {
  const { place } = nav.tab;
  const { name, role } = switcher.current;
  const block = blockIn(place);
  if (isMissing) {
    return (
      <Centred role="alert">
        <h2 className="type-title text-lg">Page unavailable</h2>
        <Button variant="outline" className="max-sm:h-11" onClick={() => pick("home")}>
          Go Home
        </Button>
      </Centred>
    );
  }
  if (block) {
    return (
      <BlockPage
        key={block}
        id={block}
        list={list}
        home={() => pick("home")}
        back={() => arrange.back(block)}
        edit={arrange.change("edit", block)}
        share={arrange.change("share", block)}
        remove={arrange.change("remove", block)}
      />
    );
  }
  if (place === "home") {
    return (
      <HomePage
        {...{ person, search, list, pick, arrived, name }}
        add={() => add()}
        recent={nav.recent}
        visited={nav.visited}
        names={nav.names}
      />
    );
  }
  if (place === "start") {
    return (
      <StartPage
        {...{ people, list, addresses, manageAddress }}
        add={() => add("apps")}
        invite={() => show("invite")}
        end={show}
      />
    );
  }
  if (sectionOf(place)?.section === crm) {
    return (
      <CrmPage
        {...{ nav, views, headEnd, side, trash }}
        Notes={NotesPage}
        records={list.records}
        covered={isCovered}
      />
    );
  }
  return <HelpPage shortcuts={place === "shortcuts"} role={role} />;
}
