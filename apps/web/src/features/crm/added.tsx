import { Toast } from "@base-ui/react/toast";
import { X } from "lucide-react";
import { useMemo } from "react";

import { buttonVariants } from "@/components/ui/button";
import { NameOf } from "@/features/records/record-link";
import { useSource } from "@/features/records/source";
import type { RecordKind } from "@/lib/place";
import { cn } from "@/lib/utils";
import { useShown } from "@/sync/records/use-records";

type Added = { kind: RecordKind; id: string };
/** So long a message stays. Pointing at it, or having the keyboard in it, holds it. */
const LONG_ENOUGH = 10_000;

/** Says who was just added, wherever in the CRM they go on. */
export function useAdded() {
  const { add } = Toast.useToastManager<Added>();
  return (data: Added) => void add({ data, timeout: LONG_ENOUGH });
}
export function AddedMessages() {
  const { toasts } = Toast.useToastManager<Added>();
  return (
    <Toast.Portal>
      <Toast.Viewport className="fixed inset-x-2 bottom-12 z-10 flex flex-col items-center gap-2 outline-none sm:inset-x-auto sm:left-1/2 sm:w-80 sm:-translate-x-1/2">
        {toasts.map((toast) => (
          <Toast.Root key={toast.id} toast={toast} swipeDirection="down" className="w-full">
            <Message {...toast.data!} close={toast.id} />
          </Toast.Root>
        ))}
      </Toast.Viewport>
    </Toast.Portal>
  );
}
function Message({ kind, id, close }: Added & { close: string }) {
  const { records, open } = useSource();
  const manager = Toast.useToastManager();
  useShown(
    records,
    useMemo(() => [id], [id]),
  );
  return (
    <Toast.Content className="flex items-center gap-1 rounded-xl border border-hair-2 bg-popover py-1.5 pr-1.5 pl-3 shadow-(--sh-toast)">
      <Toast.Title className="min-w-0 flex-1 wrap-anywhere">
        <NameOf id={id} /> is added
      </Toast.Title>
      <Toast.Action
        className={cn(buttonVariants({ variant: "outline", size: "sm" }), "max-sm:h-11")}
        onClick={() => {
          manager.close(close);
          open(kind, id);
        }}
      >
        Open
      </Toast.Action>
      <Toast.Close
        aria-label="Dismiss"
        className="grid size-(--ctl-sm) place-items-center rounded-lg text-icon hover:bg-(--wash-on) hover:text-foreground max-sm:size-11"
      >
        <X aria-hidden className="size-4" />
      </Toast.Close>
    </Toast.Content>
  );
}
