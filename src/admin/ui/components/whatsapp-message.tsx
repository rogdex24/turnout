import { useState } from "react";
import { Button } from "@/components/ui/button";

/** The message to the host, as it will be pasted. The text stays on the page, so it can be read first and copied by hand. */
export function WhatsAppMessage({ text, label = "Copy for WhatsApp" }: { text: string; label?: string }) {
  const [state, setState] = useState<"ready" | "copied" | "failed">("ready");
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setState("copied");
    } catch {
      // No clipboard outside https and localhost.
      setState("failed");
    }
  };
  return (
    <div className="max-w-md">
      <pre className="bg-muted mb-2 rounded-lg p-3 font-sans text-sm whitespace-pre-wrap">{text}</pre>
      <Button onClick={() => void copy()}>{state === "copied" ? "Copied" : label}</Button>
      <p role="status" className="text-muted-foreground mt-1 text-xs">
        {state === "copied" && "The message is on your clipboard."}
        {state === "failed" && "The browser refused. Select the text above and copy it."}
      </p>
    </div>
  );
}
