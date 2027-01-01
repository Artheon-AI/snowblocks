import type { FieldProblem, Writes } from "./types";
import type { Sending } from "./written";

/** What the request for this save says. Asked again, it says the very same. */
export function asked(sent: Sending): Parameters<Writes["write"]>[3] {
  const all = Object.entries(sent.fields);
  return sent.adds
    ? {
        add: {
          ...sent.adds,
          ...Object.fromEntries(all.map(([field, { want }]) => [field, want])),
        },
      }
    : {
        ...(sent.version && { version: sent.version }),
        edit: all.map(([field, { saw, want }]) => ({
          ...{ field, saw: saw || null, want: want || null },
        })),
      };
}
/** Without access nobody says what became of it. */
export const isAccess = (problems: FieldProblem[]) =>
  problems.some(({ problem }) => problem === "forbidden" || problem === "unauthorized");
