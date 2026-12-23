// PROTOTYPE ONLY. Content: a publishing board, drafts, published pieces and results. Synthetic data.
import { FileText, Mail, MessageSquare, Plus, Video } from "lucide-react";

import { ActorAvatar } from "../shared/identity";
import { Button } from "../ui/button";
import { TableCell } from "../ui/table";
import {
  Count,
  DataTable,
  Filter,
  Num,
  Owner,
  Row,
  SearchField,
  Spacer,
  Stack,
  Status,
  Th,
  Toolbar,
  XLink,
  type Tone,
} from "./kit";

type Channel = "Blog" | "Newsletter" | "LinkedIn" | "Video";
const CHANNEL_ICON = { Blog: FileText, Newsletter: Mail, LinkedIn: MessageSquare, Video } as const;

function ChannelLabel({ channel }: { channel: Channel }) {
  const Icon = CHANNEL_ICON[channel];
  return (
    <span className="inline-flex items-center gap-1.5 text-muted-foreground">
      <Icon className="size-3.5" />
      {channel}
    </span>
  );
}

type Piece = {
  title: string;
  channel: Channel;
  owner: string;
  when: string;
  stage: "Drafts" | "Scheduled" | "Published";
  about?: string;
  note?: string;
};

const PIECES: Piece[] = [
  {
    title: "Why shift swaps break in spreadsheets",
    channel: "Blog",
    owner: "Mara Voss",
    when: "Edited today",
    stage: "Drafts",
    note: "1,240 words",
  },
  {
    title: "Pricing explained for pilot customers",
    channel: "Blog",
    owner: "Priya Nair",
    when: "Edited yesterday",
    stage: "Drafts",
    about: "doc:pricing",
  },
  {
    title: "Three rostering mistakes we see every week",
    channel: "LinkedIn",
    owner: "Jonas Reiter",
    when: "Edited Monday",
    stage: "Drafts",
  },
  {
    title: "Product walkthrough: swap requests",
    channel: "Video",
    owner: "Mara Voss",
    when: "Script only",
    stage: "Drafts",
  },
  {
    title: "December product notes",
    channel: "Newsletter",
    owner: "Priya Nair",
    when: "Thu 17 Dec, 09:00",
    stage: "Scheduled",
    note: "1,180 subscribers",
  },
  {
    title: "Case study: 40 shifts a week at Northgate Freight",
    channel: "Blog",
    owner: "Jonas Reiter",
    when: "Fri 18 Dec, 10:00",
    stage: "Scheduled",
    about: "company:northgate",
  },
  {
    title: "What a pilot looks like, week by week",
    channel: "LinkedIn",
    owner: "Mara Voss",
    when: "Mon 21 Dec, 08:30",
    stage: "Scheduled",
  },
  {
    title: "Planning peak season with fewer calls",
    channel: "Blog",
    owner: "Mara Voss",
    when: "Mon 14 Dec",
    stage: "Published",
    note: "2,310 views",
  },
  {
    title: "We hired our first operations lead",
    channel: "LinkedIn",
    owner: "Priya Nair",
    when: "Tue 15 Dec",
    stage: "Published",
    note: "184 reactions",
  },
];

const STAGE_TONE: Record<Piece["stage"], Tone> = {
  Drafts: "muted",
  Scheduled: "info",
  Published: "success",
};

function PieceCard({ piece }: { piece: Piece }) {
  return (
    <article className="flex flex-col gap-(--space-2) rounded-lg border border-hair bg-card p-(--space-2-5) text-sm shadow-(--sh-card)">
      <span className="font-medium leading-snug">{piece.title}</span>
      {piece.about && (
        <span className="text-xs">
          <span className="text-muted-foreground">About </span>
          <XLink to={piece.about} />
        </span>
      )}
      <div className="flex items-center gap-2 text-xs">
        <ChannelLabel channel={piece.channel} />
        <span className="truncate text-muted-foreground tabular-nums">
          {piece.note ? `${piece.when}, ${piece.note}` : piece.when}
        </span>
        <ActorAvatar who={{ type: "person", name: piece.owner }} size="sm" className="ml-auto" />
      </div>
    </article>
  );
}

function Board() {
  const stages = ["Drafts", "Scheduled", "Published"] as const;
  return (
    <>
      <Toolbar>
        <Filter label="Channel" value="All" />
        <Filter label="Owner" value="Anyone" />
        <Spacer />
        <Count>3 scheduled this week</Count>
        <Button size="sm">
          <Plus data-icon="inline-start" />
          New piece
        </Button>
      </Toolbar>
      <div className="flex min-h-0 flex-1 gap-3 overflow-x-auto p-(--space-4) @max-2xl:p-(--space-3)">
        {stages.map((stage) => {
          const items = PIECES.filter((piece) => piece.stage === stage);
          return (
            <section
              key={stage}
              aria-label={stage}
              className="flex w-72 min-w-60 shrink-0 flex-col gap-(--space-2) rounded-xl bg-(--wash) p-(--space-2) @2xl:flex-1"
            >
              <header className="flex items-center gap-2 px-1 pt-0.5 text-xs">
                <Status tone={STAGE_TONE[stage]}>
                  <span className="font-medium">
                    {stage === "Published" ? "Published this week" : stage}
                  </span>
                </Status>
                <span className="text-muted-foreground tabular-nums">{items.length}</span>
              </header>
              {items.map((piece) => (
                <PieceCard key={piece.title} piece={piece} />
              ))}
            </section>
          );
        })}
      </div>
    </>
  );
}

