import type { ReactNode } from "react";

export function Centred({ children, ...props }: { children: ReactNode; role?: "alert" }) {
  return (
    <div className="page-scroll min-h-0 flex-1 overflow-y-auto">
      <div className="flex min-h-full">
        <div
          {...props}
          className="m-auto flex w-full max-w-sm flex-col items-center gap-5 px-6 pt-10 pb-[14vh] text-center"
        >
          {children}
        </div>
      </div>
    </div>
  );
}
