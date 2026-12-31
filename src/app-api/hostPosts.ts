import {
  HOST_POST_LIMITS,
  HOST_POST_PATH,
  type HostPostField,
  type HostPostRead,
  type HostPostValues,
  type HostPostView,
  hostPostSchema,
} from "@turnout/contract/hostPost";
import type { z } from "zod";
import { isOver, readCaption } from "../ingestion/caption.js";
import { countWaitingSent, postEvents, sendPost, sentByCode } from "../ingestion/posts.js";
import type { RateRule } from "../social/model/tunables.js";
import { istCalendarDate, startOfDayIst } from "../utils/time.js";
import type { AppContext } from "./context.js";
import { AppError } from "./errors.js";
import { BUSY_RETRY_SECONDS, describeFailure, failedAt, isBusy, limitAddress, readBytes, retryAfter, sqliteCode } from "./http.js";
import { consumeAll, rateKey } from "./rateLimit.js";
import { isPerson, sameOrigin, visitorIp } from "./siteStats.js";

const MAX_BODY_BYTES = 64 * 1024;
const CODE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

type FormView = Extract<HostPostView, { page: "form" }>;

const EMPTY: FormView = {
  page: "form",
  values: { words: "", link: "", host: "", find_us: "", comes_alone: "", runs_it: false },
  code: null,
  read: null,
  errors: {},
  problem: null,
  isFull: false,
};

const PROBLEMS = {
  notOurs: "We could not take that. Open this page in your browser and send the form from here.",
  tooBig: `That is too much text. Paste the words of one post, up to ${HOST_POST_LIMITS.words.toLocaleString("en-IN")} characters.`,
  form: "Something in the form was not right. Press Read my post and look again.",
  limit: "Too many posts just now. Please try again later, or write to us.",
  newDay: "It is a new day since we read this, so the day may have moved. Check it below and send again.",
  failed: "We could not do that just now. Nothing was lost. Please try again in a minute.",
} as const;

const INDIAN_SCRIPT = /[\p{Script=Telugu}\p{Script=Devanagari}\p{Script=Arabic}]/u;

/** What the operator will be shown, in the few facts a host can put right. The reader's own warnings are written for the operator. */
function readForHost(words: string, now: Date): HostPostRead {
  const readOn = istCalendarDate(now);
  // From the start of the day, so an evening that began an hour ago reads as over and not as one with no time.
  const { title, dates, passed, venue, address, price } = readCaption(words, startOfDayIst(readOn));
  return {
    readOn,
    title: title?.value ?? null,
    dates: [
      ...new Map(passed.map(({ day, hasYear }) => [day, { day, startsAt: null, isOver: true, needsYear: !hasYear }])).values(),
      ...dates.map(({ day, startsAt }) => ({ day, startsAt, isOver: isOver({ day, startsAt }, now), needsYear: false })),
    ].sort((a, b) => a.day.localeCompare(b.day)),
    place: [venue?.value, address?.value].filter(Boolean).join(", ") || null,
    price: price?.value ?? null,
    countsFromToday: dates.some(({ from }) => !/\d/.test(from[0]?.words ?? "")),
    hasIndianScript: INDIAN_SCRIPT.test(words),
  };
}

/** The first message for each field, and one for the form when the fault is not in a field a host can see. */
function faults(error: z.ZodError): Pick<FormView, "errors" | "problem"> {
  const errors: FormView["errors"] = {};
  let problem: string | null = null;
  for (const { path, message } of error.issues) {
    const field = String(path[0]);
    if (field === "runs_it" || Object.hasOwn(HOST_POST_LIMITS, field)) errors[field as HostPostField | "runs_it"] ??= message;
    else problem = PROBLEMS.form;
  }
  return { errors, problem };
}

/**
 * /list-your-event and /list-your-event/<code>: a host pastes a post, sees what we read in it and sends it, with no account. What is sent
 * waits on the admin's To review page like any other post, and the address with the code says what became of it. Served beside the site, on
 * the writable handle the site does not have. `render` makes the page, because this layer may not import `web`.
 */
export async function hostPostResponse(
  app: AppContext,
  request: Request,
  peerIp: string | null,
  render: (view: HostPostView, status: number) => Response,
): Promise<Response> {
  const started = performance.now();
  const now = app.now();
  const rest = new URL(request.url).pathname.slice(HOST_POST_PATH.length).replace(/^\/|\/+$/g, "");
  const isForm = rest === "";
  const route = isForm ? HOST_POST_PATH : `${HOST_POST_PATH}/:code`;
  // What was typed, for the answer to a request that fails halfway.
  const held = { ...EMPTY };
  let error: string | undefined;
  let code: string | undefined;
  let where: string[] | undefined;
  let response: Response;
  try {
    const isGet = request.method === "GET" || request.method === "HEAD";
    if (isGet) response = isForm ? render(EMPTY, 200) : privatePage(app, rest, render);
    else if (isForm && request.method === "POST") response = await take(app, request, peerIp, held, render);
    else response = new Response("Method not allowed", { status: 405, headers: { allow: isForm ? "GET, HEAD, POST" : "GET, HEAD" } });
  } catch (caught) {
    if (caught instanceof AppError) response = render({ ...held, problem: PROBLEMS.tooBig }, caught.status);
    else {
      error = caught instanceof Error ? caught.name : "unknown";
      code = sqliteCode(caught);
      where = failedAt(caught);
      response = render({ ...held, problem: PROBLEMS.failed }, isBusy(code) ? 503 : 500);
      if (response.status === 503) response.headers.set("retry-after", String(BUSY_RETRY_SECONDS));
      else await app.alerts.notify(`server_error ${route}`, `failed with ${describeFailure(error, code)}`);
    }
  }
  // The private page has its code in its address, and the next page may carry PostHog, which reads where a visitor came from.
  response.headers.set("referrer-policy", "strict-origin");
  if (!isForm || request.method === "POST" || response.status !== 200) {
    response.headers.set("cache-control", "no-store");
    response.headers.set("x-robots-tag", "noindex");
  }
  // The pattern of the route and never the address: the code opens the private page.
  app.log({
    at: now.toISOString(),
    method: request.method,
    route,
    status: response.status,
    ms: Math.round(performance.now() - started),
    error,
    code,
    where,
  });
  return response;
}

