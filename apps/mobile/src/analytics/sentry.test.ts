import { sentryOptions, startSentry } from "./sentry";

describe("sentryOptions", () => {
  const options = sentryOptions({ dsn: "https://k@o.example.com/1", environment: "preview", release: "0.1.0" });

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
  it("inits once with the options and closes on stop", async () => {
    const sdk = { init: jest.fn(), close: jest.fn(async () => true), captureException: jest.fn(() => "event-id") };
    const handle = startSentry({ dsn: "https://k@o.example.com/1", environment: "e2e" }, sdk);
    expect(sdk.init).toHaveBeenCalledWith(expect.objectContaining({ dsn: "https://k@o.example.com/1", sendDefaultPii: false }));
    const error = new Error("render failed");
    handle.captureException(error);
    expect(sdk.captureException).toHaveBeenCalledWith(error);
    await handle.stop();
    expect(sdk.close).toHaveBeenCalled();
  });
});
