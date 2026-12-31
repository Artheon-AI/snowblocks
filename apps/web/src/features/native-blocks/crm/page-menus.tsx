import { Menu } from "@base-ui/react/menu";
import { ChevronDown, MoreHorizontal, Plus, Settings2, Trash2 } from "lucide-react";

import { MenuItem, MenuKey, MenuLabel, MenuRule, menuSurface } from "@/components/menu";
import { buttonVariants } from "@/components/ui/button";
import { kindsWith } from "@/lib/kinds";
import { listedOn, type Place, type RecordKind } from "@/lib/place";
import { askedOf } from "@/features/records/table/chip";
import { conditionsOf } from "@/features/records/table/condition";
import { useSource } from "@/features/records/source";
import { cn } from "@/lib/utils";
import type { RecordsOfPage } from "@/sync/records/records";
import { useChangingList, useFields, useList, useLists } from "@/sync/records/use-records";
import { useCrm } from "./around";
import { filtersOf } from "./deal-views";
import { allKinds, recordKinds } from "./kinds";
import { countOf, openTasks } from "./tasks/tasks-of";
import { useTrashCount } from "./trash-window";

const positioner = { sideOffset: 4, collisionPadding: 8, className: "z-50" };

/** The name of the CRM over the list of its pages, with what is about all of it. */
export function CrmMenu({
  title,
  openTab,
  trash,
  settings,
}: {
  title: string;
  openTab: () => void;
  trash: () => void;
  settings: () => void;
}) {
  return (
    <Menu.Root>
      <h2 className="flex min-w-0">
        <Menu.Trigger className="press flex h-(--ctl) min-w-0 items-center gap-1.5 rounded-lg px-2 text-left text-base font-semibold tracking-tight -outline-offset-2 hover:bg-(--wash-on) aria-expanded:bg-(--wash-on) max-sm:h-11">
          <span className="truncate">{title}</span>
          <ChevronDown aria-hidden className="size-3.5 shrink-0 text-icon" />
        </Menu.Trigger>
      </h2>
      <Menu.Portal>
        <Menu.Positioner align="start" {...positioner}>
          <Menu.Popup className={cn(menuSurface, "outline-none")}>
            <MenuItem onClick={openTab}>Open in new tab</MenuItem>
            <MenuItem onClick={trash}>Trash</MenuItem>
            <MenuItem onClick={settings}>Settings</MenuItem>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** What can be added from anywhere in the CRM. */
export function NewInCrm({ picked }: { picked: () => void }) {
  const { add } = useCrm();
  if (!add) return null;
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label="New in CRM"
        title="New in CRM"
        className={buttonVariants({ variant: "tool", size: "icon-sm" })}
      >
        <Plus aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" {...positioner}>
          <Menu.Popup className={cn(menuSurface, "w-44 outline-none")}>
            <Menu.Group>
              <MenuLabel>New in CRM</MenuLabel>
              {kindsWith("window").map((kind) => {
                const { icon, adds: Icon = icon, one, key } = allKinds[kind];
                return (
                  <MenuItem
                    key={kind}
                    onClick={() => {
                      picked();
                      add(kind);
                    }}
                  >
                    <Icon aria-hidden className="text-icon" /> {one}
                    {key && <MenuKey>{key}</MenuKey>}
                  </MenuItem>
                );
              })}
            </Menu.Group>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** What can be done with the page itself. */
export function More({
  trash,
  arrange,
  label,
}: {
  trash: () => void;
  /** Missing where there are no stages, and for whoever cannot change them. */
  arrange: (() => void) | undefined;
  label: string;
}) {
  const count = useTrashCount();
  return (
    <Menu.Root>
      <Menu.Trigger
        aria-label={label}
        title={label}
        className={cn(buttonVariants({ variant: "tool", size: "icon-sm" }), "max-sm:size-11!")}
      >
        <MoreHorizontal aria-hidden />
      </Menu.Trigger>
      <Menu.Portal>
        <Menu.Positioner align="end" sideOffset={4} collisionPadding={8} className="z-50">
          <Menu.Popup className={cn(menuSurface, "w-52 outline-none")}>
            {arrange && (
              <>
                <MenuItem onClick={arrange}>
                  <Settings2 aria-hidden /> Stages and reasons
                </MenuItem>
                <MenuRule />
              </>
            )}
            <MenuItem onClick={trash}>
              <Trash2 aria-hidden /> Trash
              {!!count && (
                <span className="ml-auto text-xs text-text-3 tabular-nums">
                  {count.toLocaleString("en")}
                </span>
              )}
            </MenuItem>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}

/** How many records a page has. Nothing on one without any, and while nobody knows. */
export function CountOf({ records, place }: { records: RecordsOfPage; place: Place }) {
  const kind = listedOn(place);
  if (place === "crm-tasks") return <OwnTasks records={records} />;
  if (place === "crm-notes") return <AllNotes records={records} />;
  return kind ? <Count {...{ records, kind }} /> : null;
}
function Count({ records, kind }: { records: RecordsOfPage; kind: RecordKind }) {
  const { counts } = recordKinds[kind];
  const { fields } = useFields(records, kind);
  const where =
    fields &&
    conditionsOf(filtersOf(counts ?? [], fields), (field) => askedOf(records, kind, field));
  const [list] = useLists(records, where ? [{ kind, where }] : []);
  const count = list?.count;
  if (count === undefined || (counts && !count)) return null;
  return <Figure of={count} />;
}
/** The open tasks of whoever looks. The page with these has them already, and counts for both. */
function OwnTasks({ records }: { records: RecordsOfPage }) {
  const { me } = useSource();
  const { isOpen, whose } = useCrm().tasks;
  const own = openTasks(me);
  const isThere = isOpen && whose === "mine";
  const { count = 0 } = useChangingList(records, isThere ? own : countOf(own));
  return count ? <Figure of={count} /> : null;
}
/** The notes of everyone. */
function AllNotes({ records }: { records: RecordsOfPage }) {
  const { count } = useList(records, countOf({ kind: "note" }));
  return count ? <Figure of={count} /> : null;
}
const Figure = ({ of }: { of: number }) => (
  <span className="ml-auto shrink-0 pr-0.5 text-xs font-normal text-text-3 tabular-nums">
    {of.toLocaleString("en")}
  </span>
);