function privatePage(app: AppContext, code: string, render: (view: HostPostView, status: number) => Response): Response {
  const post = CODE.test(code) ? sentByCode(app.db, code) : null;
  if (post === null) return render({ page: "missing" }, 404);
  return render(
    {
      page: "private",
      code,
      state: post.state,
      sent: { words: post.caption, link: post.url, host: post.host, find_us: post.findUs ?? "", comes_alone: post.comesAlone ?? "" },
      eventIds: postEvents(app.db, post.id).map(({ id }) => id),
    },
    200,
  );
}

/** One press of Read my post, Read again or Send for review. After the body has come, nothing here waits. */
async function take(
  app: AppContext,
  request: Request,
  peerIp: string | null,
  held: FormView,
  render: (view: HostPostView, status: number) => Response,
): Promise<Response> {
  if (!sameOrigin(request) || !isPerson(request)) return render({ ...held, problem: PROBLEMS.notOurs }, 403);
  const body = new TextDecoder().decode(await readBytes(request, MAX_BODY_BYTES));
  const fields = Object.fromEntries([...new URLSearchParams(body)].map(([name, value]) => [name, value.replaceAll("\r\n", "\n")]));
  held.values = typed(fields);
  if (CODE.test(fields.code ?? "")) held.code = fields.code as string; // the test passed, so it is there
  if (fields.company_url) {
    const { runs_it: _, ...sent } = held.values;
    return render({ page: "private", code: crypto.randomUUID(), state: "waiting", sent, eventIds: [] }, 200);
  }

  const { rate, hostPostsWaiting } = app.config.tunables;
  const { otpPepper } = app.config;
  const address = limitAddress(visitorIp(app, request, peerIp));
  const hasRoom = (scope: string, perAddress: RateRule, inAll: RateRule) =>
    consumeAll(
      app.db,
      [
        { name: `${scope}:ip`, key: rateKey(otpPepper, `${scope}:ip`, address), rule: perAddress },
        { name: `${scope}:all`, key: rateKey(otpPepper, `${scope}:all`, ""), rule: inAll },
      ],
      app.now(),
    );
  const refused = (seconds: number) => {
    const response = render({ ...held, problem: PROBLEMS.limit, isFull: true }, 429);
    response.headers.set("retry-after", retryAfter(seconds)["retry-after"] as string); // it sets this one header
    return response;
  };

  /** Puts the card in `held`, or answers that there is no room for one more read. */
  const read = (): Response | null => {
    const room = hasRoom("host-read", rate.hostReadPerIpHour, rate.hostReadPerHour);
    if (!room.ok) return refused(room.retryAfterSeconds);
    held.code ??= crypto.randomUUID();
    held.read = readForHost(held.values.words, app.now());
    return null;
  };

  const parsed = hostPostSchema.safeParse(fields);
  if (parsed.success && parsed.data.do === "send") {
    const { code, read_on, words, link, host, find_us, comes_alone } = parsed.data;
    const there = new Response(null, { status: 303, headers: { location: `${HOST_POST_PATH}/${code}` } });
    if (sentByCode(app.db, code) !== null) return there;
    if (countWaitingSent(app.db) >= hostPostsWaiting) return refused(60 * 60);
    // "Tomorrow" was one day on the card and is another now. The host has checked the first.
    if (read_on !== istCalendarDate(app.now())) {
      const full = read();
      if (full) return full;
      if (held.read?.countsFromToday) return render({ ...held, problem: PROBLEMS.newDay }, 422);
    }
    const room = hasRoom("host-send", rate.hostSendPerIpDay, rate.hostSendPerDay);
    if (!room.ok) return refused(room.retryAfterSeconds);
    const post = { code, url: link, host, caption: words, findUs: find_us || null, comesAlone: comes_alone || null };
    if (!sendPost(app.db, post, app.now()))
      return render({ ...held, errors: { link: "We cannot open this link. Check it and paste it again." } }, 422);
    void app.alerts.notify("host_post", "a host sent an event to review");
    return there;
  }

  const wrong = parsed.success ? null : faults(parsed.error);
  // After a send with a fault the card stays, because the tick and the button to send are part of it.
  const canRead = wrong === null || (fields.do === "send" && wrong.problem === null && wrong.errors.words === undefined);
  if (canRead) {
    const full = read();
    if (full) return full;
  }
  return render({ ...held, ...wrong }, wrong === null ? 200 : 422);
}

const typed = (fields: Record<string, string>): HostPostValues => ({
  words: fields.words ?? "",
  link: fields.link ?? "",
  host: fields.host ?? "",
  find_us: fields.find_us ?? "",
  comes_alone: fields.comes_alone ?? "",
  runs_it: fields.runs_it === "yes",
});
