/** What the test asks of the note. */
export type Asked = {
  /** Begin again with this text. */
  open: (text: string) => void;
  /** What the editor says, and what it said to save last. */
  text: () => string;
  saved: () => string[];
  tooLong: () => number[];
  left: () => number;
  /** Put the cursor at the end. */
  end: () => void;
  take: (text: string) => boolean;
  /** Show the text without the editor as well. */
  read: () => void;
  rename: (contact: string) => void;
  /** Whoever has this ID is in the trash, or was erased. */
  trash: (id: string) => void;
  erase: (id: string) => void;
  /** How the search for names answers from now on. What was held back is answered then. */
  server: (how: { holds?: boolean; fails?: boolean }) => void;
  /** What was asked for since the last time. */
  searched: () => string[];
  /** The pages that were opened since the last time. */
  opened: () => { place: string; separate?: boolean }[];
};
