import type { MouseEvent, PointerEvent } from "react";

/** So long after the boxes moved a press can still be for the one that stood there. */
const MOUSE = 500;
/** A finger takes longer, and hides what moves under it. */
const FINGER = 800;
/** So long after a task was finished its list can still move. */
const WATCH = 30_000;

type Box = { box: Element; id: string; x: number; y: number };

/** What came down on a round box last. Not each browser says it of the click of a finger. */
let pointer = "";
/** Where and when a finger pressed a round box last, of whichever task. */
let last = { at: -Infinity, x: 0, y: 0 };
/** Where the boxes stood before they moved, and when they did. */
let moves: { at: number; before: Box[] }[] = [];
/** Where they stand, as long as somebody looks. */
let stand: Box[] = [];
let ends = 0;
/** What they finished last. They know where it went. */
let finished = "";
let watch: MutationObserver | undefined;

const isNear = (one: { x: number; y: number }, other: { x: number; y: number }, by: number) =>
  Math.hypot(one.x - other.x, one.y - other.y) < by;
/** Where all of them stand, by their middle. */
const standing = (): Box[] =>
  [...document.querySelectorAll<HTMLElement>("button[data-box]")].map((box) => {
    const { x, y, width, height } = box.getBoundingClientRect();
    return { box, id: box.dataset.box!, x: x + width / 2, y: y + height / 2 };
  });
/** On another page nothing moved up. */
const isHere = (boxes: Box[]) => boxes.some(({ box }) => box.isConnected);
/** Somebody who scrolls sees where the boxes go. */
const scrolled = () => void (stand = standing());

function look() {
  const at = performance.now();
  if (at > ends) return stop();
  const before = stand;
  stand = standing();
  if (!isHere(before)) return;
  const isMoved = stand.some((one) =>
    before.some((other) => other.id !== one.id && isNear(one, other, 16)),
  );
  if (isMoved) moves = [...moves.filter((one) => at - one.at < FINGER), { at, before }];
}
function stop() {
  watch?.disconnect();
  watch = undefined;
  document.removeEventListener("scroll", scrolled, true);
}

/** A task is being finished, and can leave its list at once or once the server answered. */
export function finishes(id: string) {
  finished = id;
  stand = standing();
  ends = performance.now() + WATCH;
  if (watch) return;
  watch = new MutationObserver(look);
  const what = { childList: true, subtree: true, attributeFilter: ["style", "data-box"] };
  watch.observe(document.body, what);
  document.addEventListener("scroll", scrolled, true);
}

export const pressed = (event: PointerEvent) => void (pointer = event.pointerType);

/**
 * Whether nobody can have meant this task. A finished one leaves its list, and then others move up
 * under the pointer. That counts for the second half of a double click or a double tap, and for
 * whoever goes down the list faster than they see it move. Only of a mouse the browser says which
 * press is a second one.
 */
export function isUnmeant(event: MouseEvent, id: string) {
  const { detail, timeStamp: at, clientX: x, clientY: y } = event;
  // The keyboard presses what has the focus.
  if (detail !== 1) return detail > 1;
  const isMouse = pointer === "mouse";
  const isHit = (one: Box) => isNear(one, { x, y }, 16);
  const recent = moves.filter(
    (one) => at - one.at < (isMouse ? MOUSE : FINGER) && isHere(one.before),
  );
  const isTwice = !isMouse && at - last.at < 700 && isNear(last, { x, y }, 24);
  if (!isMouse) last = { at, x, y };
  const isOther = ({ before }: { before: Box[] }) =>
    before.some(isHit) && !before.some((one) => isHit(one) && one.id === id);
  if (id !== finished && recent.some(isOther)) {
    // They did not see it move yet. Whoever presses here once more looked, though.
    moves = recent.map(({ before }) => ({ at, before: before.filter((one) => !isHit(one)) }));
    return true;
  }
  return isTwice;
}
