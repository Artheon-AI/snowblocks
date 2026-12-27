// PROTOTYPE ONLY. Who or what the page is about, and what can be done with it.
import {
  Bot,
  Copy,
  GitMerge,
  Mail,
  MoreHorizontal,
  NotebookPen,
  Pause,
  SquareCheck,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { closePeek, go } from "../../../nav";
import { store } from "../../../state";
import { Button } from "../../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../../../ui/dropdown-menu";
import { deleteAll, openWindow } from "../actions";
import { RecordLink, RecordMark } from "../marks";
import { isOpen, KIND_NAME, setField, type Data, type Rec } from "../model";

const copy = (text: string, said: string) => {
  // The prototype runs in a frame, where the clipboard may be refused.
  void navigator.clipboard?.writeText(text).catch(() => undefined);
  toast(said, { id: "copied" });
};

export function Head({
  data,
  rec,
  onDo,
  compact,
}: {
  data: Data;
  rec: Rec;
  onDo: (what: "email" | "note" | "task") => void;
  compact: boolean;
}) {
  const company = typeof rec.values.company === "string" ? rec.values.company : undefined;
  const about = typeof rec.values.about === "string" ? rec.values.about : "";
  const title = typeof rec.values.title === "string" ? rec.values.title : "";
  return (
    <div className="flex flex-col gap-(--space-3)">
      <div className="flex items-start gap-3">
        <RecordMark rec={rec} size="lg" />
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 self-center">
          <input
            key={`${rec.ref}/${rec.name}`}
            defaultValue={rec.name}
            aria-label="Name"
            title={rec.name}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.key === "Enter") event.currentTarget.blur();
              if (event.key === "Escape") {
                event.currentTarget.value = rec.name;
                event.currentTarget.blur();
              }
            }}
            onBlur={(event) => {
              const name = event.target.value.trim();
              if (name && name !== rec.name) setField(rec.ref, "name", name);
              else event.target.value = rec.name;
            }}
            className={cn(
              "type-title -mx-1.5 w-[calc(100%+0.75rem)] min-w-0 truncate rounded-md bg-transparent px-1.5 outline-none hover:bg-(--wash-hover) focus:bg-popover focus:outline-2 focus:outline-ring focus:outline-solid",
              compact ? "text-lg" : "text-xl",
            )}
          />
          {(company ?? title) && (
            <p className="flex min-w-0 items-center gap-1.5 text-text-2">
              {title && <span className="truncate">{title}</span>}
              {title && company && <span className="shrink-0">at</span>}
              {company && (
                <RecordLink to={company} mark={false} className="shrink-0 text-foreground" />
              )}
            </p>
          )}
          {!company && !title && rec.kind === "company" && (
            <p className="truncate text-text-2">
              {String(rec.values.domain ?? "") || KIND_NAME.company.one}
            </p>
          )}
        </div>
      </div>
      {about && <p className="text-pretty text-text-2">{about}</p>}
      <div className="flex items-center gap-1.5">
        <Button variant="outline" size="sm" onClick={() => onDo("email")} title="Email  E">
          <Mail data-icon="inline-start" />
          Email
        </Button>
        <Button variant="outline" size="sm" onClick={() => onDo("note")} title="Note  C">
          <NotebookPen data-icon="inline-start" />
          Note
        </Button>
        <Button variant="outline" size="sm" onClick={() => onDo("task")} title="Task  T">
          <SquareCheck data-icon="inline-start" />
          Task
        </Button>
        <More data={data} rec={rec} />
      </div>
    </div>
  );
}

function More({ data, rec }: { data: Data; rec: Rec }) {
  const { ws } = store.get();
  const kind = KIND_NAME[rec.kind];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="More" />}>
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="w-52">
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={() =>
              copy(`${window.location.origin}/${ws}/crm/${kind.page}/${rec.ref}`, "Link copied")
            }
          >
            <Copy />
            Copy link
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() =>
              copy(
                `snowblocks://${ws}/crm/${kind.one}/${rec.ref.split(":")[1] ?? ""}`,
                "Reference copied",
              )
            }
          >
            <Bot />
            Copy for your agent
          </DropdownMenuItem>
          {rec.kind === "deal" && isOpen(data, rec) && (
            <DropdownMenuItem onClick={() => openWindow("pause", { refs: [rec.ref] })}>
              <Pause />
              Pause
            </DropdownMenuItem>
          )}
          {rec.kind !== "deal" && (
            <DropdownMenuItem onClick={() => openWindow("merge", { refs: [rec.ref] })}>
              <GitMerge />
              Merge with another
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          variant="destructive"
          onClick={() => {
            deleteAll([rec.ref]);
            if (store.get().peek) closePeek();
            else go(`b/crm/${kind.page}`);
          }}
        >
          <Trash2 />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
