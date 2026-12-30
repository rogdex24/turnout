import { CATEGORIES } from "@turnout/contract/category";
import { type ReactNode, useState } from "react";
import { EditDialog } from "@/components/edit-dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { toIstOffset } from "../../../utils/time";
import { dayName } from "../lib/format";

/** What a datetime-local input holds for an ISO instant: the Hyderabad clock, to the minute. */
const localTime = (iso: unknown): string => (typeof iso === "string" ? toIstOffset(iso).slice(0, 16) : "");
const text = (value: unknown): string => (typeof value === "string" ? value : "");
const priceText = (event: Record<string, unknown>): string => (event.is_free === 1 ? "0" : text(event.price_min?.toString()));

const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  // biome-ignore lint/a11y/noLabelWithoutControl: every caller passes the control as children, which the rule cannot see.
  <label className="grid gap-1 text-xs">
    {label}
    {children}
  </label>
);

/** The post an event is made from: the fields start from what was read in it, and saving also moves the post on. */
export interface FromPost {
  id: string;
  trigger: string;
  /** The day the post names, when its time could not be read. */
  day: string | null;
  /** The post has another date that is not added yet. */
  more: boolean;
  aside: ReactNode;
}

/**
 * Adds an event no site lists, or edits one added here. `event` is the row GET /api/events/:id answers, or what was read in a post,
 * under the same names.
 */
export function ManualEventDialog({
  event = {},
  post,
  saved,
}: {
  event?: Record<string, unknown>;
  post?: FromPost;
  saved: (answer: unknown) => void;
}) {
  const editing = typeof event.id === "string";
  const [title, setTitle] = useState(text(event.title));
  const [startsAt, setStartsAt] = useState(localTime(event.starts_at));
  const [endsAt, setEndsAt] = useState(localTime(event.ends_at));
  const [venue, setVenue] = useState(text(event.venue_name));
  const [address, setAddress] = useState(text(event.address));
  const [category, setCategory] = useState(text(event.category) || "community");
  const [price, setPrice] = useState(priceText(event));
  const [host, setHost] = useState(text(event.host));
  const [link, setLink] = useState(text(event.booking_url));
  const [description, setDescription] = useState(text(event.description));
  const [findUs, setFindUs] = useState(text(event.find_us));
  const [down, setDown] = useState(event.state === "delisted");
  const [keepWaiting, setKeepWaiting] = useState(post?.more ?? false);
  return (
    <EditDialog
      trigger={post?.trigger ?? (editing ? "Edit event" : "Add event")}
      title={editing ? "Edit event" : post ? "Check and add" : "Add an event"}
      description={
        post
          ? "Compare each field with the post, then save. Saving puts the event on the site and in the app."
          : "For an event no site lists. With a WhatsApp or Instagram link the app shows I'm coming, and with a booking page it shows Book. It never merges with a site's listing, so take it down if a site lists the event too."
      }
      aside={post?.aside}
      primary={post !== undefined}
      path={editing ? `/api/events/${String(event.id)}` : post ? `/api/posts/${post.id}/approve` : "/api/events"}
      method={editing ? "PUT" : "POST"}
      disabled={![title, startsAt, venue, host, link].every((value) => value.trim())}
      saved={saved}
      body={() => ({
        title,
        startsAt,
        endsAt: endsAt || null,
        venue,
        address,
        category,
        priceInr: price.trim() ? Number(price) : null,
        host,
        link,
        description,
        findUs,
        ...(editing && { state: down ? "delisted" : "active" }),
        ...(post && { keepWaiting }),
      })}
    >
      <Field label="Title">
        <Input value={title} onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <div className="grid sm:grid-cols-2 items-end gap-2">
        <Field label={post?.day ? `Starts (IST). The post says ${dayName(post.day)}` : "Starts (IST)"}>
          <Input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
        </Field>
        <Field label="Ends (IST), if known">
          <Input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
        </Field>
      </div>
      <Field label="Venue">
        <Input value={venue} onChange={(e) => setVenue(e.target.value)} />
      </Field>
      <Field label="Address, with the area name">
        <Input value={address} onChange={(e) => setAddress(e.target.value)} />
      </Field>
      <div className="grid grid-cols-2 items-end gap-2">
        <Field label="Category">
          <Select value={category} onValueChange={setCategory}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CATEGORIES.map((option) => (
                <SelectItem key={option} value={option}>
                  {option}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <Field label="Price in rupees (0 is free, blank is not known)">
          <Input type="number" min={0} value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
      </div>
      <Field label="Host name">
        <Input value={host} onChange={(e) => setHost(e.target.value)} />
      </Field>
      <Field label="Booking page with https://, or a WhatsApp number, Instagram name or link. Everyone can see it, so use one the host already advertises">
        <Input value={link} onChange={(e) => setLink(e.target.value)} />
      </Field>
      <Field label="Description, with how to join as the host puts it">
        <textarea
          className="min-h-24 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder={post && "Write it in our own words. The caption is the host's text, and it often holds phone numbers."}
        />
      </Field>
      <Field label="How to find the host at this event, in one line. Everyone can see it. Blank uses the host's own line, if it is about this place">
        <Input value={findUs} maxLength={120} onChange={(e) => setFindUs(e.target.value)} placeholder="The long table by the yellow lamp" />
      </Field>
      {post && (
        <div className="flex items-center gap-2 text-xs">
          <Checkbox id="keep-waiting" checked={keepWaiting} onCheckedChange={(checked) => setKeepWaiting(checked === true)} />
          <label htmlFor="keep-waiting">Keep the post here after this. It has another date to add</label>
        </div>
      )}
      {editing && (
        <div className="flex items-center gap-2 text-xs">
          <Checkbox id="taken-down" checked={down} onCheckedChange={(checked) => setDown(checked === true)} />
          <label htmlFor="taken-down">Taken down. Nobody can see it, and the people who said they are coming are not told</label>
        </div>
      )}
    </EditDialog>
  );
}
