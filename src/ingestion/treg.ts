/** The one call to Treg (treg.to), the scraping API behind the reader of Instagram (`instagram.ts`) and the search of ads (`ads.ts`). */
import type { FetchLike } from "../utils/http.js";

const TIMEOUT_MS = 20_000;

export interface Treg {
  fetch: FetchLike;
  /** The Treg key. It goes in one header to treg.to and nowhere else. */
  token: string;
}

/** `stop` means that every other call would fail the same way. The words are ours: what Treg or an error says is never shown or kept. */
export interface Failure {
  ok: false;
  failure: string;
  stop: boolean;
}

export const failed = (failure: string, stop = false): Failure => ({ ok: false, failure, stop });

export const UNKNOWN_FORM = "Treg answered in a form we do not know. If it stays, the reader needs a change.";

const REFUSALS: Record<number, string> = {
  401: "Treg did not accept our key. Check TREG_TOKEN.",
  402: "The Treg account has no money left.",
  403: "Treg did not accept our key. Check TREG_TOKEN.",
  429: "Treg says that we asked too often. Try again later.",
};

/**
 * One call, and one more only after a network error or a 5xx. A timeout is not tried again: Treg may have charged for it. An answer that
 * is not JSON is null, for the caller's own check of the form.
 */
export async function callTreg({ fetch, token }: Treg, endpoint: string, body: object): Promise<{ ok: true; json: unknown } | Failure> {
  for (let tries = 1; ; tries += 1) {
    let failure = "Treg could not be reached.";
    try {
      const response = await fetch(`https://treg.to/call/${endpoint}`, {
        method: "POST",
        headers: { "content-type": "application/json", "x-treg-token": token },
        body: JSON.stringify(body),
        // A redirect would carry the key to another site.
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) {
        const text = await response.text();
        try {
          return { ok: true, json: JSON.parse(text) };
        } catch {
          return { ok: true, json: null };
        }
      }
      const refusal = REFUSALS[response.status];
      if (refusal !== undefined) return failed(refusal, true);
      failure = `Treg could not read it (HTTP ${response.status}).`;
      if (response.status < 500) return failed(failure);
    } catch (error) {
      // The error itself is dropped: its text can hold the header that was refused.
      if (error instanceof Error && error.name === "TimeoutError") return failed("Treg took too long to answer.");
    }
    if (tries === 2) return failed(failure);
  }
}
