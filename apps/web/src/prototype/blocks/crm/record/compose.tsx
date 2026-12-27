// PROTOTYPE ONLY. Writing to one person or a few, and answering. What was begun waits until it is
// sent or thrown away, also when somebody leaves the page. A sent email can be taken back for a
// moment and opens again as it was. Templates and sequences belong to Outreach.
import { ChevronDown, FileText, LayoutTemplate, Paperclip, Plus, X } from "lucide-react";
import { useMemo, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";

import { cn } from "@/lib/utils";

import { go, useBlocks } from "../../../nav";
import { Button } from "../../../ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "../../../ui/dropdown-menu";
import { Input } from "../../../ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "../../../ui/popover";
import { told } from "../actions";
import { emailsOf } from "../many";
import { RecordMark } from "../marks";
import {
  MY_ID,
  recordIn,
  recordsOf,
  sendEmail,
  setField,
  type Data,
  type Email,
  type Rec,
  type Ref,
} from "../model";
import { Pick } from "../pickers";
import { RichEditor, type EditorHandle } from "../rich-editor";
import { readValue } from "../values";
import { sizeOf } from "./file-look";
import { isContact, namesOf, nearestOf, peopleOf } from "./who";

type Draft = {
  to: Ref[];
  cc: Ref[] | null;
  subject: string;
  body: string;
  files: { name: string; size: string }[];
  /** The address of somebody who has several, where it is not the main one. */
  at?: Record<Ref, string>;
};
/** What is begun, by record and conversation. */
const drafts = new Map<string, Draft>();
const keyOf = (rec: Rec, thread?: Email[]) => `${rec.ref}/${thread?.[0]?.thread ?? "new"}`;
export const hasDraft = (rec: Rec, thread?: Email[]): boolean =>
  drafts.get(keyOf(rec, thread))?.body.trim() !== undefined &&
  drafts.get(keyOf(rec, thread))?.body.trim() !== "";

const address = (rec: Rec | undefined) =>
  typeof rec?.values.email === "string" ? rec.values.email : "";

function begin(data: Data, rec: Rec, thread?: Email[]): Draft {
  if (thread) {
    const [last] = thread;
    const others = [...new Set([last?.from ?? "", ...(last?.to ?? [])])].filter(isContact);
    return {
      to: others,
      cc: last?.cc?.length ? last.cc.filter(isContact) : null,
      subject: last?.subject ?? "",
      body: "",
      files: [],
    };
  }
  const nearest = nearestOf(data, rec);
  return { to: nearest ? [nearest.ref] : [], cc: null, subject: "", body: "", files: [] };
}

function Recipients({
  data,
  label,
  value,
  near,
  at = {},
  onAt,
  onChange,
  children,
}: {
  data: Data;
  label: string;
  value: Ref[];
  near: Rec[];
  at?: Record<Ref, string> | undefined;
  onAt: (ref: Ref, address: string) => void;
  onChange: (refs: Ref[]) => void;
  children?: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const choices = useMemo(() => {
    if (!open) return [];
    const first = new Set(near.map((rec) => rec.ref));
    return recordsOf(data, "person")
      .filter((rec) => address(rec) && !value.includes(rec.ref))
      .sort((a, b) => Number(first.has(b.ref)) - Number(first.has(a.ref)))
      .map((rec) => ({
        id: rec.ref,
        name: rec.name,
        mark: <RecordMark rec={rec} />,
        note: recordIn(data, String(rec.values.company ?? ""))?.name ?? "",
      }));
  }, [data, near, open, value]);
  return (
    <div className="flex min-h-(--ctl) flex-wrap items-center gap-1 border-b border-hair py-1 pr-2 pl-3">
      <span className="mr-1 text-text-3">{label}</span>
      {value.map((ref) => {
        const rec = recordIn(data, ref);
        return rec ? (
          <span
            key={ref}
            title={at[ref] ?? address(rec)}
            className="flex h-(--ctl-xs) min-w-0 items-center gap-1 rounded-md bg-(--wash-on) pl-1.5"
          >
            <span className="truncate">{rec.name}</span>
            {emailsOf(rec).length > 1 && (
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <button
                      type="button"
                      aria-label={`Address of ${rec.name}`}
                      className="flex h-(--ctl-xs) min-w-0 items-center gap-0.5 rounded-md px-1 text-text-2 outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    />
                  }
                >
                  <span className="truncate">{at[ref] ?? address(rec)}</span>
                  <ChevronDown className="size-3 shrink-0 text-icon" aria-hidden />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-auto">
                  <DropdownMenuRadioGroup
                    value={at[ref] ?? address(rec)}
                    onValueChange={(next) => onAt(ref, String(next))}
                  >
                    {emailsOf(rec).map((one) => (
                      <DropdownMenuRadioItem key={one} value={one}>
                        {one}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
            <button
              type="button"
              aria-label={`Remove ${rec.name}`}
              onClick={() => onChange(value.filter((one) => one !== ref))}
              className="grid size-(--ctl-xs) place-items-center rounded-md text-icon outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="size-3" />
            </button>
          </span>
        ) : null;
      })}
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger
          render={
            <button
              type="button"
              aria-label={`Add somebody to “${label}”`}
              title="Add somebody"
              className="flex h-(--ctl-xs) items-center gap-1 rounded-md px-1 text-icon outline-none hover:bg-(--wash-on) hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            />
          }
        >
          <Plus className="size-3.5" />
          {value.length === 0 && <span className="pr-1 text-text-2">Add a contact</span>}
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72 p-1">
          <Pick
            search
            placeholder="Find a contact"
            choices={choices}
            value={[]}
            onPick={([ref]) => {
              if (ref) onChange([...value, ref]);
              setOpen(false);
            }}
          />
        </PopoverContent>
      </Popover>
      <span className="ml-auto flex items-center">{children}</span>
    </div>
  );
}

/** Somebody without an address gets one here, and it stays on their page. */
function MissingAddress({ rec }: { rec: Rec }) {
  const [text, setText] = useState("");
  const [wrong, setWrong] = useState(false);
  const save = () => {
    const email = readValue({ id: "email", name: "Email", type: "email" }, text);
    if (email) setField(rec.ref, "email", email);
    else setWrong(true);
  };
  return (
    <div className="flex flex-wrap items-center gap-2 border-b border-hair px-3 py-1.5">
      <span className="text-text-2">{rec.name} has no email address.</span>
      <Input
        aria-label={`Email of ${rec.name}`}
        aria-invalid={wrong || undefined}
        placeholder="name@company.example"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          setWrong(false);
        }}
        onKeyDown={(event) => {
          if (event.key !== "Enter") return;
          event.preventDefault();
          save();
        }}
        className="h-(--ctl-sm) w-52 flex-1"
      />
      <Button type="button" size="sm" variant="outline" onClick={save}>
        Save
      </Button>
    </div>
  );
}

export function Compose({
  data,
  rec,
  thread,
  close,
  reopen,
  autoFocus = true,
  className,
}: {
  data: Data;
  rec: Rec;
  /** The conversation it answers, its newest email first. */
  thread?: Email[] | undefined;
  /** It was sent or put away. */
  close: () => void;
  /** It came back, because somebody took the sending back. */
  reopen: () => void;
  autoFocus?: boolean;
  className?: string;
}) {
  const key = keyOf(rec, thread);
  const [draft, setDraft] = useState<Draft>(() => drafts.get(key) ?? begin(data, rec, thread));
  const input = useRef<HTMLInputElement>(null);
  const editor = useRef<EditorHandle>(null);
  const hasOutreach = useBlocks().some((block) => block.id === "outreach");
  const near = peopleOf(data, rec);
  const change = (patch: Partial<Draft>) =>
    setDraft((now) => {
      const next = { ...now, ...patch };
      drafts.set(key, next);
      return next;
    });
  const onAt = (ref: Ref, one: string) => change({ at: { ...draft.at, [ref]: one } });
  const missing = draft.to
    .map((ref) => recordIn(data, ref))
    .find((person) => person && !address(person));
  const ready = draft.to.length > 0 && draft.body.trim() !== "" && !missing;
  const attach = (list: FileList | null) => {
    if (list?.length)
      change({
        files: [
          ...draft.files,
          ...[...list].map((file) => ({ name: file.name, size: sizeOf(file.size) })),
        ],
      });
  };
  const send = () => {
    const now = drafts.get(key) ?? draft;
    if (!ready || !now.body.trim()) return;
    const id = sendEmail({
      to: now.to,
      subject: now.subject.trim() || "No subject",
      body: now.body,
      ...(now.cc?.length ? { cc: now.cc } : {}),
      ...(now.files.length ? { files: now.files } : {}),
      ...(now.at ? { addresses: now.at } : {}),
      ...(thread?.[0] ? { thread: thread[0].thread } : {}),
    });
    drafts.delete(key);
    close();
    told(
      `Sent to ${namesOf(data, now.to)}`,
      id,
      Object.values(now.at ?? {}).join(", ") || undefined,
      () => {
        drafts.set(key, now);
        reopen();
      },
    );
  };
  return (
    <form
      aria-label={thread ? "Reply" : "New email"}
      onSubmit={(event) => {
        event.preventDefault();
        send();
      }}
      onKeyDown={(event) => {
        if (event.key !== "Escape" || event.defaultPrevented) return;
        event.preventDefault();
        event.stopPropagation();
        // What is written stays in sight. An empty one goes away.
        const now = drafts.get(key) ?? draft;
        if (now.body.trim() || now.subject.trim() || now.files.length > 0)
          (event.target as HTMLElement).blur();
        else close();
      }}
      onDragOver={(event) => {
        event.preventDefault();
        event.stopPropagation();
      }}
      onDrop={(event) => {
        event.preventDefault();
        event.stopPropagation();
        attach(event.dataTransfer.files);
      }}
      className={cn(
        "@container flex min-w-0 flex-col rounded-lg border border-hair-2 bg-card shadow-(--sh-card)",
        className,
      )}
    >
      <Recipients
        data={data}
        label="To"
        value={draft.to}
        near={near}
        at={draft.at}
        onAt={onAt}
        onChange={(to) => change({ to })}
      >
        {draft.cc === null && (
          <Button type="button" variant="ghost" size="xs" onClick={() => change({ cc: [] })}>
            Cc
          </Button>
        )}
      </Recipients>
      {draft.cc !== null && (
        <Recipients
          data={data}
          label="Cc"
          value={draft.cc}
          near={near}
          at={draft.at}
          onAt={onAt}
          onChange={(cc) => change({ cc })}
        />
      )}
      {missing && <MissingAddress key={missing.ref} rec={missing} />}
      {!thread && (
        <input
          aria-label="Subject"
          placeholder="Subject"
          autoFocus={autoFocus && draft.to.length > 0}
          value={draft.subject}
          onChange={(event) => change({ subject: event.target.value })}
          onKeyDown={(event) => {
            if (event.key !== "Enter") return;
            event.preventDefault();
            if (event.metaKey || event.ctrlKey) send();
            else editor.current?.focus();
          }}
          className="h-(--ctl) min-w-0 border-b border-hair bg-transparent px-3 font-medium outline-none placeholder:font-normal placeholder:text-faint"
        />
      )}
      <RichEditor
        value={draft.body}
        onChange={(body) => change({ body })}
        onSubmit={send}
        label={thread ? "Reply" : "Email"}
        placeholder={thread ? `Reply to ${namesOf(data, draft.to) || "them"}` : "Write an email"}
        autoFocus={autoFocus && thread !== undefined}
        handle={editor}
        className="min-h-24"
      >
        {(tools, text) => (
          <>
            <div className="max-h-[40vh] overflow-y-auto px-3 py-2.5">{text}</div>
            {draft.files.length > 0 && (
              <div className="flex flex-wrap gap-1.5 px-3 pb-2.5">
                {draft.files.map((file, index) => (
                  <span
                    key={`${file.name}-${String(index)}`}
                    className="flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-md border border-hair-2 pl-2"
                  >
                    <FileText className="size-3.5 shrink-0 text-icon" aria-hidden />
                    <span className="truncate">{file.name}</span>
                    <span className="shrink-0 text-xs text-text-3">{file.size}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${file.name}`}
                      onClick={() => change({ files: draft.files.filter((_, at) => at !== index) })}
                      className="grid size-(--ctl-xs) place-items-center rounded-md text-icon outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                    >
                      <X className="size-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-1 border-t border-hair p-(--space-1-5)">
              <Button
                type="submit"
                size="sm"
                className="mr-1"
                disabled={!ready}
                title={`From ${MY_ID}@tidewater.example  ⌘ Enter`}
              >
                Send
              </Button>
              {tools}
              <span aria-hidden className="mx-0.5 h-4 w-px bg-hair-2" />
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Attach a file"
                title="Attach a file"
                onClick={() => input.current?.click()}
              >
                <Paperclip />
              </Button>
              <input
                ref={input}
                type="file"
                multiple
                hidden
                onChange={(event) => {
                  attach(event.target.files);
                  event.target.value = "";
                }}
              />
              {hasOutreach && (
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className="font-normal text-text-2"
                  title="Templates are in Outreach"
                  onClick={() => go("b/outreach/templates")}
                >
                  <LayoutTemplate />
                  <span className="@max-lg:sr-only">Use a template</span>
                </Button>
              )}
              <span className="ml-auto flex items-center gap-1.5">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    const kept = drafts.get(key);
                    drafts.delete(key);
                    close();
                    if (kept?.body.trim())
                      toast("The draft is discarded", {
                        id: `draft-${key}`,
                        action: {
                          label: "Undo",
                          onClick: () => {
                            drafts.set(key, kept);
                            reopen();
                          },
                        },
                      });
                  }}
                >
                  Discard
                </Button>
              </span>
            </div>
          </>
        )}
      </RichEditor>
    </form>
  );
}
