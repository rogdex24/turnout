import { MESSAGE_PAGE, type Message } from "@turnout/contract/app/thread";
import { clipForDisk, KEPT_ON_DISK, type ThreadData } from "@/model/thread";
import type { ApiClient, RequestOptions } from "./client";
import { fetchThread } from "./thread";

const message = (n: number): Message => ({
  id: String(n).padStart(4, "0"),
  memberRef: "m-priya",
  firstName: "Priya",
  body: `text ${n}`,
  createdAt: "2026-11-07T10:31:00.000Z",
  isYou: false,
});

/** The server's thread: `after` answers up to a page of newer messages, as the route does. */
function serverWith(total: number) {
  const all = Array.from({ length: total }, (_, i) => message(i + 1));
  const cursors: (string | undefined)[] = [];
  const api: ApiClient = {
    async request<T>(options: RequestOptions<T>) {
      const after = options.query?.after as string | undefined;
      cursors.push(after);
      const newer = all.filter((m) => after === undefined || m.id > after).slice(0, MESSAGE_PAGE);
      return { messages: newer, thread: "open" } as T;
    },
  };
  return { api, cursors, all };
}

describe("fetchThread", () => {
  // M6: a restored copy of more than 50 messages was read again from the oldest, up to 20 requests before the new ones showed.
  it("catches a copy from disk up from its newest message first, then fills in the older ones on the next read", async () => {
    const { api, cursors, all } = serverWith(300);
    const restored = clipForDisk({ messages: all.slice(0, 290), thread: "open", complete: true });
    expect(restored.complete).toBe(false);

    const caughtUp = await fetchThread(api, "g1", restored);
    expect(cursors).toEqual(["0290"]);
    expect(caughtUp.messages.at(-1)?.id).toBe("0300");
    expect(caughtUp.messages).toHaveLength(KEPT_ON_DISK + 10);
    expect(caughtUp.complete).toBe(false);

    cursors.length = 0;
    const whole = await fetchThread(api, "g1", caughtUp);
    expect(cursors[0]).toBeUndefined();
    expect(whole.messages).toHaveLength(300);
    expect(whole.complete).toBe(true);
  });

  it("does not write the catch-up mark to disk, so the next start catches up first again", async () => {
    const { api, all } = serverWith(60);
    const caughtUp: ThreadData = await fetchThread(api, "g1", clipForDisk({ messages: all, thread: "open", complete: true }));
    expect(clipForDisk(caughtUp)).not.toHaveProperty("caughtUp");
  });

  it("reads only what is new once the thread is whole", async () => {
    const { api, cursors, all } = serverWith(30);
    await fetchThread(api, "g1", { messages: all.slice(0, 25), thread: "open", complete: true });
    expect(cursors).toEqual(["0025"]);
  });
});
