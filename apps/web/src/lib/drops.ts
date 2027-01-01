import { useLayoutEffect, useRef, type RefObject } from "react";

/** What is dragged began on this page, such as a picture in it. That is no file of anybody. */
let isOwn = false;

const elementOf = (target: EventTarget | null) =>
  target instanceof Element ? target : target instanceof Node ? target.parentElement : null;
const canBeTyped = (target: EventTarget | null) => {
  const element = elementOf(target);
  return (
    !!element?.closest("input, textarea") ||
    (element instanceof HTMLElement && element.isContentEditable)
  );
};
const hasFiles = ({ dataTransfer }: DragEvent) => !!dataTransfer?.types.includes("Files");

/**
 * A browser opens what somebody drops on a page, often in place of that page, and then all that
 * was not saved is gone. So nothing can be dropped here, except words in a field. A place for files allows it
 * again for itself, which is why this hears of a drag before anything on the page.
 */
export function guardDrops() {
  const guard = (event: DragEvent) => {
    if (!hasFiles(event) && canBeTyped(event.target)) return;
    event.preventDefault();
    if (event.dataTransfer && event.type !== "drop") event.dataTransfer.dropEffect = "none";
  };
  const began = () => void (isOwn = true);
  const ended = () => void (isOwn = false);
  const all: [string, (event: never) => void][] = [
    ...["dragenter", "dragover", "drop"].map((name) => [name, guard] as [string, typeof guard]),
    ["dragstart", began],
    ["dragend", ended],
    // What was dragged can be gone before its end. Nobody hears of a pointer while they drag.
    ["pointermove", ended],
  ];
  for (const [name, hear] of all) window.addEventListener(name, hear as EventListener, true);
  return () => {
    for (const [name, hear] of all) window.removeEventListener(name, hear as EventListener, true);
  };
}

export type Dropped = {
  files: File[];
  /** The names of the folders among them. A browser gives those as if they were files. */
  folders: string[];
};
/** It only says so during the event itself. */
function droppedIn({ items, files }: DataTransfer): Dropped {
  const all = [...items].filter(({ kind }) => kind === "file");
  if (!all.length) return { files: [...files], folders: [] };
  const dropped: Dropped = { files: [], folders: [] };
  for (const item of all) {
    const [entry, file] = [item.webkitGetAsEntry?.(), item.getAsFile()];
    if (entry?.isDirectory) dropped.folders.push(entry.name);
    else if (file) dropped.files.push(file);
  }
  return dropped;
}

/**
 * Takes files that are dropped anywhere on what scrolls around `inside`, so also below it and
 * beside it. That has `data-dropping` while files are over it. Without `take` it is no place for any.
 */
export function useFileDrop(
  inside: RefObject<HTMLElement | null>,
  /** What it is for now. Files never go to what comes after it in the same place. */
  place: string,
  take: ((dropped: Dropped) => void) | undefined,
) {
  const latest = useRef(take);
  useLayoutEffect(() => void (latest.current = take));
  const canTake = !!take;
  useLayoutEffect(() => {
    const area = inside.current?.closest<HTMLElement>(".page-scroll");
    if (!area || !canTake) return;
    /** What the files are over. The next part hears of them before the last one is left. */
    let over: EventTarget | null = null;
    const show = (target: EventTarget | null) => {
      over = target;
      area.toggleAttribute("data-dropping", !!target);
    };
    const isForIt = (event: DragEvent) => hasFiles(event) && !isOwn;
    const enter = (event: DragEvent) => {
      if (isForIt(event)) show(event.target);
    };
    const move = (event: DragEvent) => {
      if (isForIt(event)) event.dataTransfer!.dropEffect = "copy";
    };
    const leave = ({ target }: DragEvent) => {
      if (target === over) show(null);
    };
    const drop = (event: DragEvent) => {
      show(null);
      if (isForIt(event)) latest.current?.(droppedIn(event.dataTransfer!));
    };
    area.addEventListener("dragenter", enter);
    area.addEventListener("dragover", move);
    area.addEventListener("dragleave", leave);
    area.addEventListener("drop", drop);
    return () => {
      show(null);
      area.removeEventListener("dragenter", enter);
      area.removeEventListener("dragover", move);
      area.removeEventListener("dragleave", leave);
      area.removeEventListener("drop", drop);
    };
  }, [inside, place, canTake]);
}
