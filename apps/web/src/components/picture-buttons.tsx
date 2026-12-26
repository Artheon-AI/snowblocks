import { useRef, useState } from "react";

import { heldUp } from "@/components/field";
import { RowButton } from "@/components/row-button";
import { Button } from "@/components/ui/button";
import { useHandOn } from "@/lib/focus";
import type { Problem } from "@/lib/api";

const kinds = ["image/png", "image/jpeg", "image/webp"];
/** What the instance takes at most. */
const mostBytes = 5 * 1024 * 1024;

const refusals: Partial<Record<Problem, string>> = {
  ...heldUp,
  picture_too_large: "This file has more than 5 MB. Choose a smaller one.",
  picture_too_many_pixels:
    "This image has more than 25 million pixels, or a side longer than 16,384. Choose a smaller one.",
  invalid_picture:
    "This file isn’t a still PNG, JPEG or WebP image, or it’s damaged. Choose another.",
};

/** The file in Base64, as the instance takes it. */
const read = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const url = reader.result as string;
      resolve(url.slice(url.indexOf(",") + 1));
    };
    reader.onerror = () => reject(reader.error ?? new Error("Cannot read the file"));
    reader.readAsDataURL(file);
  });

/** One change. It is sent the same again after a lost answer, so it never undoes a later one. */
export type PictureChange = { from: string | null; image: string } | { from: string; image: null };

/** Choose a photo or a picture, another one, or none. */
export function PictureButtons({
  what,
  picture,
  save,
  look,
  forbidden,
  small,
  leave,
}: {
  what: "photo" | "picture";
  /** The one in place. */
  picture: string | null;
  save: (change: PictureChange) => Promise<Problem | undefined>;
  /** Ask again which one is in place, and show it. */
  look: () => Promise<unknown>;
  /** Why someone may not do this any more. */
  forbidden?: string;
  /** As the other buttons around it are. */
  small?: boolean;
  /** Who gets the keyboard when all of this goes away. */
  leave: () => void;
}) {
  const all = useRef<HTMLDivElement>(null);
  useHandOn(all, leave);
  const input = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState<"saving" | "removing">();
  const [problem, setProblem] = useState<string>();
  const [unconfirmed, setUnconfirmed] = useState<PictureChange>();
  const [notice, setNotice] = useState("");

  async function send(change: PictureChange) {
    setPending(change.image === null ? "removing" : "saving");
    setProblem(undefined);
    setNotice("");
    const refused = await save(change);
    setUnconfirmed(refused === "unknown" ? change : undefined);
    if (refused === "unknown")
      setProblem(`Could not confirm the change. Try the same again. It isn’t made twice.`);
    else if (refused === "picture_changed")
      setProblem(`The ${what} was changed meanwhile. Look at the one that is there now.`);
    else if (refused)
      setProblem(
        (refused === "forbidden" && forbidden) ||
          (refusals[refused] ?? `Could not change the ${what}. Try again.`),
      );
    else setNotice(change.image === null ? `The ${what} is removed.` : `The ${what} is saved.`);
    // What is there now is on screen before the buttons work again.
    if (refused !== "unknown") await look();
    setPending(undefined);
  }
  async function chosen(file: File) {
    const from = picture;
    setUnconfirmed(undefined);
    setNotice("");
    if (!kinds.includes(file.type)) return setProblem("Choose a PNG, JPEG or WebP image.");
    if (file.size > mostBytes) return setProblem(refusals.picture_too_large);
    setPending("saving");
    let image: string;
    try {
      image = await read(file);
    } catch {
      setPending(undefined);
      return setProblem("Could not read this file. Choose it again or another one.");
    }
    await send({ from, image });
  }
  const size = "max-sm:h-11 max-sm:flex-1";
  return (
    <div ref={all} className="flex min-w-0 flex-col items-end max-sm:w-full">
      <div className="flex gap-2 max-sm:w-full">
        {picture && (
          <RowButton
            variant="ghost"
            size={small ? "sm" : "default"}
            className={size}
            aria-label={`Remove the ${what}`}
            disabled={!!pending}
            leave={() => choose.current?.focus()}
            onClick={() => void send({ from: picture, image: null })}
          >
            {pending === "removing" ? "Removing…" : "Remove"}
          </RowButton>
        )}
        <Button
          ref={choose}
          variant="outline"
          size={small ? "sm" : "default"}
          className={size}
          aria-label={picture ? `Change the ${what}` : `Upload a ${what}`}
          disabled={!!pending}
          focusableWhenDisabled
          onClick={() => input.current?.click()}
        >
          {pending === "saving" ? "Saving…" : picture ? "Change" : "Upload"}
        </Button>
      </div>
      <input
        ref={input}
        type="file"
        hidden
        accept={kinds.join()}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Choosing the same file again has to count too.
          event.target.value = "";
          if (file && !pending) void chosen(file);
        }}
      />
      {/* Always there, so that a screen reader announces what appears in them. */}
      <p role="status" className="sr-only">
        {notice}
      </p>
      <div role="alert" className="max-sm:w-full">
        {problem && (
          <p className="mt-2 max-w-80 text-pretty text-destructive sm:text-right">
            {problem}{" "}
            {unconfirmed && (
              <button
                type="button"
                className="cursor-pointer font-medium underline underline-offset-2"
                disabled={!!pending}
                onClick={() => {
                  // This one goes away.
                  choose.current?.focus();
                  void send(unconfirmed);
                }}
              >
                Try again
              </button>
            )}
          </p>
        )}
      </div>
    </div>
  );
}
