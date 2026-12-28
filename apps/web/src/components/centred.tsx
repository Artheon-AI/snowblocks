import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

export function Centred({
  children,
  className,
  ...props
}: {
  children: ReactNode;
  className?: string;
  role?: "alert";
}) {
  return (
    <div className="page-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="flex min-h-full">
        <div
          {...props}
          className={cn(
            "m-auto flex w-full max-w-sm flex-col items-center gap-5 px-6 pt-10 pb-[14vh] text-center",
            className,
          )}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
