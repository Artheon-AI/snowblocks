// PROTOTYPE ONLY. The second pane of the "Tabbed" shell: one record stays open on the right
// while the person keeps moving around on the left.
import { Columns2, SquarePlus, X } from "lucide-react";
import { lazy } from "react";

import { findRecord, recordsIn, type RecordItem } from "../data";
import { openTab, useBlocks, usePlace, useResume, useWorkspace } from "../nav";
import { Guard } from "../shared/content";
import { BlockIcon } from "../shared/identity";
import { store, useProto } from "../state";
import { setTweak } from "../tweaks";
import { Button } from "../ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "../ui/empty";

const RecordView = lazy(() => import("../pages/record"));

const keep = (ref: string | null) => store.set({ splitAt: ref });

export function SplitPane() {
  const ws = useProto((s) => s.ws);
  const ref = useProto((s) => s.splitAt);
  const blocks = useBlocks();
  // A record belongs to one workspace: after a switch the pane asks again instead of guessing.
  const record = ref ? findRecord(ws, ref) : undefined;
  const block = record ? blocks.find((entry) => entry.id === record.block) : undefined;
  const hasPage = record && block && block.kind !== "external" && record.section !== "";

  return (
    <aside
      aria-label="Second pane"
      className="hidden w-[26rem] max-w-[42%] shrink-0 flex-col overflow-hidden rounded-xl bg-background ring-1 ring-border lg:flex"
    >
      {record ? (
        <>
          <header className="flex h-12 shrink-0 items-center gap-2 border-b pr-2 pl-3">
            <div className="flex min-w-0 items-center gap-2 text-sm">
              {block && <BlockIcon block={block} className="text-muted-foreground" />}
              {block && (
                <span className="flex shrink-0 items-center gap-2 text-muted-foreground">
                  {block.name}
                  <span aria-hidden className="text-border">
                    /
                  </span>
                </span>
              )}
              <h2 className="truncate font-medium">{record.title}</h2>
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-0.5">
              {hasPage && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Open ${record.title} in a tab`}
                  title="Open in a tab"
                  onClick={() => openTab(`b/${record.block}/${record.section}/${record.ref}`)}
                >
                  <SquarePlus />
                </Button>
              )}
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Close ${record.title}`}
                title="Close"
                onClick={() => keep(null)}
              >
                <X />
              </Button>
            </div>
          </header>
          <div className="flex min-h-0 flex-1 flex-col overflow-auto">
            <Guard name={`split-${record.ref}`}>
              <RecordView recordRef={record.ref} mode="page" />
            </Guard>
          </div>
        </>
      ) : (
        <Picker />
      )}
    </aside>
  );
}

/** Nothing is open in the pane yet: offer what the person was just working on. */
function Picker() {
  const { workspace } = useWorkspace();
  const place = usePlace();
  const blocks = useBlocks();
  const resume = useResume();
  const installed = (record: RecordItem) => blocks.some((block) => block.id === record.block);

  const recent = resume
    .flatMap((item) => (item.peek ? (findRecord(workspace.id, item.peek) ?? []) : []))
    .filter(installed);
  const seen = new Set(recent.map((record) => record.ref));
  const current = place.kind === "block" ? blocks.find((b) => b.id === place.block) : undefined;
  const section = current?.sections.find(
    (entry) => place.kind === "block" && entry.id === place.section,
  );
  const here = current
    ? recordsIn(workspace.id, current.id, section?.id)
        .filter((record) => !seen.has(record.ref))
        .slice(0, 8)
    : [];
  const anywhere =
    recent.length + here.length === 0
      ? blocks.flatMap((block) => recordsIn(workspace.id, block.id)).slice(0, 8)
      : [];

  const groups = [
    { label: "You were working on", records: recent },
    { label: `In ${section?.name ?? current?.name ?? "this block"}`, records: here },
    { label: `In ${workspace.name}`, records: anywhere },
  ].filter((group) => group.records.length > 0);

  return (
    <>
      <header className="flex h-12 shrink-0 items-center gap-2 border-b pr-2 pl-3">
        <Columns2 className="size-4 shrink-0 text-muted-foreground" />
        <h2 className="truncate text-sm font-medium">Side by side</h2>
        <Button
          variant="ghost"
          size="icon-sm"
          className="ml-auto"
          aria-label="Close split view"
          title="Close split view"
          onClick={() => setTweak("tab-split", "off")}
        >
          <X />
        </Button>
      </header>
      {groups.length === 0 ? (
        <Empty className="flex-1">
          <EmptyHeader>
            <EmptyMedia variant="icon">
              <Columns2 />
            </EmptyMedia>
            <EmptyTitle>Nothing to keep open yet</EmptyTitle>
            <EmptyDescription>
              Once this workspace has records, one of them can stay here while you work on the left.
            </EmptyDescription>
          </EmptyHeader>
        </Empty>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-2">
          <p className="px-2 pt-2 text-[13px] text-muted-foreground">
            Pick a record to keep open here. It stays put while you move between tabs and blocks on
            the left.
          </p>
          {groups.map((group) => (
            <section key={group.label} className="flex flex-col">
              <h3 className="flex h-8 items-center px-2 text-xs font-medium text-muted-foreground">
                {group.label}
              </h3>
              {group.records.map((record) => {
                const block = blocks.find((entry) => entry.id === record.block);
                return (
                  <button
                    key={record.ref}
                    type="button"
                    onClick={() => keep(record.ref)}
                    className="flex min-w-0 items-start gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <span className="flex h-5 shrink-0 items-center text-muted-foreground">
                      {block && <BlockIcon block={block} />}
                    </span>
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate font-medium">{record.title}</span>
                      <span className="truncate text-xs text-muted-foreground">
                        {record.subtitle}
                      </span>
                    </span>
                  </button>
                );
              })}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
