import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from "react";
import { createPortal } from "react-dom";

import { LaunchFailure, useWayOut } from "@/components/outside";
import { useSource } from "@/features/records/source";
import { hasPage } from "@/lib/kinds";
import type { Question } from "@/sync/records/together";

import { edit, type Editor, type Shown } from "./editor";
import type { InTrash, NameOf } from "./names";
import type { Naming } from "./naming";
import "./note-text.css";
import { NoteTools } from "./note-tools";
import { useWhom, WhomList } from "./whom-list";

export type NoteHandle = Pick<Editor, "text" | "take" | "focus" | "resume">;
export type WritingProps = {
  /** The text that it begins with. A later one goes in with `take`. */
  start: string;
  /** How it is read out. */
  label: string;
  placeholder?: string;
  /** Today's name of whoever is mentioned. */
  nameOf: NameOf;
  /** Which of them are in the trash. */
  inTrash?: InTrash;
  /** The most characters a text may have. A paste that goes over it is not taken. */
  most?: number;
  hasFocus?: boolean;
  /** Somebody wrote, and this is the text to save. Never after `take`. */
  onChange?: (text: string) => void;
  onLeave?: () => void;
  /** A paste was refused, because the text would have had so many characters. */
  onTooLong?: (length: number) => void;
  ref?: Ref<NoteHandle>;
  /** Lines that somebody else changed too. Each is asked about below it, with what `asks` gives. */
  questions?: Question[] | undefined;
  asks?: (question: Question, at: number) => ReactNode;
  /** Puts the tools beside the text. Without the editor there are none yet. */
  children?: (tools: ReactNode, text: ReactNode) => ReactNode;
};

const none: Question[] = [];
const nowhere: InTrash = () => false;

/** The editor. Ask for it through `NoteEditor`, which loads it. */
export function NoteWriting(props: WritingProps) {
  const {
    nameOf,
    inTrash = nowhere,
    placeholder = "",
    ref,
    children,
    questions = none,
    asks,
  } = props;
  const place = useRef<HTMLDivElement>(null);
  const editor = useRef<Editor>(null);
  const [shown, setShown] = useState<Shown>();
  const { open } = useSource();
  const whom = useWhom();
  const [naming, setNaming] = useState<Naming & { isAbove: boolean }>();
  const [made, setMade] = useState<Editor | null>(null);
  const { failure, goOut } = useWayOut();
  const now = useRef({ ...props, open, goOut });
  useLayoutEffect(() => {
    now.current = { ...props, open, goOut };
  });
  useLayoutEffect(() => {
    const { start, label, nameOf, inTrash = nowhere, most = 50_000, hasFocus } = now.current;
    const element = document.createElement("div");
    place.current!.append(element);
    const made = edit(element, {
      ...{ text: start, label, nameOf, inTrash, whom, most },
      placeholder: now.current.placeholder ?? "",
      onChange: (text) => now.current.onChange?.(text),
      onLeave: () => now.current.onLeave?.(),
      onTooLong: (length) => now.current.onTooLong?.(length),
      onShown: setShown,
      onNaming: setNaming,
      onFollow(to, separate) {
        if ("link" in to) now.current.goOut(to.link);
        else if (hasPage(to.mention)) now.current.open(to.mention, to.id, { separate });
      },
    });
    editor.current = made;
    setMade(made);
    if (hasFocus) made.focus();
    return () => {
      made.end();
      element.remove();
    };
  }, [whom]);
  useEffect(() => editor.current?.rename(nameOf, inTrash), [nameOf, inTrash]);
  useImperativeHandle(
    ref,
    () => ({
      text: () => editor.current!.text(),
      take: (text, isOwn) => editor.current!.take(text, isOwn),
      focus: () => editor.current!.focus(),
      resume: () => editor.current!.resume(),
    }),
    [],
  );
  // The editor puts each of these below its line, and what is in it belongs to the page.
  const [places, setPlaces] = useState<HTMLElement[]>([]);
  while (places.length < questions.length) {
    const place = document.createElement("div");
    place.contentEditable = "false";
    places.push(place);
    setPlaces([...places]);
  }
  useLayoutEffect(() => {
    editor.current?.ask(
      questions.map(({ line, mine }, at) => ({
        ...{ line, place: places[at]!, hasLine: mine !== undefined },
      })),
    );
  }, [questions, places]);

  const tools = <NoteTools shown={shown} editor={editor} />;
  const text = (
    <div className="relative">
      {shown?.isEmpty && placeholder && (
        <p aria-hidden className="pointer-events-none absolute inset-0 text-text-3">
          {placeholder}
        </p>
      )}
      <div ref={place} />
      <WhomList {...{ whom, at: naming, editor: made }} />
      <LaunchFailure error={failure} />
      {questions.map((question, at) => createPortal(asks?.(question, at), places[at]!, at))}
    </div>
  );
  return children ? (
    children(tools, text)
  ) : (
    <>
      {tools}
      {text}
    </>
  );
}
