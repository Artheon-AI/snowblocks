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
};
