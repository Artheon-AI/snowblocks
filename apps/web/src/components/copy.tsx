import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";

/** Copies on request, and knows for a moment how that went. */
export function useCopy(text: string) {
  const [copied, setCopied] = useState<{ ok: boolean }>();
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(undefined), 1600);
    return () => clearTimeout(timer);
  }, [copied]);
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied({ ok: true });
    } catch {
      setCopied({ ok: false });
    }
  }
  return {
    said: copied && (copied.ok ? "Copied" : "Could not copy"),
    copied: !!copied?.ok,
    copy: () => void copy(),
  };
}

export function CopyButton({ text, what = text }: { text: string; what?: string }) {
  const { said, copy } = useCopy(text);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="max-sm:h-11"
        aria-label={`Copy ${what}`}
        onClick={copy}
      >
        {said ?? "Copy"}
      </Button>
      <span role="status" className="sr-only">
        {said}
      </span>
    </>
  );
}
