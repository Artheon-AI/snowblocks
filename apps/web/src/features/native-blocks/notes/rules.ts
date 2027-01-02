import { byValue } from "@/sync/records/together";
import { byLines } from "./together";

/** A note is written by several people at once, so it is put together and not replaced. */
export const rules = {
  title: byValue((title) => title.replace(/\s+/g, " ").trim()),
  text: byLines,
};
