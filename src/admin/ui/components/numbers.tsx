import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { dayName } from "../lib/format";
import { navigate, useLocation } from "../router";
import type { NumbersResponse } from "../types";

/** The rule every page here counts by. */
export const PEOPLE_RULE =
  "One person counts once a day: opening an event twice today is one person, and coming back tomorrow counts again. Opens and taps count every time, up to a limit.";

export const number = (n: number): string => n.toLocaleString("en-IN");

const PRESETS = ["7", "30", "90"];

/** The dates in the URL as the query the API takes, 30 days when there are none. A link that adds it keeps the dates. */
export function useRangeQuery(): string {
  const { search } = useLocation();
  const range = new URLSearchParams();
  for (const name of ["days", "from", "to"]) {
    const value = search.get(name);
    if (value) range.set(name, value);
  }
  return range.toString() || "days=30";
}

/** The last 7, 30 or 90 days, or two dates. The choice is in the URL, and `range` is what the server counted. */
export function RangePicker({ range, children }: { range: { from: string; to: string } | undefined; children?: ReactNode }) {
  const { path, search } = useLocation();
  const chosen = search.get("from") ? null : (search.get("days") ?? "30");
  const go = (dates: Record<string, string>) => {
    const next = new URLSearchParams(search);
    for (const name of ["days", "from", "to"]) next.delete(name);
    for (const [name, value] of Object.entries(dates)) next.set(name, value);
    navigate(`${path}?${next}`, { replace: true });
  };
  return (
    <div className="mb-6 flex flex-wrap items-center gap-x-4 gap-y-2">
      <fieldset aria-label="Dates" className="flex gap-1">
        {PRESETS.map((days) => (
          <Button
            key={days}
            size="sm"
            aria-pressed={chosen === days}
            variant={chosen === days ? "default" : "outline"}
            onClick={() => go({ days })}
          >
            {days} days
          </Button>
        ))}
      </fieldset>
      <form
        key={`${range?.from} ${range?.to}`}
        className="flex flex-wrap items-center gap-2 text-sm"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          go({ from: String(form.get("from")), to: String(form.get("to")) });
        }}
      >
        <Input required type="date" name="from" aria-label="From" className="w-36" defaultValue={range?.from} />
        to
        <Input required type="date" name="to" aria-label="To" className="w-36" defaultValue={range?.to} />
        <Button size="sm" variant={chosen === null ? "default" : "outline"} type="submit">
          Show
        </Button>
      </form>
      {children}
    </div>
  );
}

export function Tiles({ tiles }: { tiles: { label: string; value: number; note: string }[] }) {
  return (
    <dl className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
      {tiles.map(({ label, value, note }) => (
        <div key={label} className="rounded-lg border p-3">
          <dt className="text-muted-foreground text-sm">{label}</dt>
          <dd className="text-2xl font-semibold">{number(value)}</dd>
          <dd className="text-muted-foreground text-xs">{note}</dd>
        </div>
      ))}
    </dl>
  );
}

/** A table with a name above it and, when it needs one, a line that says what it counts. */
export function Section({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="mb-8 min-w-0">
      <h2 className="font-medium">{title}</h2>
      {note && <p className="text-muted-foreground text-sm">{note}</p>}
      <div className="mt-2">{children}</div>
    </section>
  );
}

/** One row's share of the longest row. The number is in the column beside it, so a screen reader skips the bar. */
export const Bar = ({ value, max }: { value: number; max: number }) => (
  <div aria-hidden className="bg-chart-2 h-2 rounded-r-sm" style={{ width: `${max > 0 ? (value / max) * 100 : 0}%` }} />
);

/** The smallest of 2, 4, 6, 8, 10, 20, 40... that holds `max`, so the axis and its half are whole numbers. */
function axisTop(max: number): number {
  for (let power = 1; ; power *= 10) for (const step of [2, 4, 6, 8, 10]) if (step * power >= max) return step * power;
}

/** People a day as bars. The day under the pointer is written out above them; the table below holds the same numbers. */
export function DayChart({ days }: { days: NumbersResponse["days"] }) {
  const [hovered, setHovered] = useState<string>();
  const top = axisTop(Math.max(...days.map((day) => day.people)));
  const shown = days.find((day) => day.day === hovered) ?? days.at(-1);
  const first = days[0];
  const middle = days[Math.floor(days.length / 2)];
  return (
    <figure>
      <figcaption className="mb-3 text-sm">
        {shown && (
          <>
            <strong className="font-semibold">{number(shown.people)} people</strong>
            <span className="text-muted-foreground">
              {" "}
              on {dayName(shown.day)}, {number(shown.opens)} opens, {number(shown.taps)} booking taps
            </span>
          </>
        )}
      </figcaption>
      <div aria-hidden className="flex gap-2">
        <div className="text-muted-foreground flex h-40 flex-col justify-between text-right text-xs leading-none tabular-nums">
          {[top, top / 2, 0].map((tick) => (
            <span key={tick}>{number(tick)}</span>
          ))}
        </div>
        <div className="min-w-0 flex-1">
          <div className="relative my-1 flex h-38 items-end border-b" onPointerLeave={() => setHovered(undefined)}>
            <div className="absolute inset-x-0 top-0 border-t" />
            <div className="absolute inset-x-0 top-1/2 border-t" />
            {days.map(({ day, people }) => (
              <div key={day} className="group relative flex h-full min-w-0 flex-1 items-end px-px" onPointerEnter={() => setHovered(day)}>
                <div
                  className="bg-chart-2 mx-auto w-full max-w-6 rounded-t-sm group-hover:opacity-70"
                  style={{ height: `${(people / top) * 100}%` }}
                />
              </div>
            ))}
          </div>
          <div className="text-muted-foreground flex justify-between text-xs">
            {[first, days.length > 2 ? middle : undefined, days.length > 1 ? days.at(-1) : undefined].map(
              (day) => day && <span key={day.day}>{dayName(day.day)}</span>,
            )}
          </div>
        </div>
      </div>
    </figure>
  );
}
