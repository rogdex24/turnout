/** Removes what must never leave the phone from a Sentry event: phone numbers, emails, tokens, queries and bodies. */
import { scrubText, scrubTyped, scrubUrl } from "@turnout/contract/scrub";

export { scrubText, scrubTyped, scrubUrl };

/** An SDK's own session or device id. Two of its groups can be all digits, which reads as a phone number, so a whole UUID is left alone. */
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/** Scrubs a string, and every string inside an array or a plain object at any depth. */
function scrubValue(value: unknown): unknown {
  if (typeof value === "string") return UUID.test(value) ? value : scrubText(value);
  if (Array.isArray(value)) return value.map(scrubValue);
  if (value !== null && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return scrubRecord(value as Record<string, unknown>);
  }
  return value;
}

/** Scrubs every value of an object. A `url` keeps no query, so a deep link or a request loses what was typed or where the person is. */
export function scrubRecord(record: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    out[key] = key === "url" && typeof value === "string" ? scrubUrl(value) : scrubValue(value);
  }
  return out;
}

export interface ScrubbableBreadcrumb {
  category?: string;
  message?: string;
  data?: Record<string, unknown>;
}

/**
 * Scrubs a breadcrumb's message and data. A console breadcrumb keeps only its `logger`: its `arguments` are whatever the app
 * logged, so they never leave the phone, even scrubbed.
 */
export function scrubBreadcrumb<B extends ScrubbableBreadcrumb>(crumb: B): B {
  if (crumb.message !== undefined) crumb.message = scrubText(crumb.message);
  if (crumb.data !== undefined) {
    const { arguments: _logged, ...rest } = crumb.data;
    crumb.data = scrubRecord(crumb.category === "console" ? rest : crumb.data);
  }
  return crumb;
}

/** The parts of a Sentry event this file reads. A real `ErrorEvent` fits it, and a test can pass a plain object. */
export interface ScrubbableEvent {
  message?: string;
  user?: unknown;
  request?: { url?: string; data?: unknown; cookies?: unknown; headers?: unknown; query_string?: unknown };
  exception?: { values?: { value?: string }[] };
  breadcrumbs?: ScrubbableBreadcrumb[];
  extra?: Record<string, unknown>;
}

/** The `beforeSend` body: drops the person and the request body, keeps the bare URL, and scrubs every free-text field. */
export function scrubSentryEvent<E extends ScrubbableEvent>(event: E): E {
  delete event.user;
  if (event.message !== undefined) event.message = scrubText(event.message);
  if (event.request !== undefined) {
    const url = event.request.url;
    event.request = url === undefined ? {} : { url: scrubUrl(url) };
  }
  for (const entry of event.exception?.values ?? []) {
    if (entry.value !== undefined) entry.value = scrubText(entry.value);
  }
  for (const crumb of event.breadcrumbs ?? []) scrubBreadcrumb(crumb);
  if (event.extra !== undefined) event.extra = scrubRecord(event.extra);
  return event;
}

export interface ScrubbableTransaction extends ScrubbableEvent {
  contexts?: { trace?: { data?: Record<string, unknown> } };
  spans?: { description?: string; data?: Record<string, unknown> }[];
}

/** A span's data without the request's query, which carries what was searched and where the person is. */
function scrubSpanData(data: Record<string, unknown>): Record<string, unknown> {
  return scrubRecord(Object.fromEntries(Object.entries(data).filter(([key]) => !/(^|\.)(query|fragment)$/.test(key))));
}

/** The `beforeSendTransaction` body: the same rules for the timings, whose spans name every request. */
export function scrubSentryTransaction<E extends ScrubbableTransaction>(event: E): E {
  scrubSentryEvent(event);
  const trace = event.contexts?.trace;
  if (trace?.data !== undefined) trace.data = scrubSpanData(trace.data);
  for (const span of event.spans ?? []) {
    if (span.description !== undefined) span.description = scrubText(span.description);
    if (span.data !== undefined) span.data = scrubSpanData(span.data);
  }
  return event;
}
