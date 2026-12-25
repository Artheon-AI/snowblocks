import { Button } from "@/components/ui/button";
import { invitations } from "@/lib/held-link";

/** For a link that is no use here. */
export function OtherLink({ busy = false, main = false }: { busy?: boolean; main?: boolean }) {
  return (
    <Button
      variant={main ? "default" : "outline"}
      className="max-sm:h-11"
      disabled={busy}
      focusableWhenDisabled
      onClick={() => invitations.hold(undefined)}
    >
      Use another link
    </Button>
  );
}