function Drafts() {
  const drafts = PIECES.filter((piece) => piece.stage === "Drafts");
  return (
    <>
      <Toolbar>
        <SearchField placeholder="Search drafts" />
        <Spacer />
        <Button size="sm" variant="outline">
          <Plus data-icon="inline-start" />
          New draft
        </Button>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Title</Th>
            <Th>Channel</Th>
            <Th className="@max-2xl:hidden">Owner</Th>
            <Th className="@max-2xl:hidden">Updated</Th>
          </>
        }
      >
        {drafts.map((piece) => (
          <Row key={piece.title}>
            <TableCell className="max-w-96 truncate font-medium">{piece.title}</TableCell>
            <TableCell>
              <ChannelLabel channel={piece.channel} />
            </TableCell>
            <TableCell className="@max-2xl:hidden">
              <Owner name={piece.owner} short />
            </TableCell>
            <TableCell className="text-muted-foreground @max-2xl:hidden">{piece.when}</TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

const PUBLISHED = [
  ["Planning peak season with fewer calls", "Blog", "14 Dec", 2310, "3.1%", "Mara Voss"],
  ["We hired our first operations lead", "LinkedIn", "15 Dec", 9420, "2.0%", "Priya Nair"],
  ["November product notes", "Newsletter", "19 Nov", 1164, "48%", "Priya Nair"],
  ["How Fjordline cut overtime by a fifth", "Blog", "12 Nov", 3870, "4.4%", "Jonas Reiter"],
  ["Shift planning in five minutes", "Video", "5 Nov", 1290, "6.2%", "Mara Voss"],
  ["Rostering for cold storage", "LinkedIn", "29 Oct", 7015, "1.6%", "Jonas Reiter"],
] as const;

function Published() {
  return (
    <>
      <Toolbar>
        <Filter label="Channel" value="All" />
        <Filter label="Period" value="Last 90 days" />
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Title</Th>
            <Th className="@max-2xl:hidden">Channel</Th>
            <Th className="@max-2xl:hidden">Published</Th>
            <Th className="text-right">Views</Th>
            <Th className="text-right @max-2xl:hidden">Engagement</Th>
            <Th className="@max-4xl:hidden">Owner</Th>
          </>
        }
      >
        {PUBLISHED.map(([title, channel, when, views, rate, owner]) => (
          <Row key={title}>
            <TableCell className="max-w-96">
              <Stack title={<span className="font-medium">{title}</span>} />
            </TableCell>
            <TableCell className="@max-2xl:hidden">
              <ChannelLabel channel={channel} />
            </TableCell>
            <TableCell className="text-muted-foreground tabular-nums @max-2xl:hidden">
              {when}
            </TableCell>
            <TableCell className="text-right">
              <Num>{views.toLocaleString("en-GB")}</Num>
            </TableCell>
            <TableCell className="text-right tabular-nums @max-2xl:hidden">{rate}</TableCell>
            <TableCell className="@max-4xl:hidden">
              <Owner name={owner} short />
            </TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

const RESULTS = [
  ["Blog", 6, "14,820", "612", "+38", "+12%"],
  ["LinkedIn", 11, "41,300", "1,140", "+96", "+21%"],
  ["Newsletter", 2, "2,344", "388", "+41", "+4%"],
  ["Video", 1, "1,290", "77", "+9", "New"],
] as const;

function Results() {
  return (
    <>
      <Toolbar>
        <Filter label="Period" value="Last 30 days" />
        <Spacer />
        <Count>Compared with the 30 days before</Count>
      </Toolbar>
      <DataTable
        head={
          <>
            <Th>Channel</Th>
            <Th className="text-right">Pieces</Th>
            <Th className="text-right">Reach</Th>
            <Th className="text-right @max-2xl:hidden">Clicks</Th>
            <Th className="text-right @max-2xl:hidden">New followers</Th>
            <Th className="text-right">Change</Th>
          </>
        }
      >
        {RESULTS.map(([channel, pieces, reach, clicks, followers, change]) => (
          <Row key={channel}>
            <TableCell>
              <ChannelLabel channel={channel} />
            </TableCell>
            <TableCell className="text-right tabular-nums">{pieces}</TableCell>
            <TableCell className="text-right tabular-nums">{reach}</TableCell>
            <TableCell className="text-right tabular-nums @max-2xl:hidden">{clicks}</TableCell>
            <TableCell className="text-right tabular-nums @max-2xl:hidden">{followers}</TableCell>
            <TableCell className="text-right tabular-nums text-success">{change}</TableCell>
          </Row>
        ))}
      </DataTable>
    </>
  );
}

export default function Content({ section }: { section: string }) {
  if (section === "drafts") return <Drafts />;
  if (section === "published") return <Published />;
  if (section === "results") return <Results />;
  return <Board />;
}
