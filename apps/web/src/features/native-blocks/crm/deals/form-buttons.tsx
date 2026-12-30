import { Button } from "@/components/ui/button";

/** Below a question about deals. On a phone each is as wide as a finger likes it. */
export const FormButtons = ({ does, close }: { does: string; close: () => void }) => (
  <div className="mt-1 flex justify-end gap-2">
    <Button type="button" variant="outline" className="max-sm:h-11 max-sm:flex-1" onClick={close}>
      Cancel
    </Button>
    <Button type="submit" className="max-sm:h-11 max-sm:flex-1">
      {does}
    </Button>
  </div>
);
