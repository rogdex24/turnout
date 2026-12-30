import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { request } from "../api";
import { ErrorAlert } from "./page";

/** A button that opens a small form and saves it, with a PUT unless told otherwise. The server's message (a 409 included) shows in the dialog, and the dialog stays open. */
export function EditDialog({
  trigger,
  title,
  description,
  path,
  method = "PUT",
  body,
  disabled,
  saved,
  children,
  aside,
  primary = false,
}: {
  trigger: string;
  title: string;
  description: string;
  path: string;
  method?: "POST" | "PUT";
  /** What to send, or null while the form is not valid. */
  body: () => unknown;
  disabled?: boolean;
  /** Gets what the server answered. */
  saved: (answer: unknown) => void;
  children: ReactNode;
  /** What to compare the fields with. It stands beside them, and above them on a phone. */
  aside?: ReactNode;
  /** The button is the main one of its page, not a small one beside others. */
  primary?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState<string>();
  const [saving, setSaving] = useState(false);

  const save = async () => {
    setSaving(true);
    setError(undefined);
    try {
      const answer = await request(path, { method, body: body() });
      setOpen(false);
      saved(answer);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant={primary ? "default" : "outline"}>
          {trigger}
        </Button>
      </DialogTrigger>
      <DialogContent
        className={cn("max-h-[90vh] overflow-y-auto", aside && "sm:max-w-4xl")}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey) || e.repeat || disabled || saving) return;
          e.preventDefault();
          void save();
        }}
      >
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {error && <ErrorAlert error={error} title="Not saved" />}
        {aside ? (
          <div className="grid min-w-0 gap-4 md:grid-cols-2">
            <div className="min-w-0 md:order-last">{aside}</div>
            <div className="min-w-0 space-y-3">{children}</div>
          </div>
        ) : (
          <div className="space-y-3">{children}</div>
        )}
        <DialogFooter className="sm:items-center">
          <span className="mr-auto hidden text-muted-foreground text-xs sm:inline">Ctrl+Enter saves</span>
          <Button disabled={disabled || saving} onClick={save}>
            {saving ? "Saving..." : "Save"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
