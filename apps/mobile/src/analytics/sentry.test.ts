import type { ReactNativeOptions } from "@sentry/react-native";
import { sentryOptions, startSentry } from "./sentry";

describe("sentryOptions", () => {
  const options = sentryOptions({ dsn: "https://k@o.example.com/1", environment: "preview", release: "0.1.0" }, () => true);

  it("times one screen load in ten, and sends no default PII and no replay", () => {
    expect(options.dsn).toBe("https://k@o.example.com/1");
    expect(options.sendDefaultPii).toBe(false);
    expect(options.tracesSampleRate).toBe(0.1);
    expect(options.replaysSessionSampleRate).toBe(0);
    expect(options.replaysOnErrorSampleRate).toBe(0);
    expect(options.attachScreenshot).toBe(false);
    expect(options.attachViewHierarchy).toBe(false);
    expect(options.environment).toBe("preview");
  });

  it("keeps the iPhone's own list of requests, which holds each search and position, out of every report", () => {
    expect(options.enableNetworkBreadcrumbs).toBe(false);
  });

  it("scrubs the event in beforeSend", () => {
    const event = options.beforeSend?.(
      { message: "otp +1 555-0142", user: { id: "u1" }, request: { url: "https://a.example.com/x?t=1", data: "body" } } as never,
      {},
    );
    expect(event).toMatchObject({ message: "otp [phone]", request: { url: "https://a.example.com/x" } });
    expect(event).not.toHaveProperty("user");
  });

  it("keeps a search and a position out of the timings, which name every request", () => {
    const url = "https://api.example.com/api/events?q=trek&lat=17.445&lng=78.349";
    const event = options.beforeSendTransaction?.(
      {
        type: "transaction",
        user: { id: "u1" },
        contexts: { trace: { data: { "http.query": "?q=trek", "route.name": "home" } } },
        spans: [{ description: `GET ${url}`, data: { url, "http.url": url, "http.query": "?q=trek&lat=17.445", "http.method": "GET" } }],
      } as never,
      {},
    );
    expect(event).toEqual({
      type: "transaction",
      contexts: { trace: { data: { "route.name": "home" } } },
      spans: [
        {
          description: "GET https://api.example.com/api/events",
          data: { url: "https://api.example.com/api/events", "http.url": "https://api.example.com/api/events", "http.method": "GET" },
        },
      ],
    });
  });

  it("scrubs breadcrumbs as they are made", () => {
    const crumb = options.beforeBreadcrumb?.({ message: "tapped +1 555-0142", data: { url: "https://a.example.com/x?t=1" } }, {});
    expect(crumb).toEqual({ message: "tapped [phone]", data: { url: "https://a.example.com/x" } });
  });

  it("keeps only the logger of a console breadcrumb", () => {
    const crumb = options.beforeBreadcrumb?.(
      { category: "console", message: "otp +1 555-0142", data: { arguments: ["otp", "+1 555-0142"], logger: "console" } },
      {},
    );
    expect(crumb).toEqual({ category: "console", message: "otp [phone]", data: { logger: "console" } });
  });
});

describe("startSentry", () => {
  function setup() {
    const order: string[] = [];
    const scope = (name: string) => () => ({
      clearBreadcrumbs: () => order.push(`${name} breadcrumbs`),
      clear: () => order.push(name),
    });
    const sdk = {
      init: jest.fn((_options: ReactNativeOptions) => undefined),
      close: jest.fn(async () => order.push("close")),
      captureException: jest.fn(() => "event-id"),
      getCurrentScope: scope("current"),
      getIsolationScope: scope("isolation"),
      getGlobalScope: scope("global"),
    };
    const handle = startSentry({ dsn: "https://k@o.example.com/1", environment: "e2e" }, sdk);
    const options = sdk.init.mock.calls[0]?.[0];
    if (options === undefined) throw new Error("init was not called");
    return { sdk, handle, options, order };
  }

  it("inits once with the options and closes on stop", async () => {
    const { sdk, handle } = setup();
    expect(sdk.init).toHaveBeenCalledWith(expect.objectContaining({ dsn: "https://k@o.example.com/1", sendDefaultPii: false }));
    const error = new Error("render failed");
    handle.captureException(error);
    expect(sdk.captureException).toHaveBeenCalledWith(error);
    await handle.stop();
    expect(sdk.close).toHaveBeenCalled();
  });

  it("takes and sends nothing from the moment it is stopped, while it is still closing", async () => {
    const { handle, options } = setup();
    const hooks = () => [
      options.beforeBreadcrumb?.({ message: "tap" }, {}),
      options.beforeSend?.({ type: undefined, message: "failed" }, {}),
      options.beforeSendTransaction?.({ type: "transaction" }, {}),
    ];
    expect(hooks()).toEqual([{ message: "tap" }, { message: "failed" }, { type: "transaction" }]);
    const closed = handle.stop();
    expect(hooks()).toEqual([null, null, null]);
    await closed;
    expect(hooks()).toEqual([null, null, null]);
  });

  it("empties the scopes before it closes, breadcrumbs first by the call that also empties the native ones", async () => {
    const { handle, order } = setup();
    await handle.stop();
    expect(order).toEqual([
      "current breadcrumbs",
      "current",
      "isolation breadcrumbs",
      "isolation",
      "global breadcrumbs",
      "global",
      "close",
    ]);
  });
});
