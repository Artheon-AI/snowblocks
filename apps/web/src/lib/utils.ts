import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

// Teach it our own radius, so rounded-panel replaces another radius.
const twMerge = extendTailwindMerge({ extend: { theme: { radius: ["panel"] } } });

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
