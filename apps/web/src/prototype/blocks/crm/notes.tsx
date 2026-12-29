// PROTOTYPE ONLY. The page Notes: every note, found by its words, by who wrote it and by what it is
// about, with the open one beside the list. On the phone it is one or the other.
import { ArrowLeft, CalendarDays, ChevronDown, NotebookPen, Plus, Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";

import { cn } from "@/lib/utils";

import { useDevice } from "../../nav";
import { useHeldState } from "../../state";
import { Button } from "../../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../ui/popover";
import { PickAny } from "./about-picker";
import { daysSince, periodOf, timeOf, whenLabel } from "./dates";
import { Nothing } from "./empty";
import { Actor, RecordMark, whoName } from "./marks";
import { addNote, recordIn, useCrm, type Data, type Note, type Ref } from "./model";
import { NotePaper } from "./note-paper";
import { Pick } from "./pickers";
import { companiesOf } from "./many";
import { mentionsIn, wordsOf } from "./rich-text";
import { gistOf } from "./values";

const fold = (text: string) =>
  text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Everything a note could be remembered by: its words, its records and who wrote it. */
const wordsFor = (data: Data, note: Note) =>
  fold(
    [
      note.title,
      wordsOf(note.body),
      whoName(note.by),
      ...note.about.map((ref) => recordIn(data, ref)?.name ?? ""),
    ].join(" "),
  );
/** The words around what was searched, or how the note begins. */
function excerpt(note: Note, search: string): string {
  const text = gistOf(note.body);
  const at = search ? fold(text).indexOf(fold(search)) : -1;
  return at > 40 ? `…${text.slice(text.lastIndexOf(" ", at - 20) + 1)}` : text || "Empty";
}

export function Notes() {
  const data = useCrm();
  const phone = useDevice() === "phone";
  const [search, setSearch] = useHeldState("notes/search", "");
  const [who, setWho] = useHeldState<string | null>("notes/who", null);
  const [about, setAbout] = useHeldState<Ref | null>("notes/about", null);
  const [fresh, setFresh] = useState<string | null>(null);
  const all = useMemo(
    () => Object.values(data.notes).sort((a, b) => b.created.localeCompare(a.created)),
    [data.notes],
  );
  const [open, setOpen] = useHeldState<string | null>(
    "notes/open",
    phone ? null : (all[0]?.id ?? null),
  );
  const notes = useMemo(() => {
    const words = fold(search).split(/\s+/).filter(Boolean);
    return all.filter((note) => {
      if (who && whoName(note.by) !== who) return false;
      // The notes of a company are also those of its contacts and deals.
      if (
        about &&
        ![...note.about, ...mentionsIn(note.body)].some((ref) => {
          const rec = recordIn(data, ref);
          return ref === about || (rec !== undefined && companiesOf(rec).includes(about));
        })
      )
        return false;
      if (words.length === 0) return true;
      const text = wordsFor(data, note);
      return words.every((word) => text.includes(word));
    });
  }, [all, data, search, who, about]);
  // Beside a list that was narrowed stands one of what is left.
  const wanted = open ? data.notes[open] : undefined;
  const note = phone || (wanted && notes.some((one) => one.id === wanted.id)) ? wanted : notes[0];
  const add = () => {
    const id = addNote({ title: "", body: "", about: about ? [about] : [] });
    setSearch("");
    setWho(null);
    setFresh(id);
    setOpen(id);
  };
  const latest = useRef(add);
  useEffect(() => {
    latest.current = add;
  });
  useEffect(() => {
    const listen = () => latest.current();
    window.addEventListener("crm-new", listen);
    return () => window.removeEventListener("crm-new", listen);
  }, []);
  if (all.length === 0)
    return (
      <Nothing
        icon={<NotebookPen />}
        title="No notes yet"
        text="Every note about a company, a contact or a deal is here."
      >
        <Button data-changes onClick={add}>
          <Plus data-icon="inline-start" />
          New note
        </Button>
      </Nothing>
    );
  const filtered = search.trim() !== "" || who !== null || about !== null;
  return (
    <div className="flex min-h-0 flex-1">
      {!(phone && note) && (
        <div className="flex w-88 shrink-0 flex-col border-r border-hair max-sm:w-full max-sm:border-r-0">
          <div className="flex shrink-0 flex-col gap-1 border-b border-hair px-(--space-3) py-(--space-2)">
            <div className="flex items-center gap-1.5">
              <label className="flex h-(--ctl) min-w-0 flex-1 items-center gap-2 surface-field rounded-lg px-2.5 focus-within:outline-2 focus-within:-outline-offset-1 focus-within:outline-ring focus-within:outline-solid">
                <Search className="size-4 shrink-0 text-icon" aria-hidden />
                <input
                  type="search"
                  aria-label="Search notes"
                  placeholder="Search notes"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape" && search) {
                      event.stopPropagation();
                      setSearch("");
                    }
                  }}
                  className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
                />
              </label>
              <Button
                data-changes
                variant="outline"
                size="icon"
                aria-label="New note"
                title="New note  N"
                onClick={add}
              >
                <Plus />
              </Button>
            </div>
            <div className="flex min-w-0 items-center gap-1">
              <By all={all} who={who} onWho={setWho} />
              <For data={data} about={about} onAbout={setAbout} />
              <span className="ml-auto shrink-0 pr-1 text-xs text-text-3 tabular-nums">
                {filtered ? `${String(notes.length)} of ${String(all.length)}` : all.length}
              </span>
            </div>
          </div>
          <div data-keep="notes" className="relative min-h-0 flex-1 overflow-y-auto p-(--space-2)">
            {notes.length === 0 && (
              <div className="flex flex-col items-start gap-(--space-2) px-2 py-(--space-4) text-text-2">
                No note matches.
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setSearch("");
                    setWho(null);
                    setAbout(null);
                  }}
                >
                  Show all notes
                </Button>
              </div>
            )}
            {notes.map((entry, index) => {
              const [first, ...more] = entry.about.flatMap((ref) => recordIn(data, ref) ?? []);
              const now = periodOf(entry.created);
              const before = notes[index - 1];
              const head = !before || periodOf(before.created) !== now;
              return (
                <div key={entry.id}>
                  {head && (
                    <h2 className="px-2 pt-(--space-3) pb-1 text-xs font-medium text-text-3">
                      {now}
                    </h2>
                  )}
                  <button
                    type="button"
                    aria-current={entry.id === note?.id ? "true" : undefined}
                    onClick={() => setOpen(entry.id)}
                    className={cn(
                      "flex w-full flex-col gap-0.5 rounded-lg px-2 py-(--space-2) text-left outline-none hover:bg-(--wash-hover) focus-visible:ring-2 focus-visible:ring-ring",
                      entry.id === note?.id && "bg-(--wash-on) hover:bg-(--wash-on)",
                    )}
                  >
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate font-medium">
                        {entry.title || "Untitled"}
                      </span>
                      {entry.meeting && (
                        <CalendarDays
                          className="size-3.5 shrink-0 text-icon"
                          aria-label="From a meeting"
                        />
                      )}
                      <span className="shrink-0 text-xs text-text-3 tabular-nums">
                        {
                          // Under the heading of its day, only the time says something new.
                          daysSince(entry.created) <= 1
                            ? (timeOf(entry.created) ?? whenLabel(entry.created))
                            : whenLabel(entry.created)
                        }
                      </span>
                    </span>
                    <span className="line-clamp-2 text-text-2">
                      {excerpt(entry, search.trim())}
                    </span>
                    <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-text-3">
                      <Actor who={entry.by} />
                      {first && (
                        <>
                          <RecordMark rec={first} size="xs" />
                          <span className="truncate">{first.name}</span>
                          {more.length > 0 && <span className="shrink-0">+{more.length}</span>}
                        </>
                      )}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
      {note && (
        <div
          data-keep="note"
          className="relative min-w-0 flex-1 overflow-y-auto px-(--space-8) py-(--space-6) max-sm:px-4 max-sm:py-(--space-3)"
        >
          {phone && (
            <Button variant="ghost" className="mb-2 -ml-3" onClick={() => setOpen(null)}>
              <ArrowLeft data-icon="inline-start" />
              All notes
            </Button>
          )}
          <div className="mx-auto max-w-2xl">
            <NotePaper
              key={note.id}
              note={note}
              large
              autoFocus={note.id === fresh}
              onGone={() =>
                setOpen(phone ? null : (notes.find((one) => one.id !== note.id)?.id ?? null))
              }
            />
          </div>
        </div>
      )}
      {!note && !phone && <p className="m-auto text-text-2">Choose a note to read it.</p>}
    </div>
  );
}

const CHIP =
  "flex h-(--ctl-xs) min-w-0 items-center gap-1 rounded-md px-1.5 text-text-2 outline-none hover:bg-(--wash-hover) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring aria-expanded:bg-(--wash-on)";

function By({
  all,
  who,
  onWho,
}: {
  all: Note[];
  who: string | null;
  onWho: (who: string | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const writers = [...new Map(all.map((note) => [whoName(note.by), note.by])).entries()].sort(
    ([a], [b]) => a.localeCompare(b),
  );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <button
            type="button"
            className={cn(CHIP, "shrink-0", who && "bg-(--wash-on) font-medium text-foreground")}
          />
        }
      >
        {who ? `By ${who.split(" ")[0] ?? who}` : "By anyone"}
        <ChevronDown className="size-3 text-icon" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-56 p-1">
        <Pick
          choices={writers.map(([name, by]) => ({ id: name, name, mark: <Actor who={by} /> }))}
          value={who ? [who] : []}
          clear="Anyone"
          onPick={([name]) => {
            onWho(name ?? null);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}

function For({
  data,
  about,
  onAbout,
}: {
  data: Data;
  about: Ref | null;
  onAbout: (ref: Ref | null) => void;
}) {
  const [open, setOpen] = useState(false);
  const rec = about ? recordIn(data, about) : undefined;
  const noted = useMemo(
    () => [...new Set(Object.values(data.notes).flatMap((note) => note.about))],
    [data.notes],
  );
  if (rec)
    return (
      <span className="flex h-(--ctl-xs) min-w-0 items-center gap-1.5 rounded-md bg-(--wash-on) pl-1.5">
        <RecordMark rec={rec} size="xs" />
        <span className="truncate font-medium">{rec.name}</span>
        <button
          type="button"
          aria-label="About anything"
          title="About anything"
          onClick={() => onAbout(null)}
          className="grid h-full w-5 shrink-0 place-items-center rounded-md text-icon outline-none hover:text-foreground max-sm:w-9 focus-visible:ring-2 focus-visible:ring-ring"
        >
          <X className="size-3" />
        </button>
      </span>
    );
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger render={<button type="button" className={CHIP} />}>
        <span className="truncate">About anything</span>
        <ChevronDown className="size-3 shrink-0 text-icon" aria-hidden />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-72 p-1">
        <PickAny
          value={[]}
          near={noted}
          onPick={(ref) => {
            onAbout(ref);
            setOpen(false);
          }}
        />
      </PopoverContent>
    </Popover>
  );
}
