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

export interface FetchLimits {
  /** One request, its body included. */
  requestMs: number;
  /** Every request made through one `limitedFetch`, and what happens between them. */
  totalMs: number;
  maxBytes: number;
}

/**
 * `fetchImpl` for a site we do not run. It may accept a connection and never answer, send one byte now and then, or never stop sending. So
 * the body is read here, inside the time and the size it gets. Once `totalMs` is over every request fails at once.
 */
export function limitedFetch(fetchImpl: FetchLike, { requestMs, totalMs, maxBytes }: FetchLimits): FetchLike {
  const deadline = performance.now() + totalMs;
  return async (input, init) => {
    const left = Math.floor(deadline - performance.now());
    if (left <= 0) throw new Error(`no time left: ${totalMs / 1000} s for one source`);
    const response = await fetchImpl(input, { ...init, signal: AbortSignal.timeout(Math.min(requestMs, left)) });
    if (response.body === null) return response;
    const chunks: Uint8Array[] = [];
    let size = 0;
    const reader = response.body.getReader();
    for (let part = await reader.read(); !part.done; part = await reader.read()) {
      size += part.value.byteLength;
      if (size > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new Error(`the answer is over ${maxBytes} bytes`);
      }
      chunks.push(part.value);
    }
    const { status, statusText, headers } = response;
    return new Response(Buffer.concat(chunks), { status, statusText, headers });
  };
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
