// PROTOTYPE ONLY. Writing down a call or a meeting that is in no calendar. It counts as contact
// like any other, with or without a mailbox.
import { useState } from "react";

import { cn } from "@/lib/utils";

import { Button } from "../../../ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { About } from "../about-picker";
import { told } from "../actions";
import { dayLabel, NOW, TODAY } from "../dates";
import { SelectChevron } from "../marks";
import { logMeeting, MY_ID, type Data, type Kind, type Rec, type Ref } from "../model";
import { PickDay } from "../pickers";
import { RichEditor } from "../rich-editor";
import { namesOf, nearestOf, peopleOf } from "./who";

const PEOPLE_ONLY: Kind[] = ["person"];

export function LogCall({
  data,
  rec,
  close,
  bare = false,
  className,
}: {
  data: Data;
  rec: Rec;
  close: () => void;
  bare?: boolean;
  className?: string;
}) {
  const [what, setWhat] = useState<"call" | "meeting">("call");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [people, setPeople] = useState<Ref[]>(() => {
    const nearest = nearestOf(data, rec);
    return nearest ? [nearest.ref] : [];
  });
  const [day, setDay] = useState(TODAY);
  const [time, setTime] = useState(NOW.slice(11, 16));
  const [minutes, setMinutes] = useState("15");
  const [picking, setPicking] = useState(false);
  const near = peopleOf(data, rec).map((person) => person.ref);
  const goodTime = /^([01]?\d|2[0-3]):[0-5]\d$/.test(time);
  const ready = goodTime && (body.trim() !== "" || title.trim() !== "");
  const save = () => {
    if (!ready) return;
    const name = what === "call" ? "Call" : "Meeting";
    close();
    told(
      `${name} logged`,
      logMeeting({
        title: title.trim() || `${name}${people.length ? ` with ${namesOf(data, people)}` : ""}`,
        start: `${day}T${time.padStart(5, "0")}`,
        minutes: Number(minutes) || 15,
        with: [MY_ID, ...people],
        place: what === "call" ? "Phone" : "In person",
        about: [rec.ref],
        logged: what,
        ...(body.trim() ? { summary: body } : {}),
      }),
    );
  };
  const small =
    "h-6 rounded-md bg-(--wash-on) px-1.5 text-center tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-ring aria-invalid:ring-2 aria-invalid:ring-destructive";
  return (
    <form
      aria-label="Log a call or a meeting"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      className={cn(
        "flex min-w-0 flex-col",
        !bare && "rounded-lg border border-hair-2 bg-card shadow-(--sh-card)",
        className,
      )}
    >
      <div className="flex min-h-(--ctl) flex-wrap items-center gap-x-2 gap-y-1 border-b border-hair px-2 py-1">
        <span role="radiogroup" aria-label="What it was" className="flex">
          {(["call", "meeting"] as const).map((one) => (
            <button
              key={one}
              type="button"
              role="radio"
              aria-checked={what === one}
              onClick={() => setWhat(one)}
              className={cn(
                "h-6 rounded-md px-2 text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
                what === one && "bg-(--wash-on) font-medium text-foreground",
              )}
            >
              {one === "call" ? "Call" : "Meeting"}
            </button>
          ))}
        </span>
        <span className="text-text-3">with</span>
        <About
          value={people}
          onChange={setPeople}
          kinds={PEOPLE_ONLY}
          near={near}
          empty="Add a contact"
        />
      </div>
      <div className="flex min-h-(--ctl) flex-wrap items-center gap-1.5 border-b border-hair px-3 py-1 text-text-2">
        <Popover open={picking} onOpenChange={setPicking}>
          <PopoverTrigger
            render={
              <button
                type="button"
                aria-label="Day"
                className="flex h-6 items-center gap-1 rounded-md bg-(--wash-on) px-1.5 text-foreground outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
            }
          >
            {dayLabel(day)}
            <SelectChevron />
          </PopoverTrigger>
          <PopoverContent align="start" className="w-60">
            <PickDay
              value={day}
              clear={null}
              onPick={(next) => {
                if (next) setDay(next);
                setPicking(false);
              }}
            />
          </PopoverContent>
        </Popover>
        at
        <input
          aria-label="Time"
          aria-invalid={!goodTime || undefined}
          value={time}
          onChange={(event) => setTime(event.target.value.replace(".", ":"))}
          className={cn(small, "w-14 text-foreground")}
        />
        for
        <input
          aria-label="Minutes"
          inputMode="numeric"
          value={minutes}
          onChange={(event) => setMinutes(event.target.value.replace(/\D/g, ""))}
          className={cn(small, "w-10 text-foreground")}
        />
        minutes
      </div>
      <input
        autoFocus
        aria-label="What it was about"
        placeholder="What it was about"
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        className="h-(--ctl) border-b border-hair bg-transparent px-3 font-medium outline-none placeholder:font-normal placeholder:text-faint"
      />
      <RichEditor
        value=""
        onChange={setBody}
        onSubmit={save}
        label="What was said"
        placeholder="What was said"
        className="min-h-16"
      >
        {(tools, text) => (
          <>
            <div className="max-h-[36vh] overflow-y-auto px-3 py-2.5">{text}</div>
            <div className="flex flex-wrap items-center gap-1 border-t border-hair p-(--space-1-5)">
              {tools}
              <span className="ml-auto flex gap-1.5">
                <Button type="button" variant="ghost" size="sm" onClick={close}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={!ready} title="⌘ Enter">
                  {what === "call" ? "Log call" : "Log meeting"}
                </Button>
              </span>
            </div>
          </>
        )}
      </RichEditor>
    </form>
  );
}
