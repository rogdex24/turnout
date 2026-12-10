export type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** The published contact for takedown requests, shown on the site and sent with every fetch. */
export const TAKEDOWN_EMAIL = "takedown@hydsocial.in";

export const USER_AGENT = `hydsocial-sync/0.1 (+https://github.com/hydsocial; contact: ${TAKEDOWN_EMAIL})`;

/** Rejects when `work` has not settled within `ms`. The work itself goes on; its answer is ignored. */
export function withTimeout<T>(work: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`timed out after ${ms} ms`)), ms);
  });
  return Promise.race([work, timeout]).finally(() => clearTimeout(timer));
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
