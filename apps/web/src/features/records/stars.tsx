import { Star } from "lucide-react";

import { cn } from "@/lib/utils";

export const MOST_STARS = 5;
/** A rating, in the ink of the text, because it asks for nothing. */
export const Stars = ({ value }: { value: number }) => (
  <span
    role="img"
    aria-label={`${String(value)} of ${String(MOST_STARS)}`}
    className="inline-flex shrink-0 gap-0.5"
  >
    {Array.from({ length: MOST_STARS }, (_, at) => (
      <Star
        key={at}
        aria-hidden
        className={cn(
          "size-3.5",
          at < value ? "fill-current text-foreground/75" : "text-(--line-3)",
        )}
      />
    ))}
  </span>
);
/** "4 stars" */
export const starsOf = (count: number) => `${String(count)} ${count === 1 ? "star" : "stars"}`;
