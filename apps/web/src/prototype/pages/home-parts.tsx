// PROTOTYPE ONLY. Pieces Home's pages share.
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

import { go, openRecord, openSettings } from "../nav";
import type { Jump } from "./home-data";

/** Follow any Home link. */
export function jump(target: Jump): void {
  if (target.to === "place") {
    go(target.at, target.peek ? { peek: target.peek } : {});
  } else if (target.to === "record") {
    openRecord(target.ref);
  } else if (target.to === "settings") {
    openSettings(target.path);
  } else {
    go("inbox");
  }
}

/** Scrollable Home body for the empty workspace. */
export function HomeCanvas({
  maxWidth = "max-w-[74rem]",
  className,
  children,
}: {
  maxWidth?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className="@container min-h-0 flex-1 overflow-y-auto">
      <div
        className={cn(
          "mx-auto flex w-full flex-col gap-7 px-5 pt-6 pb-8 @2xl:px-8 @2xl:pt-8",
          maxWidth,
          className,
        )}
      >
        {children}
      </div>
    </div>
  );
}
