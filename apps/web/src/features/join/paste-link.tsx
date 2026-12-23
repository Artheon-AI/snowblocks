import { Input } from "@base-ui/react/input";
import { useState, type SubmitEvent } from "react";

import { focusField } from "@/components/landing";
import { Button } from "@/components/ui/button";
import { hold, readLink } from "@/lib/invitation";

/** Open a link that someone has in a message, also where links do not open this app. */
export function PasteLink() {
  const [invalid, setInvalid] = useState(false);
  function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const field = event.currentTarget.elements.namedItem("link");
    if (!(field instanceof HTMLInputElement)) return;
    const invitation = readLink(field.value);
    if (invitation) hold(invitation);
    else {
      setInvalid(true);
      field.select();
    }
  }
  return (
    <form noValidate onSubmit={submit} className="surface-card flex flex-col gap-4 rounded-xl p-4">
      <label className="flex flex-col gap-1.5 font-medium">
        Invitation link
        <Input
          name="link"
          ref={focusField}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          inputMode="url"
          placeholder="https://…/join#…"
          aria-invalid={invalid}
          aria-describedby={invalid ? "link-help" : undefined}
          onChange={() => setInvalid(false)}
          className="surface-field h-11 min-w-0 rounded-lg px-2.5 font-normal outline-offset-1 focus-visible:outline-2 aria-invalid:border-destructive sm:h-9"
        />
      </label>
      {invalid && (
        <p id="link-help" role="alert" className="-mt-2 text-destructive">
          This isn’t a whole invitation link. It ends with /join# and a long code.
        </p>
      )}
      <Button type="submit" className="max-sm:h-11">
        Continue
      </Button>
    </form>
  );
}
