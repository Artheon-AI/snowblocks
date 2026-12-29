/** Where somebody is in the table when they press a key. */
export type Spot =
  | "nowhere"
  /** On a value, where typing replaces it. */
  | "value"
  /** On the name, or on something that nobody can change here. The letters are commands there. */
  | "command";

/** A way to another cell. */
export type Step =
  | { do: "move"; rows: number; columns: number }
  /** To the first or the last one. */
  | { do: "end"; rows: number; columns: number }
  /** One screen up or down. */
  | { do: "page"; by: 1 | -1 }
  /** To the cell beside it, on into the next row. */
  | { do: "next"; by: 1 | -1 };

export type Act =
  | Step
  /** With "enter" the name opens its record, and "beside" opens it beside the table. */
  | { do: "enter" | "edit" | "clear" | "deselect" | "beside" | "all" | "menu" }
  /** With a stretch every row since the last one that they ticked. */
  | { do: "tick"; isStretch: boolean }
  | { do: "write"; text: string }
  /** The key goes on in the cell that opens, because more of the letter comes. */
  | { do: "begin" };

const ways: Act["do"][] = ["move", "end", "page", "next"];
export const isStep = (act: Act): act is Step => ways.includes(act.do);

type Pressed = Pick<
  KeyboardEvent,
  "key" | "keyCode" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey"
>;

const steps: Record<string, [rows: number, columns: number]> = {
  ArrowDown: [1, 0],
  ArrowUp: [-1, 0],
  ArrowRight: [0, 1],
  ArrowLeft: [0, -1],
};

/** What a key does in the table while nobody types. Nothing if it is not one of the table. */
export function actOf(pressed: Pressed, spot: Spot): Act | undefined {
  const { key, keyCode, altKey, shiftKey } = pressed;
  const isCommand = pressed.metaKey || pressed.ctrlKey;
  const isNowhere = spot === "nowhere";
  const step = steps[key];
  if (step && !altKey) {
    const [rows, columns] = step;
    if (!isCommand) return { do: "move", rows, columns };
    return isNowhere ? undefined : { do: "end", rows, columns };
  }
  if (isCommand && !altKey && !shiftKey && key.toLowerCase() === "a") return { do: "all" };
  // Some keyboards write letters with Alt, or with both.
  const isLetter = key.length === 1 && (!isCommand || (pressed.ctrlKey && altKey));
  if (isLetter || key === "Dead" || keyCode === 229) {
    if (spot === "value") {
      // An accent, or a letter of another writing, takes several keys.
      if (key === "Dead" || keyCode === 229) return { do: "begin" };
      return key === " " ? { do: "beside" } : { do: "write", text: key };
    }
    if (altKey) return undefined;
    if (key === " ") return isNowhere ? undefined : { do: "beside" };
    const letter = key.toLowerCase();
    if (letter === "j") return { do: "move", rows: 1, columns: 0 };
    if (letter === "k") return { do: "move", rows: -1, columns: 0 };
    if (letter === "x" && !isNowhere) return { do: "tick", isStretch: shiftKey };
    return undefined;
  }
  if (isNowhere || altKey) return undefined;
  if (key === "Home") return { do: "end", rows: isCommand ? -1 : 0, columns: -1 };
  if (key === "End") return { do: "end", rows: isCommand ? 1 : 0, columns: 1 };
  if (isCommand) return undefined;
  switch (key) {
    case "PageDown":
      return { do: "page", by: 1 };
    case "PageUp":
      return { do: "page", by: -1 };
    case "Tab":
      return { do: "next", by: shiftKey ? -1 : 1 };
    case "Enter":
      return { do: "enter" };
    case "F2":
      return { do: "edit" };
    case "Backspace":
    case "Delete":
      return { do: "clear" };
    case "F10":
      return shiftKey ? { do: "menu" } : undefined;
    case "ContextMenu":
      return { do: "menu" };
    case "Escape":
      return { do: "deselect" };
    default:
      return undefined;
  }
}
