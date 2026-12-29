// PROTOTYPE ONLY. Who or what the page is about, and what can be done with it.
import {
  Bot,
  Copy,
  GitMerge,
  Mail,
  MoreHorizontal,
  NotebookPen,
  Pause,
  PhoneCall,
  SquareCheck,
  Trash2,
} from "lucide-react";
import { useState } from "react";

import { cn } from "@/lib/utils";

import { closePeek, leaveRecord } from "../../../nav";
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
import { OpenItems } from "../open-items";
import { copyText } from "./copy";

export type Do = "email" | "note" | "task" | "call";

/** The name, which is changed where it stands. A long one takes the lines it needs. */
function Name({ rec, size }: { rec: Rec; size: string }) {
  return (
    <textarea
      data-fixed
      rows={1}
      key={`${rec.ref}/${rec.name}`}
      defaultValue={rec.name}
      aria-label="Name"
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          event.currentTarget.blur();
        }
        if (event.key === "Escape") {
          event.currentTarget.value = rec.name;
          event.currentTarget.blur();
        }
      }}
      onBlur={(event) => {
        const name = event.target.value.replace(/\s+/g, " ").trim();
        if (name && name !== rec.name) setField(rec.ref, "name", name);
        else event.target.value = rec.name;
      }}
      className={cn(
        "type-title -mx-1.5 field-sizing-content w-[calc(100%+0.75rem)] min-w-0 resize-none rounded-md bg-transparent px-1.5 outline-none hover:bg-(--wash-hover) focus:bg-popover focus:outline-2 focus:outline-ring focus:outline-solid",
        size,
      )}
    />
  );
}

/** What the company does, in a sentence or two. */
function Description({ rec }: { rec: Rec }) {
  const about = typeof rec.values.about === "string" ? rec.values.about : "";
  const [editing, setEditing] = useState(false);
  if (editing)
    return (
      <textarea
        autoFocus
        rows={2}
        defaultValue={about}
        aria-label="Description"
        placeholder="What they do"
        onFocus={(event) => event.target.setSelectionRange(about.length, about.length)}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            event.currentTarget.blur();
          }
          if (event.key === "Escape") {
            event.currentTarget.value = about;
            event.currentTarget.blur();
          }
        }}
        onBlur={(event) => {
          const next = event.target.value.trim();
          setEditing(false);
          if (next !== about) setField(rec.ref, "about", next || null);
        }}
        className="-mx-1.5 field-sizing-content max-w-prose resize-none rounded-md bg-popover px-1.5 outline-2 outline-ring outline-solid placeholder:text-faint"
      />
    );
  return (
    <button
      data-fixed
      type="button"
      onClick={() => setEditing(true)}
      aria-label={about ? "Change the description" : "Add a description"}
      className={cn(
        "-mx-1.5 max-w-prose rounded-md px-1.5 text-left text-pretty outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring",
        about ? "text-text-2" : "self-start text-text-3 hover:text-foreground",
      )}
    >
      {about || "Add a description"}
    </button>
  );
}

export function Head({
  data,
  rec,
  mode,
  onDo,
  wide = false,
}: {
  data: Data;
  rec: Rec;
  mode: "peek" | "page";
  onDo: (what: Do) => void;
  /** Across the whole page, with the buttons at its end. */
  wide?: boolean;
}) {
  const company = typeof rec.values.company === "string" ? rec.values.company : undefined;
  const title = typeof rec.values.title === "string" ? rec.values.title : "";
  const buttons = (
    <div className="flex shrink-0 items-center gap-1.5">
      <Button
        data-changes
        variant="outline"
        size="sm"
        onClick={() => onDo("email")}
        title="Email  E"
      >
        <Mail data-icon="inline-start" />
        Email
      </Button>
      <Button data-changes variant="outline" size="sm" onClick={() => onDo("note")} title="Note  C">
        <NotebookPen data-icon="inline-start" />
        Note
      </Button>
      <Button data-changes variant="outline" size="sm" onClick={() => onDo("task")} title="Task  T">
        <SquareCheck data-icon="inline-start" />
        Task
      </Button>
      {wide && (
        <Button data-changes variant="outline" size="sm" onClick={() => onDo("call")}>
          <PhoneCall data-icon="inline-start" />
          Log a call
        </Button>
      )}
      <More data={data} rec={rec} mode={mode} onDo={onDo} wide={wide} />
    </div>
  );
  return (
    <div className={cn("flex min-w-0 flex-col", wide ? "gap-(--space-3)" : "gap-(--space-4)")}>
      <div className={cn("flex items-start", wide ? "gap-3" : "gap-(--space-3-5)")}>
        <RecordMark rec={rec} size="lg" />
        <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5 self-center">
          <Name rec={rec} size="text-xl" />
          {(company ?? title) && (
            <p className="text-pretty text-text-2">
              {title}
              {title && company && " at "}
              {company && (
                <RecordLink to={company} mark={false} className="inline text-foreground" />
              )}
            </p>
          )}
          {rec.kind === "company" && (
            <p className="truncate text-text-2">
              {String(rec.values.domain ?? "") || KIND_NAME.company.one.replace(/^c/, "C")}
            </p>
          )}
        </div>
        {wide && buttons}
      </div>
      {rec.kind === "company" && <Description key={rec.ref} rec={rec} />}
      {!wide && buttons}
    </div>
  );
}

function More({
  data,
  rec,
  mode,
  onDo,
  wide,
}: {
  data: Data;
  rec: Rec;
  mode: "peek" | "page";
  onDo: (what: Do) => void;
  /** There is room for a call beside the menu. */
  wide: boolean;
}) {
  const { ws } = store.get();
  const kind = KIND_NAME[rec.kind];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="More" />}>
        <MoreHorizontal />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuGroup>
          <OpenItems of={rec.ref} from={mode} />
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          {!wide && (
            <DropdownMenuItem data-changes onClick={() => onDo("call")}>
              <PhoneCall />
              Log a call
            </DropdownMenuItem>
          )}
          <DropdownMenuItem
            onClick={() =>
              copyText(`${window.location.origin}/${ws}/crm/${kind.page}/${rec.ref}`, "Link copied")
            }
          >
            <Copy />
            Copy link
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() =>
              copyText(
                `snowblocks://${ws}/crm/${kind.one}/${rec.ref.split(":")[1] ?? ""}`,
                "Reference copied",
              )
            }
          >
            <Bot />
            Copy for your agent
          </DropdownMenuItem>
          {rec.kind === "deal" && isOpen(data, rec) && (
            <DropdownMenuItem data-changes onClick={() => openWindow("pause", { refs: [rec.ref] })}>
              <Pause />
              Pause
            </DropdownMenuItem>
          )}
          {rec.kind !== "deal" && (
            <DropdownMenuItem data-changes onClick={() => openWindow("merge", { refs: [rec.ref] })}>
              <GitMerge />
              Merge with another
            </DropdownMenuItem>
          )}
        </DropdownMenuGroup>
        <DropdownMenuSeparator data-changes />
        <DropdownMenuItem
          data-changes
          variant="destructive"
          onClick={() => {
            deleteAll([rec.ref]);
            if (mode === "peek") closePeek();
            else leaveRecord();
          }}
        >
          <Trash2 />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
