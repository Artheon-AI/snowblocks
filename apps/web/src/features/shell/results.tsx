import {
  Building2,
  Link2,
  Plus,
  Server,
  Settings2,
  Trash2,
  UsersRound,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";

import { BlockMark } from "@/features/blocks/block-mark";
import { hostOf, progressNames } from "@/features/blocks/catalog";
import type { WorkspaceBlocks } from "@/features/blocks/use-blocks";
import { goElsewhere, useElsewhere } from "@/features/connections/elsewhere";
import { kindNames, recordKinds } from "@/features/native-blocks/crm/kinds";
import { useNewOnes, useNobody } from "@/features/native-blocks/crm/search-adds";
import type { Navigation } from "@/features/tabs/use-navigation";
import type { Switcher } from "@/features/workspace/workspace-switcher";
import { inText, useDesktop, useInstanceHost } from "@/lib/desktop";
import { blockPlace, recordIn, type Place, type RecordKind } from "@/lib/place";
import { addTitle, editsRecords, managesTeam } from "@/lib/roles";
import type { Shown } from "@/sync/edits";
import type { RecordsOfPage } from "@/sync/records/records";
import { CrmIcon, placeLook } from "./place-look";
import { crm, help, places } from "./places";
import { scopes, type SettingsPage } from "./settings-window";

type Result = {
  id: string;
  title: string;
  /** What tells it apart from another result with the same title. */
  note?: string;
  /** What kind of thing it is. */
  kind: string;
  description: ReactNode;
  /** The letter that does the same without the search. */
  key?: string | undefined;
  icon: ReactNode;
  run: (newTab: boolean) => void;
  place?: Place;
};
/** Where the results come from, and what opens them. */
export type Sources = {
  recent: Navigation["recent"];
  names: Navigation["names"];
  list: WorkspaceBlocks;
  switcher: Switcher;
  settings: (page: SettingsPage) => void;
  trash: () => void;
  pick: Navigation["go"];
  /** Opens the table of a kind with this search. */
  searchRecords: (kind: RecordKind, text: string, newTab: boolean) => void;
  /** Missing until this membership has its records. */
  records: RecordsOfPage | undefined;
  hide: () => void;
  /** Missing for people who cannot add blocks. */
  add: () => void;
};

/** What can be found with this text: the places and commands of the workspace, the last visited first. */
export function useResults(
  query: string,
  {
    recent,
    names,
    list,
    switcher,
    settings,
    trash,
    pick,
    searchRecords,
    records,
    hide,
    add,
  }: Sources,
) {
  const desktop = useDesktop();
  const elsewhere = useElsewhere();
  const instanceHost = useInstanceHost();
  const { current } = switcher;
  const term = query.trim().toLowerCase();
  const has = (text: ReactNode) => typeof text === "string" && text.toLowerCase().includes(term);
  const command = (
    title: string,
    description: string,
    Icon: LucideIcon | typeof CrmIcon,
    run: () => void,
  ) => ({
    id: title.replaceAll(" ", "-"),
    title,
    description,
    kind: "Command",
    icon: <Icon aria-hidden />,
    run,
  });
  const go = (place: Place) => ({
    id: place,
    place,
    run: (newTab: boolean) => pick(place, newTab),
  });
  const newOnes = useNewOnes(hide);
  const items: Result[] = [
    ...(term ? newOnes() : []),
    ...(list.blocks ?? []).map((block) => ({
      ...go(blockPlace(block.block_id)),
      title: block.name,
      note: hostOf(block) + (block.personal ? ", personal" : ""),
      kind: block.progress ? progressNames[block.progress] : "Block",
      description: <BlockPreview block={block} />,
      icon: <BlockMark block={block} />,
    })),
    ...(
      [
        "home",
        ...(managesTeam(current.role) ? (["start"] as const) : []),
        ...[...crm.pages, ...crm.below, ...help.pages],
      ] as const
    ).map((place) => ({
      ...go(place),
      ...placeLook(place, undefined, new Map()),
      kind: "Page",
      description: places[place].description,
    })),
    ...switcher.workspaces
      .filter((w) => w.workspace_id !== current.workspace_id)
      .map((w) => ({
        id: w.workspace_id,
        title: w.name,
        ...(elsewhere.list.some((e) => e.known?.workspaces.some((o) => o.name === w.name)) && {
          note: instanceHost,
        }),
        kind: "Workspace",
        description: "Switch to this workspace",
        icon: <Building2 aria-hidden />,
        run: () => switcher.enter(w),
      })),
    ...elsewhere.list.flatMap(({ connection, host, known, state }) =>
      known
        ? known.workspaces.map((w) => ({
            id: connection.id + w.workspace_id,
            title: w.name,
            note: host,
            kind: "Workspace",
            description:
              state === "offline"
                ? "Can’t be reached now"
                : `Switch to this workspace at ${inText(host)}`,
            icon: <Building2 aria-hidden />,
            run: () => goElsewhere(desktop!, connection, known.actor, w),
          }))
        : [
            {
              id: connection.id,
              title: host,
              kind: "Connection",
              description: "Open this Snowblocks",
              icon: <Server aria-hidden />,
              run: () => desktop!.open(connection),
            },
          ],
    ),
    ...(list.blocks ? [command(addTitle(current.role), "Put apps on the rail", Plus, add)] : []),
    ...(["You", "Workspace", "CRM", "Snowblocks instance"] as const).map((scope) =>
      command(
        scope === "You" ? "Personal settings" : scope + " settings",
        scope === "You"
          ? "Theme, password and active sessions"
          : scope === "Workspace"
            ? "Name, time zone and your role"
            : scope === "CRM"
              ? "Currencies, and what happens by itself"
              : switcher.canCreate
                ? "Address, accounts and new workspaces"
                : "Address and your account",
        scopes[scope],
        () => settings(scope),
      ),
    ),
    ...(managesTeam(current.role)
      ? [
          command("Change the pipeline", "Stages, chances and lost reasons", Settings2, () =>
            settings("Pipeline"),
          ),
          command("Change the fields", "What a company, contact or deal holds", Settings2, () =>
            settings("Fields"),
          ),
          command("Change the statuses", "What a company can be to your team", Settings2, () =>
            settings("Statuses"),
          ),
        ]
      : []),
    ...(records && editsRecords(current.role)
      ? [command("Open the trash", "What was deleted in the last 30 days", Trash2, trash)]
      : []),
    command(
      "Team settings",
      managesTeam(current.role)
        ? "Members, their roles and invitations"
        : "Members and their roles",
      UsersRound,
      () => settings("Workspace"),
    ),
    command("Join a workspace", "Use an invitation link you were sent", Link2, switcher.join),
    ...(switcher.canCreate
      ? [command("New workspace", "Start another workspace here", Plus, switcher.create)]
      : []),
    ...(desktop
      ? [command("Connections", "Every Snowblocks this app knows", Server, desktop.manage)]
      : []),
  ];
  /** Records are only among what they opened last. */
  function recordAt(place: Place): Result[] {
    const record = recordIn(place);
    if (!record || names.get(place) === undefined) return [];
    const { one } = recordKinds[record.kind];
    const { title, icon } = placeLook(place, undefined, names);
    return [
      {
        ...go(place),
        title,
        icon,
        kind: one,
        description: `This ${one.toLowerCase()} is in the CRM`,
      },
    ];
  }
  const visited = term
    ? []
    : recent.flatMap((place) => items.find((item) => item.place === place) ?? recordAt(place));
  const others = items
    .filter(
      (item) => !visited.includes(item) && [item.title, item.note, item.description].some(has),
    )
    .sort((a, b) => Number(has(b.title)) - Number(has(a.title)));
  const { failed } = list;
  // Records are not in here, so they are where to go on.
  const isNothing = !visited.length && !others.length && (!!list.blocks || failed);
  const further: Result[] = isNothing
    ? kindNames.flatMap((kind) => {
        const { many, page, finds } = recordKinds[kind];
        const what = many.toLowerCase();
        if (!finds) return [];
        return {
          ...command(`Search ${what} for “${query.trim()}”`, finds.by, finds.icon, () => {}),
          ...{ id: `search-${what}`, place: page },
          run: (newTab: boolean) => searchRecords(kind, query.trim(), newTab),
        };
      })
    : [];
  // Somebody whom nobody has yet can be added at once.
  const unknown = isNothing && term.length > 1 ? query.trim() : "";
  const named: Result[] = useNobody(records, unknown) ? newOnes(unknown) : [];
  const commands: Result[] = term ? [] : newOnes();
  const results = [...visited, ...commands, ...others, ...further, ...named];
  const groups = [
    { label: "Recent", items: visited },
    { label: "Commands", items: commands },
    { label: visited.length ? "Everything else" : undefined, items: others },
    { label: undefined, items: [...further, ...named] },
  ];
  return { groups, results, isNothing };
}

/** Where a block leads, without going there. */
function BlockPreview({ block }: { block: Shown }) {
  return (
    <>
      <p className="font-mono text-xs wrap-anywhere">{block.destination}</p>
      {block.progress && <p className="text-xs">{progressNames[block.progress]}</p>}
      <p className="text-xs text-pretty">Shows its page here. You open the app from there.</p>
    </>
  );
}
